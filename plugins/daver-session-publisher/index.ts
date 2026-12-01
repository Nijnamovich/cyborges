import { Plugin } from "@opencode/plugin"
import { readFileSync, statSync } from "node:fs"
import { homedir, hostname } from "node:os"
import { isAbsolute, join, resolve } from "node:path"

/**
 * Publishes the status of every opencode session this runtime sees to the
 * local BFF.
 *
 * This is the machine-wide installation: it has no project filter, so every
 * session is published regardless of which project directory it belongs to.
 * A stable machine identifier is carried as a `[machine] ` title prefix.
 *
 * The plugin is deliberately fire-and-forget: hooks run on the request path,
 * so no POST is ever awaited and no failure is allowed to escape. When the
 * configuration is missing or invalid the plugin is a silent no-op.
 */

const DEFAULT_BFF_URL = "http://127.0.0.1:8080"
const CONFIG_DIRECTORY = "daver-session-publisher"
const POST_TIMEOUT_MS = 1500
const HYDRATE_TIMEOUT_MS = 1500
const THROTTLE_MS = 500
const TOOL_NAME_CACHE_MAX = 512
const SESSION_STATE_MAX = 512
const THROTTLE_STATE_MAX = 512
const MACHINE_MAX = 40
const INTERRUPT_REASONS = new Set(["user", "shutdown", "superseded", "inactivity"])

/**
 * Event types this plugin handles. Passed to `ctx.event.subscribe` as an
 * explicit filter so the runtime never streams unhandled event traffic.
 */
const SUBSCRIBED_EVENT_TYPES = [
  "session.created",
  "session.status",
  "session.idle",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.tool.input.started",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  "permission.asked",
  "permission.replied",
  "session.renamed",
  "session.agent.selected",
  "session.deleted",
]

type Status = "idle" | "busy" | "retry" | "waiting" | "done" | "failed"

type RawRecord = Record<string, unknown>

interface SessionMeta {
  agent?: string
  parentID?: string | null
  title?: string
  /** Epoch ms of the last event that touched this entry; drives LRU eviction. */
  lastSeen: number
  /** Last status seen on this connection; absent before the first status event. */
  status?: Status
  /** A session.get hydration has been started or completed. */
  hydrated?: boolean
  /** A session.get hydration is currently in flight. */
  hydrating?: boolean
}

interface Config {
  bffUrl: string
  token: string
  machine: string
}

interface PublishLine {
  sessionID: string
  status: Status
  line: string
  /** A terminal/waiting status transition: flush immediately and drop any trailing line. */
  urgent?: boolean
  removed?: boolean
}

interface ThrottleState {
  lastPostAt: number
  pending?: PublishLine
  timer?: ReturnType<typeof setTimeout>
}

interface FileConfigResult {
  kind: "absent" | "invalid" | "ok"
  value?: RawRecord
}

function asRecord(value: unknown): RawRecord | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return value as RawRecord
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

function expandHome(value: string): string {
  const path = value.trim()
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return path
}

function configHome(): string {
  const xdg = envValue("XDG_CONFIG_HOME")
  return xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".config")
}

function defaultTokenFile(): string {
  return join(configHome(), CONFIG_DIRECTORY, "token")
}

function normalizeBffUrl(value: string): string | undefined {
  const raw = value.trim()
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
    if (!parsed.hostname) return undefined
    return raw.replace(/\/+$/, "")
  } catch {
    return undefined
  }
}

function readToken(path: string): string | undefined {
  try {
    const stat = statSync(path)
    if (!stat.isFile()) return undefined
    // Refuse group/other permissions: the token must be 0600 or 0400.
    if ((stat.mode & 0o077) !== 0) return undefined
    const token = readFileSync(path, "utf8").trim()
    return token.length > 0 ? token : undefined
  } catch {
    return undefined
  }
}

function loadFileConfig(explicit: boolean): FileConfigResult {
  const path = explicit
    ? expandHome(envValue("DAVER_SESSIONS_PUBLISHER_CONFIG") ?? "")
    : join(configHome(), CONFIG_DIRECTORY, "config.json")

  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return explicit ? { kind: "invalid" } : { kind: "absent" }
  }

  try {
    const parsed = asRecord(JSON.parse(text) as unknown)
    return parsed ? { kind: "ok", value: parsed } : { kind: "invalid" }
  } catch {
    return { kind: "invalid" }
  }
}

