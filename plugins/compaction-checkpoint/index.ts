import { Plugin } from "@opencode/plugin"

/**
 * Re-call compaction gate + checkpoint summary hook.
 *
 * Trigger (only): when an existing subagent/child session that already
 * responded is re-called with the same sessionID, the `prompt` hook compacts
 * the session BEFORE the new prompt is admitted. The gate is hard: if
 * compaction cannot be confirmed (missing API, failed compaction, timeout,
 * deleted session), the prompt hook throws so admission is vetoed and the
 * caller sees the failure.
 *
 * Brand-new subagent launches and primary (non-child) sessions are not gated.
 * The hook covers prompt inputs only; synthetic/skill/shell inputs bypass it.
 * See protocols/compaction.md.
 *
 * Kill switch: `CYBORGES_COMPACTION=off|false|0|no` disables the whole plugin
 * (no gate — operator emergency override).
 * Timeout: `CYBORGES_COMPACTION_TIMEOUT_MS` positive integer ms, default 120000.
 *
 * API shapes are from the installed opencode v2.6.7 embedded source and were
 * not live-tested here. `ctx.session.hook(name, cb)` returns a Promise that
 * resolves to `{ dispose: () => Promise<void> }`. `setup` awaits both hook
 * registrations before returning the cleanup function, so the runtime does not
 * process prompts in a setup-vs-registration window.
 */

const DEFAULT_TIMEOUT_MS = 120000
const MAX_SESSIONS = 512
const MAX_CHECKPOINT_CHARS = 8000
const CHECKPOINT_OPEN = "[compaction-checkpoint]"
const CHECKPOINT_CLOSE = "[/compaction-checkpoint]"

type RawRecord = Record<string, unknown>

interface SessionState {
  /** Latest checkpoint block seen in completed assistant text. */
  checkpoint?: string
  /** A completed assistant response has been observed for this session. */
  responded?: boolean
  /** Fresh summary for a gate-triggered compaction, consumed by the hook once. */
  pendingSummary?: string
}

interface CompactionWaiter {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
  settled: boolean
  startedSeen: boolean
  inputID?: string
  cleanup: () => void
}

function asRecord(value: unknown): RawRecord | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return value as RawRecord
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function describeError(error: unknown): string {
  const message = typeof error === "string" ? error : asString(asRecord(error)?.message)
  return message ?? "unknown error"
}

/** Kill switch: `CYBORGES_COMPACTION` disables on off/false/0/no (case-insensitive). */
function compactionEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.CYBORGES_COMPACTION?.trim().toLowerCase()
  if (raw === undefined || raw === "") return true
  return !(raw === "off" || raw === "false" || raw === "0" || raw === "no")
}

/** Positive integer milliseconds from env; missing or invalid falls back to the default. */
function resolveTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.CYBORGES_COMPACTION_TIMEOUT_MS?.trim()
  if (!raw || !/^[0-9]+$/.test(raw)) return DEFAULT_TIMEOUT_MS
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return DEFAULT_TIMEOUT_MS
  return parsed
}

function sessionIDFrom(data: RawRecord | undefined): string | undefined {
  if (!data) return undefined
  return (
    asString(data.sessionID) ??
    asString(asRecord(data.session)?.id) ??
    asString(asRecord(data.info)?.id)
  )
}

function hookSessionID(event: RawRecord): string | undefined {
  return (
    asString(event.sessionID) ??
    asString(asRecord(event.session)?.id) ??
    asString(asRecord(event.data)?.sessionID) ??
    asString(asRecord(event.info)?.id)
  )
}

function promptSessionID(event: RawRecord): string | undefined {
  return (
    asString(event.sessionID) ??
    asString(asRecord(event.session)?.id) ??
    asString(asRecord(event.data)?.sessionID) ??
    asString(asRecord(event.info)?.id)
  )
}

/** Accept wrapped `{ data: ... }` or bare results from session API reads. */
function unwrapRecord(value: unknown): RawRecord | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const data = asRecord(record.data)
  return data ?? record
}

function unwrapMessages(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value
  const record = asRecord(value)
  if (record && Array.isArray(record.data)) return record.data as unknown[]
  return undefined
}

function containsCompletedAssistant(messages: unknown[]): boolean {
  for (const item of messages) {
    const message = asRecord(item)
    if (!message) continue
    if (asString(message.type) !== "assistant") continue
    const time = asRecord(message.time)
    if (!time) continue
    if (time.completed === undefined || time.completed === null) continue
    if (message.error !== undefined && message.error !== null) continue
    return true
  }
  return false
}

