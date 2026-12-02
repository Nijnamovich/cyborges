import { Plugin } from "@opencode/plugin"
import { readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { projectLabel } from "./project-label.ts"
import { TextCapture, confirmedInScope, textEnabled } from "./text-capture.ts"
import type { TextPostPayload } from "./text-capture.ts"

/**
 * Publishes this project's opencode session status to the local BFF.
 *
 * The plugin is deliberately fire-and-forget: hooks run on the request path,
 * so no POST is ever awaited and no failure is allowed to escape. When the
 * configuration is missing or invalid the plugin is a silent no-op.
 */

const DEFAULT_BFF_URL = "http://127.0.0.1:8080"
const CONFIG_DIRECTORY = "daver-session-publisher"
const POST_TIMEOUT_MS = 1500
const TEXT_POST_TIMEOUT_MS = 1500
const HYDRATE_TIMEOUT_MS = 1500
const THROTTLE_MS = 500
const PRUNE_INTERVAL_MS = 60_000
const TOOL_NAME_CACHE_MAX = 512
const INTERRUPT_REASONS = new Set(["user", "shutdown", "superseded", "inactivity"])

type Status = "idle" | "busy" | "retry" | "waiting" | "done" | "failed"

type RawRecord = Record<string, unknown>

interface SessionMeta {
  agent?: string
  parentID?: string | null
  title?: string
  directory?: string
  /** Short directory-derived source label archived with a saved run (ADR-0022). */
  project?: string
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
  projectDir: string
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

function hasOwn(record: RawRecord | undefined, key: string): boolean {
  return record !== undefined && Object.prototype.hasOwnProperty.call(record, key)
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

function normalizeDirectory(value: unknown): string | undefined {
  const raw = asString(value)?.trim()
  if (!raw) return undefined
  const absolute = resolve(expandHome(raw))
  return absolute.length > 1 ? absolute.replace(/\/+$/, "") : absolute
}

function sameProject(directory: string | undefined, projectDir: string): boolean {
  if (!directory) return false
  if (directory === projectDir) return true
  const prefix = projectDir.endsWith("/") ? projectDir : `${projectDir}/`
  return directory.startsWith(prefix)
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

function pluginProjectRoot(): string | undefined {
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    return normalizeDirectory(resolve(here, "../../.."))
  } catch {
    return undefined
  }
}

function contextProjectRoot(ctx: unknown): string | undefined {
  const context = asRecord(ctx)
  if (!context) return undefined
  const project = asRecord(context.project)
  return (
    normalizeDirectory(context.directory) ??
    normalizeDirectory(context.worktree) ??
    normalizeDirectory(project?.directory) ??
    normalizeDirectory(project?.root)
  )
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

function resolveConfig(ctx: unknown): Config | undefined {
  const envUrl = envValue("DAVER_SESSIONS_BFF_URL")
  const envToken = envValue("DAVER_SESSIONS_TOKEN_FILE")
  const envProject = envValue("DAVER_SESSIONS_PROJECT_DIR")
  const hasEnvironmentConfig = Boolean(envUrl || envToken || envProject)

  let fileConfig: RawRecord | undefined
  if (!hasEnvironmentConfig) {
    const explicitConfig = envValue("DAVER_SESSIONS_PUBLISHER_CONFIG")
    const loaded = loadFileConfig(Boolean(explicitConfig))
    if (loaded.kind === "invalid") return undefined
    if (loaded.kind === "ok") fileConfig = loaded.value
  }

  const rawUrl = envUrl ?? asString(fileConfig?.bff_url) ?? DEFAULT_BFF_URL
  const rawTokenFile = envToken ?? asString(fileConfig?.token_file) ?? defaultTokenFile()
  const rawProject =
    envProject ??
    asString(fileConfig?.project_dir) ??
    contextProjectRoot(ctx) ??
    pluginProjectRoot()

  if (!rawProject) return undefined

  const bffUrl = normalizeBffUrl(rawUrl)
  if (!bffUrl) return undefined

  const projectDir = normalizeDirectory(rawProject)
  if (!projectDir) return undefined

  const token = readToken(expandPath(rawTokenFile))
  if (!token) return undefined

  return { bffUrl, token, projectDir }
}

function expandPath(value: string): string {
  return resolve(expandHome(value))
}

function eventData(event: RawRecord): RawRecord | undefined {
  return asRecord(event.data)
}

function eventSessionID(data: RawRecord | undefined): string | undefined {
  if (!data) return undefined
  return (
    asString(data.sessionID) ??
    asString(asRecord(data.session)?.id) ??
    asString(asRecord(data.info)?.id)
  )
}

function eventDirectories(event: RawRecord): string[] {
  const directories: string[] = []
  const seen = new Set<string>()
  const add = (value: unknown): void => {
    const normalized = normalizeDirectory(value)
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized)
      directories.push(normalized)
    }
  }

  const location = asRecord(event.location)
  if (!location) return directories

  add(location.directory)
  add(location.canonical)
  const project = asRecord(location.project)
  if (project) {
    add(project.canonical)
    add(project.directory)
    add(project.root)
  }

  return directories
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

function isLiveStatus(value: string | undefined): value is "idle" | "busy" | "retry" {
  return value === "idle" || value === "busy" || value === "retry"
}

class SessionPublisher {
  private readonly sessions = new Map<string, SessionMeta>()
  private readonly throttles = new Map<string, ThrottleState>()
  /** Bounded call-id → sanitized tool-name correlation, never persisted. */
  private readonly toolNames = new Map<string, string>()
  /** Assistant-text path: separate from the status throttler by design. */
  private readonly textCapture: TextCapture

  constructor(
    private readonly config: Config,
    private readonly client: unknown,
  ) {
    this.textCapture = new TextCapture({
      post: (payload) => {
        this.postText(payload)
      },
      projectDir: config.projectDir,
      enabled: textEnabled(),
    })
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
      const directories = eventDirectories(event)
      const scopedDirectory = directories.find((directory) =>
        sameProject(directory, this.config.projectDir),
      )
      // An event that names another project can never become publishable.
      if (directories.length > 0 && !scopedDirectory) return

      const info = asRecord(data.info) ?? asRecord(data.session)
      this.sessions.set(sessionID, {
        agent: asString(info?.agent) ?? asString(data.agent),
        parentID: asString(info?.parentID) ?? asString(data.parentID) ?? null,
        title: asString(info?.title) ?? asString(data.title),
        directory: scopedDirectory,
        project: projectLabel(scopedDirectory),
        status: "idle",
      })
      this.emit(
        event,
        { sessionID, status: "idle", line: "session created", urgent: true },
        directories,
      )
      return
    }

    const meta = this.sessions.get(sessionID)

    if (type === "session.deleted") {
      const directories = eventDirectories(event)
      if (!this.inScope(meta, directories)) return
      this.emit(
        event,
        {
          sessionID,
          status: meta?.status ?? "idle",
          line: "session deleted",
          removed: true,
        },
        directories,
      )
      this.clearSession(sessionID)
      this.sessions.delete(sessionID)
      // The tool cache is global and small; a deleted session drains it.
      this.toolNames.clear()
      return
    }

    switch (type) {
      case "session.updated":
      case "session.renamed":
        this.applyUpdate(event, sessionID, data)
        return
      case "session.status": {
        const statusRecord = asRecord(data.status)
        const status = asString(data.status) ?? asString(statusRecord?.type)
        if (!isLiveStatus(status)) return
        this.emit(event, {
          sessionID,
          status,
          line: `status: ${status}`,
          urgent: status === "idle",
        })
        return
      }
      case "session.idle":
        this.emit(event, { sessionID, status: "idle", line: "idle", urgent: true })
        return
      case "session.execution.started":
        this.emit(event, { sessionID, status: "busy", line: "execution: started" })
        return
      case "session.execution.succeeded":
        this.emit(event, { sessionID, status: "idle", line: "execution: done", urgent: true })
        return
      case "session.execution.failed":
        this.emit(event, { sessionID, status: "failed", line: "execution: failed", urgent: true })
        return
      case "session.execution.interrupted": {
        const reason = asString(data.reason)
        const safeReason = reason && INTERRUPT_REASONS.has(reason) ? reason : "unknown"
        this.emit(event, {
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
        const directories = eventDirectories(event)
        if (!this.inScope(this.sessions.get(sessionID), directories)) return
        this.rememberToolName(callID, sanitizeToolName(data.name))
        return
      }
      case "session.tool.called": {
        const name = this.lookupToolName(data.id)
        this.emit(event, { sessionID, status: meta?.status ?? "busy", line: `tool: ${name}` })
        return
      }
      case "session.tool.success": {
        this.forgetToolName(asString(data.id))
        return
      }
      case "session.tool.failed": {
        const name = this.lookupToolName(data.id)
        this.emit(event, {
          sessionID,
          status: meta?.status ?? "busy",
          line: `tool: ${name} failed`,
        })
        this.forgetToolName(asString(data.id))
        return
      }
      case "permission.asked":
        this.emit(event, {
          sessionID,
          status: "waiting",
          line: "permission: asked",
          urgent: true,
        })
        return
      case "permission.replied":
        this.emit(event, { sessionID, status: "busy", line: "permission: replied" })
        return
      case "session.text.ended": {
        if (!this.textCapture.enabled) return
        const directories = eventDirectories(event)
        let textMeta = this.sessions.get(sessionID)
        if (!confirmedInScope(textMeta, directories, this.config.projectDir)) return
        if (!textMeta) {
          textMeta = {}
          this.sessions.set(sessionID, textMeta)
        }
        if (textMeta.directory === undefined) {
          const scopedDirectory = directories.find((directory) =>
            sameProject(directory, this.config.projectDir),
          )
          if (scopedDirectory !== undefined) textMeta.directory = scopedDirectory
        }
        // Hydrate before capture so parentID can fill. Text itself never flows
        // through emit/flushNow: it has its own immediate post path.
        this.hydrate(event, sessionID, textMeta)
        this.textCapture.handle(event, textMeta, directories)
        return
      }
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

  /** Safety net for any entry that somehow retained a foreign directory. */
  prune(): void {
    for (const [sessionID, meta] of this.sessions) {
      if (meta.directory !== undefined && !sameProject(meta.directory, this.config.projectDir)) {
        this.clearSession(sessionID)
        this.sessions.delete(sessionID)
      }
    }
  }

  dispose(): void {
    for (const state of this.throttles.values()) {
      if (state.timer !== undefined) clearTimeout(state.timer)
    }
    this.throttles.clear()
    this.sessions.clear()
    this.toolNames.clear()
  }

  private applyUpdate(event: RawRecord, sessionID: string, data: RawRecord): void {
    const directories = eventDirectories(event)
    let meta = this.sessions.get(sessionID)
    if (!this.inScope(meta, directories)) return

    const scopedDirectory = directories.find((directory) =>
      sameProject(directory, this.config.projectDir),
    )
    if (!meta) {
      meta = { directory: scopedDirectory, status: "idle" }
      this.sessions.set(sessionID, meta)
    }
    if (!meta.directory) meta.directory = scopedDirectory
    if (!meta.project) meta.project = projectLabel(scopedDirectory)

    const info = asRecord(data.info) ?? asRecord(data.session) ?? data
    const agent = asString(info.agent)
    if (agent !== undefined) meta.agent = agent
    const title = asString(info.title)
    if (title !== undefined) meta.title = title
    if (info.parentID !== undefined) meta.parentID = asString(info.parentID) ?? null

    this.emit(
      event,
      { sessionID, status: meta.status ?? "idle", line: "" },
      directories,
    )
  }

  private inScope(meta: SessionMeta | undefined, directories: string[]): boolean {
    if (directories.length > 0) {
      return directories.some((directory) => sameProject(directory, this.config.projectDir))
    }
    if (!meta) return true
    return meta.directory === undefined || sameProject(meta.directory, this.config.projectDir)
  }

  private hydrate(event: RawRecord, sessionID: string, meta: SessionMeta): void {
    if (meta.hydrated || meta.hydrating) return

    const root = asRecord(this.client)
    const sessionApi = asRecord(root?.session) ?? asRecord(asRecord(root?.client)?.session)
    const get = sessionApi?.get
    if (typeof get !== "function") {
      meta.hydrated = true
      return
    }

    meta.hydrating = true

    void (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined
      let changed = false
      try {
        const controller = new AbortController()
        const timedOut = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort()
            reject(new Error("hydrate timeout"))
          }, HYDRATE_TIMEOUT_MS)
          const unref = asRecord(timer)?.unref
          if (typeof unref === "function") unref.call(timer)
        })

        const result: unknown = await Promise.race([
          get.call(sessionApi, { sessionID }, { signal: controller.signal }),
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
        // parentID is absent from text events, so one bounded session.get still
        // runs even when agent + title are already known.
        const parentID = hasOwn(info, "parentID")
          ? asString(info?.parentID) ?? null
          : hasOwn(resultRoot, "parentID")
            ? asString(resultRoot?.parentID) ?? null
            : undefined
        if (parentID !== undefined && meta.parentID !== parentID) {
          meta.parentID = parentID
          changed = true
        }

        if (changed && this.sessions.get(sessionID) === meta) {
          // Mark hydrated before emitting so the metadata frame cannot re-enter
          // hydration, and let the explicit project directory bypass re-deriving
          // scope from the synthetic frame.
          meta.hydrating = false
          meta.hydrated = true
          this.emit(
            event,
            { sessionID, status: meta.status ?? "idle", line: "" },
            [this.config.projectDir],
          )
        }
      } catch {
        // Hydration is best-effort and must never escape the event loop.
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        meta.hydrating = false
        meta.hydrated = true
      }
    })().catch(() => {})
  }

  private emit(event: RawRecord, line: PublishLine, directories?: string[]): void {
    const eventDirectoryList = directories ?? eventDirectories(event)
    let meta = this.sessions.get(line.sessionID)
    if (!this.inScope(meta, eventDirectoryList)) return

    const scopedDirectory = eventDirectoryList.find((directory) =>
      sameProject(directory, this.config.projectDir),
    )
    if (!meta && !line.removed) {
      meta = { directory: scopedDirectory, status: line.status }
      this.sessions.set(line.sessionID, meta)
    }
    if (meta && !meta.directory) meta.directory = scopedDirectory
    if (meta && !meta.project) meta.project = projectLabel(scopedDirectory)
    if (meta && !line.removed) meta.status = line.status
    if (meta && !line.removed) this.hydrate(event, line.sessionID, meta)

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
        state.timer = undefined
        const pending = state.pending
        state.pending = undefined
        if (pending) this.flushNow(pending)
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
      state = { lastPostAt: 0 }
      this.throttles.set(sessionID, state)
    }
    return state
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
          title: clampText(meta?.title, 120),
          project: meta?.project ? clampText(meta.project, 64) : "unknown",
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

  /**
   * The text path bypasses `emit`/`flushNow` entirely: no coalescing, no
   * throttle state, one POST per completed text part, fire-and-forget.
   */
  private postText(payload: TextPostPayload): void {
    try {
      void fetch(`${this.config.bffUrl}/api/sessions/text`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TEXT_POST_TIMEOUT_MS),
      }).catch(() => {})
    } catch {
      // A synchronous fetch failure is equally non-fatal.
    }
  }
}

export default Plugin.define({
  id: "daver-session-publisher",
  setup(ctx) {
    let config: Config | undefined
    try {
      config = resolveConfig(ctx)
    } catch {
      config = undefined
    }
    if (!config) return

    const eventApi = asRecord(ctx)?.event
    const subscribe = asRecord(eventApi)?.subscribe
    if (typeof subscribe !== "function") return

    const controller = new AbortController()
    const publisher = new SessionPublisher(config, ctx)
    const pruneTimer = setInterval(() => {
      try {
        publisher.prune()
      } catch {
        // A prune failure must never escape the timer.
      }
    }, PRUNE_INTERVAL_MS)
    const pruneUnref = asRecord(pruneTimer)?.unref
    if (typeof pruneUnref === "function") pruneUnref.call(pruneTimer)

    void (async () => {
      try {
        const stream = subscribe.call(eventApi, { signal: controller.signal }) as AsyncIterable<unknown>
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
      clearInterval(pruneTimer)
      publisher.dispose()
    }
  },
})