function sanitizeMachine(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const collapsed = value.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim()
  if (!collapsed) return undefined
  const capped = Array.from(collapsed).slice(0, MACHINE_MAX).join("").trim()
  return capped.length > 0 ? capped : undefined
}

/**
 * Resolves the machine identifier once, at setup. Each candidate is trimmed
 * and sanitised; the first one that survives wins.
 */
function resolveMachine(ctx: unknown): string {
  const options = asRecord(asRecord(ctx)?.options)
  const candidates: unknown[] = [options?.machine, envValue("DAVER_SESSIONS_MACHINE")]
  try {
    candidates.push(hostname())
  } catch {
    // A hostname lookup failure simply falls through to "unnamed".
  }
  for (const candidate of candidates) {
    const machine = sanitizeMachine(candidate)
    if (machine) return machine
  }
  return "unnamed"
}

function resolveConfig(machine: string): Config | undefined {
  const envUrl = envValue("DAVER_SESSIONS_BFF_URL")
  const envToken = envValue("DAVER_SESSIONS_TOKEN_FILE")
  const hasEnvironmentConfig = Boolean(envUrl || envToken)

  let fileConfig: RawRecord | undefined
  if (!hasEnvironmentConfig) {
    const explicitConfig = envValue("DAVER_SESSIONS_PUBLISHER_CONFIG")
    const loaded = loadFileConfig(Boolean(explicitConfig))
    if (loaded.kind === "invalid") return undefined
    if (loaded.kind === "ok") fileConfig = loaded.value
  }

  const rawUrl = envUrl ?? asString(fileConfig?.bff_url) ?? DEFAULT_BFF_URL
  const rawTokenFile = envToken ?? asString(fileConfig?.token_file) ?? defaultTokenFile()

  const bffUrl = normalizeBffUrl(rawUrl)
  if (!bffUrl) return undefined

  const token = readToken(expandPath(rawTokenFile))
  if (!token) return undefined

  return { bffUrl, token, machine }
}

function expandPath(value: string): string {
  return resolve(expandHome(value))
}

function eventData(event: RawRecord): RawRecord | undefined {
  return asRecord(event.data)
}

function eventSessionID(data: RawRecord | undefined): string | undefined {
  if (!data) return undefined
  return asString(data.sessionID)
}

function sanitizeToolName(value: unknown): string {
  const raw = asString(value)?.trim()
  if (!raw) return "tool"
  const candidate = raw.slice(0, 40)
  return /^[A-Za-z0-9_.:-]{1,40}$/.test(candidate) ? candidate : "tool"
}

function clampText(value: string | undefined, max: number): string {
  const normalized = (value ?? "").replace(/\s+/g, " ").trim()
  return Array.from(normalized).slice(0, max).join("")
}

/** `[machine] title`, or `[machine]` when there is no title. */
function prefixedTitle(machine: string, title: string | undefined): string {
  const normalized = (title ?? "").replace(/\s+/g, " ").trim()
  return normalized ? `[${machine}] ${normalized}` : `[${machine}]`
}

function isLiveStatus(value: string | undefined): value is "idle" | "busy" | "retry" {
  return value === "idle" || value === "busy" || value === "retry"
}

class SessionPublisher {
  private readonly sessions = new Map<string, SessionMeta>()
  private readonly throttles = new Map<string, ThrottleState>()
  /** Bounded call-id → sanitized tool-name correlation, never persisted. */
  private readonly toolNames = new Map<string, string>()
  /** In-flight hydration requests, aborted on dispose. */
  private readonly hydrateControllers = new Set<AbortController>()
  private readonly clientSessionApi: RawRecord | undefined
  private readonly directSessionApi: RawRecord | undefined

  constructor(
    private readonly config: Config,
    ctx: unknown,
  ) {
    const root = asRecord(ctx)
    const client = asRecord(root?.client)
    this.clientSessionApi =
      asRecord(client?.session) ?? asRecord(asRecord(client?.client)?.session)
    this.directSessionApi = asRecord(root?.session)
  }