function findLastCheckpoint(text: string): string | undefined {
  const close = text.lastIndexOf(CHECKPOINT_CLOSE)
  if (close === -1) return undefined
  const open = text.lastIndexOf(CHECKPOINT_OPEN, close)
  if (open === -1 || open >= close) return undefined
  const block = text.slice(open, close + CHECKPOINT_CLOSE.length).trim()
  return block.length > 0 ? block : undefined
}

function clampCheckpoint(block: string): string {
  if (block.length <= MAX_CHECKPOINT_CHARS) return block
  return `${block.slice(0, MAX_CHECKPOINT_CHARS)}\n[truncated]`
}

function buildSummary(checkpoint: string): string {
  return [
    "Compaction checkpoint (agent-authored; pull details on demand from the repository rather than replaying work):",
    checkpoint,
  ].join("\n")
}

function createWaiter(timeoutMs: number, sessionID: string): CompactionWaiter {
  let resolvePromise!: () => void
  let rejectPromise!: (error: Error) => void
  const promise = new Promise<void>((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  // Avoid an unhandled rejection if the waiter settles before the gate awaits it.
  void promise.catch(() => {})

  const waiter: CompactionWaiter = {
    promise,
    resolve: () => {
      if (waiter.settled) return
      waiter.settled = true
      waiter.cleanup()
      resolvePromise()
    },
    reject: (error: Error) => {
      if (waiter.settled) return
      waiter.settled = true
      waiter.cleanup()
      rejectPromise(error)
    },
    settled: false,
    startedSeen: false,
    cleanup: () => {},
  }

  const timer = setTimeout(() => {
    waiter.reject(
      new Error(
        `compaction gate timed out after ${timeoutMs}ms for session ${sessionID}; prompt vetoed`,
      ),
    )
  }, timeoutMs)
  waiter.cleanup = () => {
    clearTimeout(timer)
  }
  return waiter
}

export default Plugin.define({
  id: "compaction-checkpoint",
  setup: async (ctx) => {
    if (!compactionEnabled()) return

    const timeoutMs = resolveTimeoutMs()
    const root = asRecord(ctx)
    const sessionApi = asRecord(root?.session)
    const eventApi = asRecord(root?.event)
    const subscribe = eventApi?.subscribe
    const eventStreamAvailable = typeof subscribe === "function"

    const sessions = new Map<string, SessionState>()
    const waiters = new Map<string, CompactionWaiter>()
    const gates = new Map<string, Promise<void>>()
    const disposers: Array<() => unknown> = []
    const controller = new AbortController()
    let disposed = false

    const stateFor = (sessionID: string): SessionState => {
      let state = sessions.get(sessionID)
      if (!state) {
        state = {}
        sessions.set(sessionID, state)
        while (sessions.size > MAX_SESSIONS) {
          const oldest = sessions.keys().next().value
          if (oldest === undefined) break
          sessions.delete(oldest)
        }
      }
      return state
    }

    const finishWaiter = (sessionID: string, waiter: CompactionWaiter, error?: Error): void => {
      if (error) waiter.reject(error)
      else waiter.resolve()
      if (waiters.get(sessionID) === waiter) waiters.delete(sessionID)
    }

    const cancelWaiter = (sessionID: string, waiter: CompactionWaiter): void => {
      if (!waiter.settled) {
        waiter.settled = true
        waiter.cleanup()
      }
      if (waiters.get(sessionID) === waiter) waiters.delete(sessionID)
    }

    const isGateCompaction = (
      data: RawRecord | undefined,
      waiter: CompactionWaiter,
      matchInputID: boolean,
    ): boolean => {
      if (!data) return false
      const reason = asString(data.reason)
      if (reason === "manual") return true
      if (matchInputID) {
        const inputID = asString(data.inputID)
        if (inputID && waiter.inputID && inputID === waiter.inputID) return true
      }
      if (waiter.startedSeen && reason !== "auto") return true
      return false
    }

    const handle = (raw: unknown): void => {
      if (disposed) return
      const event = asRecord(raw)
      if (!event) return
      const type = asString(event.type)
      if (!type) return
      const data = asRecord(event.data)
      const sessionID = sessionIDFrom(data)
      if (!sessionID) return

      switch (type) {
        case "session.text.ended": {
          const state = stateFor(sessionID)
          state.responded = true
          const text = asString(data?.text)
          if (!text) return
          const block = findLastCheckpoint(text)
          if (!block) return
          state.checkpoint = clampCheckpoint(block)
          return
        }
        case "session.execution.succeeded": {
          stateFor(sessionID).responded = true
          return
        }
        case "session.compaction.started": {
          const waiter = waiters.get(sessionID)
          if (!waiter) return
          if (isGateCompaction(data, waiter, true)) waiter.startedSeen = true
          return
        }
        case "session.compaction.ended": {
          const waiter = waiters.get(sessionID)
          if (!waiter) return
          if (!isGateCompaction(data, waiter, false)) return
          const state = sessions.get(sessionID)
          if (state) state.pendingSummary = undefined
          finishWaiter(sessionID, waiter)
          return
        }
        case "session.compaction.failed": {
          const waiter = waiters.get(sessionID)
          if (!waiter) return
          if (!isGateCompaction(data, waiter, true)) return
          const state = sessions.get(sessionID)
          if (state) state.pendingSummary = undefined
          const detail = asString(data?.error) ?? "compaction failed"
          finishWaiter(
            sessionID,
            waiter,
            new Error(
              `compaction gate: compaction failed for session ${sessionID}; prompt vetoed (${detail})`,
            ),
          )
          return
        }
        case "session.deleted": {
          sessions.delete(sessionID)
          const waiter = waiters.get(sessionID)
          if (waiter) {
            finishWaiter(
              sessionID,
              waiter,
              new Error(`compaction gate: session ${sessionID} was deleted; prompt vetoed`),
            )
          }
          return
        }
        default:
          return
      }
    }

    const sessionAlreadyResponded = async (
      sessionID: string,
      info: RawRecord,
    ): Promise<boolean> => {
      if (sessions.get(sessionID)?.responded === true) return true
      if (info.outcome !== undefined && info.outcome !== null) return true
      const time = asRecord(info.time)
      if (time?.idle !== undefined && time.idle !== null) return true

      const context = sessionApi?.context
      if (typeof context !== "function") {
        throw new Error(
          `compaction gate: ctx.session.context is unavailable; cannot verify whether session ${sessionID} already responded; prompt vetoed`,
        )
      }
      let rawMessages: unknown
      try {
        rawMessages = await context.call(sessionApi, { sessionID })
      } catch (error) {
        throw new Error(
          `compaction gate: could not verify prior response for session ${sessionID}; prompt vetoed (${describeError(error)})`,
        )
      }
      const messages = unwrapMessages(rawMessages)
      if (!messages) {
        throw new Error(
          `compaction gate: message context for session ${sessionID} was unreadable; prompt vetoed`,
        )
      }
      return containsCompletedAssistant(messages)
    }

    const runRecallGate = async (sessionID: string): Promise<void> => {
      const compact = sessionApi?.compact
      if (typeof compact !== "function") {
        throw new Error(
          `compaction gate: ctx.session.compact is unavailable for session ${sessionID}; cannot confirm compaction; prompt vetoed`,
        )
      }
      if (!eventStreamAvailable) {
        throw new Error(
          `compaction gate: event stream is unavailable; cannot confirm compaction for session ${sessionID}; prompt vetoed`,
        )
      }

      const state = stateFor(sessionID)
      state.pendingSummary = state.checkpoint ? buildSummary(state.checkpoint) : undefined

      const prior = waiters.get(sessionID)
      if (prior) {
        finishWaiter(
          sessionID,
          prior,
          new Error(`compaction gate superseded for session ${sessionID}; prompt vetoed`),
        )
      }

      // Register the waiter BEFORE requesting compaction so no event is missed.
      const waiter = createWaiter(timeoutMs, sessionID)
      waiters.set(sessionID, waiter)
      let confirmed = false

      try {
        let admission: unknown
        try {
          admission = await compact.call(sessionApi, { sessionID })
        } catch (error) {
          throw new Error(
            `compaction gate: compact admission failed for session ${sessionID}; prompt vetoed (${describeError(error)})`,
          )
        }
        const admissionID = asString(asRecord(admission)?.id)
        if (admissionID) waiter.inputID = admissionID
        await waiter.promise
        confirmed = true
      } finally {
        const ownsPendingSummary = waiters.get(sessionID) === waiter
        cancelWaiter(sessionID, waiter)
        // A failed/vetoed/abandoned gate must leave no stale summary behind.
        if (!confirmed && ownsPendingSummary) state.pendingSummary = undefined
      }
    }

    const gatePrompt = async (sessionID: string): Promise<void> => {
      const get = sessionApi?.get
      if (typeof get !== "function") {
        throw new Error(
          `compaction gate: ctx.session.get is unavailable; cannot verify session ${sessionID}; prompt vetoed`,
        )
      }
      let rawInfo: unknown
      try {
        rawInfo = await get.call(sessionApi, { sessionID })
      } catch (error) {
        throw new Error(
          `compaction gate: could not verify session metadata for ${sessionID}; prompt vetoed (${describeError(error)})`,
        )
      }
      const info = unwrapRecord(rawInfo)
      if (!info) {
        throw new Error(
          `compaction gate: session metadata for ${sessionID} was unreadable; prompt vetoed`,
        )
      }

      const parentID = info.parentID
      if (parentID === undefined || parentID === null) return // primary session: not gated

      const responded = await sessionAlreadyResponded(sessionID, info)
      if (!responded) return // brand-new subagent launch: not gated

      // Re-call of an existing subagent session: hard gate, shared in-flight.
      const existing = gates.get(sessionID)
      if (existing) return existing
      let gate: Promise<void>
      gate = runRecallGate(sessionID).finally(() => {
        if (gates.get(sessionID) === gate) gates.delete(sessionID)
      })
      gates.set(sessionID, gate)
      return gate
    }

    const registerHook = async (
      name: string,
      callback: (event: unknown) => unknown,
    ): Promise<void> => {
      const hook = sessionApi?.hook
      if (typeof hook !== "function") return
      let registration: unknown
      try {
        registration = hook.call(sessionApi, name, callback)
      } catch {
        return
      }
      let resolved: unknown
      try {
        resolved = await registration
      } catch {
        // Registration failure leaves that hook absent (limitation); setup must not reject.
        return
      }
      const record = asRecord(resolved)
      const dispose = record?.dispose
      if (typeof dispose !== "function") return
      if (disposed) {
        try {
          void Promise.resolve(dispose.call(record)).catch(() => {})
        } catch {
          // Disposal failure during late registration is non-fatal.
        }
        return
      }
      disposers.push(() => dispose.call(record))
    }

    if (eventStreamAvailable) {
      void (async () => {
        try {
          const stream = subscribe.call(eventApi, {
            signal: controller.signal,
          }) as AsyncIterable<unknown>
          for await (const event of stream) {
            try {
              handle(event)
            } catch {
              // Event handling must never propagate into the session loop.
            }
          }
        } catch {
          // Aborted, reconnecting, or a dead stream: waiters time out closed.
        }
      })()
    }

    // Compaction hook: supply a FRESH checkpoint summary only for a compaction
    // this plugin requested from a re-call gate that it has observed start
    // manually (startedSeen). All other compactions leave `event.result`
    // untouched so the runtime's native summary is used.
    const compactionCallback = (rawEvent: unknown): void => {
      try {
        const event = asRecord(rawEvent)
        if (!event) return
        const sessionID = hookSessionID(event)
        if (!sessionID) return
        const state = sessions.get(sessionID)
        if (!state?.pendingSummary) return
        const waiter = waiters.get(sessionID)
        if (!waiter || !waiter.startedSeen) return
        event.result = { summary: state.pendingSummary }
        state.pendingSummary = undefined
      } catch {
        // A hook failure must never propagate into the runtime.
      }
    }

    // Prompt hook: intentional gate errors propagate to veto admission.
    const promptCallback = async (rawEvent: unknown): Promise<void> => {
      if (disposed) return
      const event = asRecord(rawEvent)
      if (!event) return
      const sessionID = promptSessionID(event)
      if (!sessionID) return
      await gatePrompt(sessionID)
    }

    // Await both registrations before activation completes, so no prompt is
    // processed in a setup vs. registration window.
    await Promise.all([
      registerHook("compaction", compactionCallback),
      registerHook("prompt", promptCallback),
    ])

    return () => {
      disposed = true
      controller.abort()
      for (const [sessionID, waiter] of [...waiters.entries()]) {
        finishWaiter(
          sessionID,
          waiter,
          new Error(`compaction gate: plugin disposed while waiting for session ${sessionID}`),
        )
      }
      waiters.clear()
      gates.clear()
      sessions.clear()
      for (const dispose of disposers.splice(0)) {
        try {
          void Promise.resolve(dispose()).catch(() => {})
        } catch {
          // Ignore hook disposal failures.
        }
      }
    }
  },
})
