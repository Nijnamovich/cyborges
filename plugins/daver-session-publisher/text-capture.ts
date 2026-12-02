/**
 * Assistant-text capture (ADR-0021).
 *
 * Pure module: no plugin/runtime imports and no direct fetch. The injectable
 * `post` callback keeps the dispatcher testable and keeps transport concerns in
 * the plugin entry point.
 */

import { sanitizeSnippet } from "./redact.ts"

/** The single allowlisted event type for the text path. */
export const ASSISTANT_TEXT_EVENT = "session.text.ended"

/** Bounded publisher seen-set size. */
export const MAX_SEEN = 512

/** Deny list of adjacent event types that carry forbidden data. */
export const FORBIDDEN_TEXT_EVENTS = [
  "session.inbox.enqueued",
  "session.inbox.delivered",
  "session.message",
  "session.message.content.updated",
  "message.part.updated",
  "session.compaction.started",
  "session.compaction.delta",
  "session.compaction.ended",
  "session.shell.started",
  "session.shell.ended",
  "session.reasoning.started",
  "session.reasoning.delta",
  "session.reasoning.ended",
  "session.step.failed",
  "session.tool.input.started",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
] as const

export type TextPostPayload = {
  schema_version: 1
  session_id: string
  parent_id: string | null
  assistant_message_id: string
  ordinal: number
  aggregate_id: string | null
  seq: number | null
  text: string
}

export interface TextCaptureMeta {
  parentID?: string | null
  directory?: string
}

export interface TextCaptureOptions {
  post: (payload: TextPostPayload) => unknown
  projectDir: string
  enabled?: boolean
}

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return value as RawRecord
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function sameProject(directory: string | undefined, projectDir: string): boolean {
  if (!directory) return false
  if (directory === projectDir) return true
  const prefix = projectDir.endsWith("/") ? projectDir : `${projectDir}/`
  return directory.startsWith(prefix)
}

/**
 * Kill switch: `DAVER_SESSIONS_TEXT` disables on off/false/0/no
 * (case-insensitive). Anything else — including unset — leaves text enabled.
 */
export function textEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.DAVER_SESSIONS_TEXT?.trim().toLowerCase()
  if (raw === undefined || raw === "") return true
  return !(raw === "off" || raw === "false" || raw === "0" || raw === "no")
}

/**
 * Positive-confirmation scope rule. When the event names directories, at least
 * one must match `projectDir`; otherwise the known meta must itself carry a
 * matching directory. The default-allow branch of the status path is never used.
 */
export function confirmedInScope(
  meta: TextCaptureMeta | undefined,
  directories: string[],
  projectDir: string,
): boolean {
  if (directories.length > 0) {
    return directories.some((directory) => sameProject(directory, projectDir))
  }
  return meta?.directory !== undefined && sameProject(meta.directory, projectDir)
}

/**
 * Dedupe identity: prefer `durable.aggregateID` + `durable.seq`; otherwise
 * `assistantMessageID` + `ordinal`. Never compare text content.
 */
export function textIdentity(data: RawRecord, event: RawRecord): string {
  const durable = asRecord(event.durable) ?? asRecord(data.durable)
  const aggregateID = asString(durable?.aggregateID) ?? asString(data.aggregateID)
  const seq = asNumber(durable?.seq) ?? asNumber(data.seq)
  if (aggregateID !== undefined && seq !== undefined) {
    return `agg:${aggregateID}:${seq}`
  }

  const sessionID = asString(data.sessionID) ?? ""
  const assistantMessageID = asString(data.assistantMessageID) ?? ""
  const ordinal = asNumber(data.ordinal)
  return `txt:${sessionID}:${assistantMessageID}:${ordinal ?? ""}`
}

/**
 * Captures completed assistant text parts and hands a fully-formed payload to
 * `post` immediately. It has no timer, throttle, queue or retry.
 */
export class TextCapture {
  private readonly post: (payload: TextPostPayload) => unknown
  private readonly projectDir: string
  /** Public so the dispatcher can skip the text branch entirely when off. */
  readonly enabled: boolean
  private readonly seen = new Set<string>()

  constructor(options: TextCaptureOptions) {
    this.post = options.post
    this.projectDir = options.projectDir
    this.enabled = options.enabled ?? true
  }

  /** Returns true only when a text POST was handed to `post`. */
  handle(event: unknown, meta: TextCaptureMeta | undefined, directories: string[]): boolean {
    const record = asRecord(event)
    if (!record) return false
    if (asString(record.type) !== ASSISTANT_TEXT_EVENT) return false
    if (!this.enabled) return false

    const data = asRecord(record.data)
    if (!data) return false

    const rawText = asString(data.text)
    if (!rawText || rawText.trim().length === 0) return false

    if (!confirmedInScope(meta, directories, this.projectDir)) return false

    const sessionID = asString(data.sessionID)
    const assistantMessageID = asString(data.assistantMessageID)
    const ordinal = asNumber(data.ordinal)
    if (sessionID === undefined || assistantMessageID === undefined || ordinal === undefined) {
      return false
    }

    const text = sanitizeSnippet(rawText)
    if (text.length === 0) return false

    if (!this.remember(textIdentity(data, record))) return false

    const durable = asRecord(record.durable) ?? asRecord(data.durable)
    const aggregateID = asString(durable?.aggregateID) ?? asString(data.aggregateID) ?? null
    const seq = asNumber(durable?.seq) ?? asNumber(data.seq) ?? null
    const parentID = asString(meta?.parentID) ?? null

    this.post({
      schema_version: 1,
      session_id: sessionID,
      parent_id: parentID,
      assistant_message_id: assistantMessageID,
      ordinal,
      aggregate_id: aggregateID,
      seq,
      text,
    })
    return true
  }

  /** Bounded insertion-order seen-set; a repeat never reaches `post`. */
  private remember(identity: string): boolean {
    if (this.seen.has(identity)) return false
    this.seen.add(identity)
    while (this.seen.size > MAX_SEEN) {
      const oldest = this.seen.values().next().value
      if (oldest === undefined) break
      this.seen.delete(oldest)
    }
    return true
  }
}