  handle(raw: unknown): void {
    const event = asRecord(raw)
    if (!event) return

    const type = asString(event.type)
    if (!type) return

    const data = eventData(event)
    if (!data) return

    const sessionID = eventSessionID(data)
    if (!sessionID) return

    if (type === "session.created") {
      this.setSession(sessionID, {
        agent: asString(data.agent),
        parentID: asString(data.parentID) ?? null,
        title: asString(data.title),
        status: "idle",
        lastSeen: Date.now(),
      })
      this.emit({ sessionID, status: "idle", line: "session created", urgent: true })
      return
    }

    const meta = this.sessions.get(sessionID)

    if (type === "session.deleted") {
      this.emit({
        sessionID,
        status: meta?.status ?? "idle",
        line: "session deleted",
        removed: true,
      })
      this.clearSession(sessionID)
      this.sessions.delete(sessionID)
      return
    }

    switch (type) {
      case "session.renamed":
        this.applyTitle(sessionID, data)
        return
      case "session.agent.selected":
        this.applyAgent(sessionID, data)
        return
      case "session.status": {
        const statusRecord = asRecord(data.status)
        const status = asString(data.status) ?? asString(statusRecord?.type)
        if (!isLiveStatus(status)) return
        this.emit({
          sessionID,
          status,
          line: `status: ${status}`,
          urgent: status === "idle",
        })
        return
      }
      case "session.idle":
        this.emit({ sessionID, status: "idle", line: "idle", urgent: true })
        return
      case "session.execution.started":
        this.emit({ sessionID, status: "busy", line: "execution: started" })
        return
      case "session.execution.succeeded":
        this.emit({ sessionID, status: "idle", line: "execution: done", urgent: true })
        return
      case "session.execution.failed":
        this.emit({ sessionID, status: "failed", line: "execution: failed", urgent: true })
        return
      case "session.execution.interrupted": {
        const reason = asString(data.reason)
        const safeReason = reason && INTERRUPT_REASONS.has(reason) ? reason : "unknown"
        this.emit({
          sessionID,
          status: "idle",
          line: `execution: interrupted (${safeReason})`,
          urgent: true,
        })
        return
      }
      case "session.tool.input.started": {
        const callID = asString(data.id)
        if (!callID) return
        this.rememberToolName(callID, sanitizeToolName(data.name))
        return
      }
      case "session.tool.called": {
        const name = this.lookupToolName(data.id)
        this.emit({ sessionID, status: meta?.status ?? "busy", line: `tool: ${name}` })
        return
      }
      case "session.tool.success": {
        this.forgetToolName(asString(data.id))
        return
      }
      case "session.tool.failed": {
        const name = this.lookupToolName(data.id)
        this.emit({
          sessionID,
          status: meta?.status ?? "busy",
          line: `tool: ${name} failed`,
        })
        this.forgetToolName(asString(data.id))
        return
      }
      case "permission.asked":
        this.emit({
          sessionID,
          status: "waiting",
          line: "permission: asked",
          urgent: true,
        })
        return
      case "permission.replied":
        this.emit({ sessionID, status: "busy", line: "permission: replied" })
        return
      default:
        return
    }
  }

  private rememberToolName(callID: string, name: string): void {
    this.toolNames.set(callID, name)
    while (this.toolNames.size > TOOL_NAME_CACHE_MAX) {
      const oldest = this.toolNames.keys().next().value
      if (oldest === undefined) break
      this.toolNames.delete(oldest)
    }
  }

  private lookupToolName(callID: unknown): string {
    const id = asString(callID)
    if (!id) return "tool"
    return this.toolNames.get(id) ?? "tool"
  }

  private forgetToolName(callID: string | undefined): void {
    if (callID) this.toolNames.delete(callID)
  }

  dispose(): void {
    for (const controller of this.hydrateControllers) {
      try {
        controller.abort()
      } catch {
        // Aborting an already-settled controller is harmless.
      }
    }
    this.hydrateControllers.clear()
    for (const state of this.throttles.values()) {
      if (state.timer !== undefined) clearTimeout(state.timer)
    }
    this.throttles.clear()
    this.sessions.clear()
    this.toolNames.clear()
  }

  /** Inserts a session entry and enforces the LRU cap. */
  private setSession(sessionID: string, meta: SessionMeta): void {
    this.sessions.set(sessionID, meta)
    while (this.sessions.size > SESSION_STATE_MAX) {
      let oldestID: string | undefined
      let oldestSeen = Infinity
      for (const [id, candidate] of this.sessions) {
        if (id === sessionID) continue
        if (candidate.lastSeen < oldestSeen) {
          oldestSeen = candidate.lastSeen
          oldestID = id
        }
      }
      if (oldestID === undefined) break
      this.sessions.delete(oldestID)
      // A session that falls out of the state map must not keep a throttle.
      this.clearSession(oldestID)
    }
  }

  private ensureSession(sessionID: string): SessionMeta {
    let meta = this.sessions.get(sessionID)
    if (!meta) {
      meta = { status: "idle", lastSeen: Date.now() }
      this.setSession(sessionID, meta)
    }
    return meta
  }

  /** `session.renamed` carries only the new title. */
  private applyTitle(sessionID: string, data: RawRecord): void {
    const meta = this.ensureSession(sessionID)
    const title = asString(data.title)
    if (title !== undefined) meta.title = title
    this.emit({ sessionID, status: meta.status ?? "idle", line: "" })
  }

  /** `session.agent.selected` is how the agent changes after creation. */
  private applyAgent(sessionID: string, data: RawRecord): void {
    const meta = this.ensureSession(sessionID)
    const agent = asString(data.agent)
    if (agent !== undefined) meta.agent = agent
    this.emit({ sessionID, status: meta.status ?? "idle", line: "" })
  }

  /** Returns the session.get implementation, preferring the direct V2 form. */
  private hydrationTarget(): { api: RawRecord; get: unknown } | undefined {
    if (this.directSessionApi && typeof this.directSessionApi.get === "function") {
      return { api: this.directSessionApi, get: this.directSessionApi.get }
    }
    if (this.clientSessionApi && typeof this.clientSessionApi.get === "function") {
      return { api: this.clientSessionApi, get: this.clientSessionApi.get }
    }
    return undefined
  }

  private hydrate(sessionID: string, meta: SessionMeta): void {
    if (meta.hydrated || meta.hydrating) return

    if (asString(meta.agent) !== undefined && asString(meta.title) !== undefined) {
      meta.hydrated = true
      return
    }

    const target = this.hydrationTarget()
    if (!target) {
      meta.hydrated = true
      return
    }

    const { api, get } = target
    meta.hydrating = true

    void (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined
      let changed = false
      const controller = new AbortController()
      this.hydrateControllers.add(controller)
      try {
        const timedOut = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort()
            reject(new Error("hydrate timeout"))
          }, HYDRATE_TIMEOUT_MS)
          const unref = asRecord(timer)?.unref
          if (typeof unref === "function") unref.call(timer)
        })

        const result: unknown = await Promise.race([
          (get as (this: unknown, input: unknown, options?: unknown) => unknown).call(
            api,
            { sessionID },
            { signal: controller.signal },
          ),
          timedOut,
        ])
        const resultRoot = asRecord(result)
        const info = asRecord(resultRoot?.data) ?? resultRoot
        const agent = asString(info?.agent) ?? asString(resultRoot?.agent)
        const title = asString(info?.title) ?? asString(resultRoot?.title)
        if (agent !== undefined) {
          meta.agent = agent
          changed = true
        }
        if (title !== undefined) {
          meta.title = title
          changed = true
        }

        if (changed && this.sessions.get(sessionID) === meta) {
          // Mark hydrated before emitting so the metadata frame cannot re-enter
          // hydration.
          meta.hydrating = false
          meta.hydrated = true
          this.emit({ sessionID, status: meta.status ?? "idle", line: "" })
        }
      } catch {
        // Hydration is best-effort and must never escape the event loop.
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        this.hydrateControllers.delete(controller)
        meta.hydrating = false
        meta.hydrated = true
      }
    })().catch(() => {})
  }

  private emit(line: PublishLine): void {
    let meta = this.sessions.get(line.sessionID)
    if (!meta && !line.removed) {
      meta = { status: line.status, lastSeen: Date.now() }
      this.setSession(line.sessionID, meta)
    }
    if (meta && !line.removed) {
      meta.status = line.status
      meta.lastSeen = Date.now()
      this.hydrate(line.sessionID, meta)
    }

    if (line.removed || this.bypassesThrottle(line)) {
      this.flushNow(line)
      return
    }

    const state = this.throttleFor(line.sessionID)
    const elapsed = Date.now() - state.lastPostAt

    if (elapsed >= THROTTLE_MS && state.timer === undefined && state.pending === undefined) {
      this.flushNow(line)
      return
    }

    // Coalesce line-only updates: keep the newest one and flush on the trailing edge.
    // A metadata-only refresh must not replace a pending milestone; post() reads
    // the live meta, so the queued frame already carries the merged fields.
    if (line.line === "" && state.pending !== undefined && state.pending.line !== "") {
      return
    }

    state.pending = line
    if (state.timer === undefined) {
      state.timer = setTimeout(() => {
        try {
          state.timer = undefined
          const pending = state.pending
          state.pending = undefined
          if (pending) this.flushNow(pending)
        } catch {
          // The trailing timer is the only flush path outside the event loop.
        }
      }, Math.max(0, THROTTLE_MS - elapsed))
    }
  }

  private bypassesThrottle(line: PublishLine): boolean {
    // Only real status transitions bypass the window. A tool event keeps the
    // previous status, so it must not become urgent just because that status
    // happens to be idle or failed.
    return line.urgent === true
  }

  private throttleFor(sessionID: string): ThrottleState {
    let state = this.throttles.get(sessionID)
    if (!state) {
      this.evictOldestThrottle()
      state = { lastPostAt: 0 }
      this.throttles.set(sessionID, state)
    }
    return state
  }

  /** Makes room before a new throttle is inserted: drop the oldest lastPostAt. */
  private evictOldestThrottle(): void {
    if (this.throttles.size < THROTTLE_STATE_MAX) return
    let oldestID: string | undefined
    let oldestPost = Infinity
    for (const [id, state] of this.throttles) {
      if (state.lastPostAt < oldestPost) {
        oldestPost = state.lastPostAt
        oldestID = id
      }
    }
    if (oldestID === undefined) return
    const oldest = this.throttles.get(oldestID)
    if (oldest?.timer !== undefined) clearTimeout(oldest.timer)
    this.throttles.delete(oldestID)
  }

  private clearSession(sessionID: string): void {
    const state = this.throttles.get(sessionID)
    if (!state) return
    if (state.timer !== undefined) clearTimeout(state.timer)
    this.throttles.delete(sessionID)
  }

  private flushNow(line: PublishLine): void {
    const state = this.throttleFor(line.sessionID)
    if (state.timer !== undefined) {
      clearTimeout(state.timer)
      state.timer = undefined
    }
    state.pending = undefined
    state.lastPostAt = Date.now()
    this.post(line)
  }

  private post(line: PublishLine): void {
    const meta = this.sessions.get(line.sessionID)

    // The machine prefix is applied here, at POST time, so a metadata refresh
    // can never drop it.
    const title = clampText(prefixedTitle(this.config.machine, meta?.title), 120)

    const payload = line.removed
      ? {
          schema_version: 1,
          session_id: clampText(line.sessionID, 128),
          removed: true,
          occurred_at: new Date().toISOString(),
        }
      : {
          schema_version: 1,
          session_id: clampText(line.sessionID, 128),
          parent_id: meta?.parentID ? clampText(meta.parentID, 128) : null,
          agent: clampText(meta?.agent, 64),
          title,
          status: line.status,
          line: clampText(line.line, 200),
          occurred_at: new Date().toISOString(),
        }

    try {
      // Fire-and-forget. The result is ignored and the request is bounded so a
      // dead or slow BFF can never throw into or stall the session.
      void fetch(`${this.config.bffUrl}/api/sessions/status`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(POST_TIMEOUT_MS),
      }).catch(() => {})
    } catch {
      // A synchronous fetch failure is equally non-fatal.
    }
  }
}

export default Plugin.define({
  id: "daver-session-publisher-global",
  setup(ctx) {
    let config: Config | undefined
    try {
      config = resolveConfig(resolveMachine(ctx))
    } catch {
      config = undefined
    }
    if (!config) return

    const eventApi = asRecord(ctx)?.event
    const subscribe = asRecord(eventApi)?.subscribe
    if (typeof subscribe !== "function") return

    const controller = new AbortController()
    const publisher = new SessionPublisher(config, ctx)

    void (async () => {
      try {
        const stream = subscribe.call(eventApi, {
          signal: controller.signal,
          types: SUBSCRIBED_EVENT_TYPES,
        }) as AsyncIterable<unknown>
        for await (const event of stream) {
          try {
            publisher.handle(event)
          } catch {
            // Event handling must never propagate into the session loop.
          }
        }
      } catch {
        // Aborted, reconnecting, or a dead stream: nothing to do.
      }
    })()

    return () => {
      controller.abort()
      publisher.dispose()
    }
  },
})
