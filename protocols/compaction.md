# Compaction Checkpoint Protocol

> A re-call hard-gate trigger + checkpoint convention for context compaction.
> It defines **what an agent writes in its final message** so a re-called
> subagent session can be compacted with a faithful checkpoint, and **how a
> resumed/compacted session continues**. It does not replace the runtime's
> compaction engine.

## 1. Purpose and ownership

- **Runtime owns native compaction and summarization.** `opencode.json` →
  `compaction` (`auto: true`, `buffer`) lets the opencode runtime compact a
  session when the context window fills; the runtime owns the algorithm, the
  summary, and trimming.
- **This protocol owns the checkpoint convention and the re-call gate
  contract:** what a checkpoint preserves, how a resumed session continues, and
  the rule that a re-called subagent session is compacted before it processes
  the new prompt.
- **The runtime plugin `plugins/compaction-checkpoint/index.ts` is the trigger
  mechanism.** It registers a `prompt` hook, and on a re-call of an existing
  subagent session it calls the runtime's compaction API (`ctx.session.compact`)
  and awaits manual compaction confirmation before the prompt may be admitted.
  It never compacts on its own.
- **Custom summary only on gate-triggered compaction.** For a compaction the
  plugin requests from the re-call gate, the runtime `compaction` hook lets the
  plugin supply the latest agent-authored checkpoint block as the summary
  (skipping the native model call per the runtime hook contract — **needs
  runtime verification**). Every other compaction (native/auto) leaves
  `event.result` untouched and uses the runtime's native summary.
- **Agents never implement compaction logic.** Any seat whose prompt references
  this protocol (currently `orchestrator`) writes the checkpoint block in its
  final assistant message; the plugin accepts the marker from any session. A
  seat does not write summaries to disk, does not restart itself, and does not
  call the compaction API. The primary `delivery` session is never gated
  (`parentID == null`), so it is not asked to emit a checkpoint.

## 2. Trigger: re-call hard gate (only)

**Only trigger.** When an existing child/subagent session that already
responded is **re-called with the same sessionID**, compact it **before** it
processes the new prompt. There is no completion-based trigger and no
turn-count trigger.

**Scope.**

- Gated: child/subagent sessions (`info.parentID != null`) that already
  responded.
- Not gated: the primary `delivery` session (`parentID == null`) and brand-new
  subagent launches (no prior response).
- Coverage: the `prompt` hook covers prompt inputs only. Synthetic, skill, and
  shell inputs bypass the prompt hook and are **not** gated.

**Mechanism (ordering guarantee).** The runtime awaits the `prompt` hook
sequentially before inbox admission and wake. For a gated re-call:

1. Resolve session metadata via `ctx.session.get({ sessionID })`. If `get`
   fails, the gate fails closed and throws — no silent bypass.
2. Determine "already responded": the plugin's tracked response set (updated on
   `session.text.ended` / `session.execution.succeeded`), or persisted
   `info.outcome !== undefined`, or `info.time.idle !== undefined`, or a message
   from `ctx.session.context({ sessionID })` that is an assistant message with
   `time.completed` set and no `error`. If not already responded, allow the
   prompt (brand-new subagent launch).
3. Register a per-session waiter **before** calling `ctx.session.compact`;
   require a **manual** compaction (`session.compaction.started` with
   `reason: "manual"` or the gate's inputID, followed by
   `session.compaction.ended` with `reason: "manual"`). Auto compaction events
   never satisfy the gate. Repeated/pending compaction resolves on the next
   manual `session.compaction.ended` for that session (correlation is by
   sessionID + manual reason, not solely by inputID).
4. Record the latest stored checkpoint block as `pendingSummary` so the
   `compaction` hook can supply it for this gate-triggered compaction; if no
   checkpoint block was stored, the native summary is used. The hook injects
   the summary only when a gate waiter is active for that session **and** that
   waiter has observed a manual `session.compaction.started` (`startedSeen`).
   `pendingSummary` is cleared on the matching gate
   `session.compaction.ended` / `session.compaction.failed`, on hook
   consumption, and by the gate's cleanup when the gate did not confirm.
   Unrelated/auto compaction events do not clear it or settle the waiter.
5. Await `ctx.session.compact({ sessionID })` (admission), then await the
   waiter until manual `session.compaction.ended` or a rejection
   (`session.compaction.failed`, `session.deleted`, timeout).
6. On confirmed manual `ended`, return normally so the new prompt is admitted.
   On failure, timeout, deleted session, missing `compact`/event-stream API, or
   unverifiable metadata, **throw**: admission is vetoed, no inbox item is
   admitted, no user message is persisted, and the caller sees the failure (for
   example, the subagent tool reports `Failed to prompt subagent:
   <sessionID>`; HTTP prompt fails). The compaction is confirmed **before** the
   re-called session processes the new prompt. A failed/vetoed gate clears
   `pendingSummary` in its cleanup, so no stale summary survives to a later
   compaction.

**Summary correlation.** If plugin event-stream delivery of
`session.compaction.started` lags behind the runtime invoking the `compaction`
hook, the hook sees `startedSeen === false` and falls back to the runtime's
native summary; it never injects the checkpoint into an auto/unrelated
compaction. The exact event-vs-hook ordering **needs runtime verification**.

**Busy sessions.** If the target session is busy, the compaction item waits for
the next step boundary. The gate waits up to the configured timeout and fails
closed if confirmation does not arrive:
`CYBORGES_COMPACTION_TIMEOUT_MS` (positive integer milliseconds, default
`120000`). Invalid values fall back to the default.

**Concurrency.** Per-session in-flight gates share one promise, so two
simultaneous prompt calls for the same session do not double-compact.

**Global registration, scoped gate.** The plugin is registered globally in
`opencode.json` and sees every session's prompt hook, but the gate predicate
limits compaction to re-called child/subagent sessions; every other session is
allowed immediately. Per-session state is bounded in memory.

**Emergency override.** `CYBORGES_COMPACTION=off` (also `false`, `0`, `no`,
case-insensitive) disables the whole plugin. When disabled there is **no gate**:
a re-called subagent session proceeds without a compaction check.

## 3. Checkpoint block convention

The agent writes this block **literally** in its final assistant message
(parser-friendly; the plugin reads only the text between the markers):

```text
[compaction-checkpoint]
objective: <one line: the goal>
status: done | in_progress | blocked
result: <verifiable evidence: test/command/criterion that passed, or "unverified">
files: <comma-separated key files changed/read>
decisions: <non-negotiable decisions/constraints>
next: <next concrete action, or "none">
[/compaction-checkpoint]
```

Rules:

- The marker is `[compaction-checkpoint]` … `[/compaction-checkpoint]`; the
  plugin uses the **last** such block in the completed assistant text and keeps
  it as the session's latest checkpoint.
- `status` is one of `done`, `in_progress`, `blocked`. It **guides resume**; it
  does **not** trigger compaction.
- `result` must be verifiable evidence or the literal `unverified` — never a
  fabricated pass.
- One line per field; keep each value short. The block is the only checkpoint
  payload; everything else is pulled on demand after resume.

### Mapping to the `## Resume instructions (if restart)` fields

The four resume fields in `agents/orchestrator.md` →
`## Resume instructions (if restart)` correspond to the block fields (the same
facts an `agent-snapshot` authored after a checkpoint should carry):

| Resume field (`agents/orchestrator.md`) | Checkpoint field(s) in the block |
|---|---|
| Original task | `objective` |
| Acceptance criteria still open | `status` + `result` + `next` (unchecked work) |
| Latest state | `result` + `files` + `decisions` |
| Next concrete step | `next` |

## 4. Resume flow (after a resume or compaction)

When a session resumes from a compacted summary (the checkpoint travels in the
runtime session summary and the agent's final message):

1. **Read the latest checkpoint summary** provided by the runtime.
2. **Revalidate the environment minimally** — cheap facts only, e.g.
   `git status`, and re-run the cheap verification command named in `result` if
   applicable. Do not replay the work.
3. **Branch on `status`:**
   - `done` — confirm the recorded `result` still holds and stop; do not redo
     completed work.
   - `in_progress` — continue at `next`.
   - `blocked` — surface the blocker (through the owning seat/`delivery`); do
     not guess.
4. **Pull details on demand** — read the files in `files`, inspect diffs, or
   re-read the relevant docs instead of loading the whole history.
5. **Never blindly replay an interrupted step.** Classify it as applied /
   not-applied / unknown with the same rule as
   [`session-recovery.md`](./session-recovery.md) → Mode 2; a step in the
   checkpoint's `next` that is ambiguous is surfaced, not re-executed.

## 5. What is NOT persisted / non-goals

- **No disk file.** The checkpoint lives only in the runtime session summary
  (the agent-authored hook summary on a gate-triggered compaction, or the
  runtime's native summary otherwise) and in the agent's final message. No
  `summary.md`, `output-full.md`, `manifest.md`, or any scratch checkpoint file
  is written to disk (same hard limit as `agents/orchestrator.md` →
  `## Hard Limits`).
- **No agent memory hijack.** `protocols/agent-memory.md` remains optional and
  default-off; this protocol neither writes nor reads that store and does not
  enable it.
- **No maintenance watcher — explicit reconciliation with
  `protocols/maintenance.md` §5.** `maintenance.md` §5 forbids a cron, scheduler,
  watcher, or self-trigger **for maintenance runs**: a maintenance run is never
  started because a timer or a prior report said so. This plugin is a different,
  operator-authorized rule: it is compaction-only and purely event-driven (a
  `prompt` hook plus confirmation events; the only timer is the per-gate
  timeout around a single compaction wait). It performs no repository scan,
  starts no maintenance run, and takes no agent-initiated action. No agent may
  cite this protocol to schedule or self-trigger a maintenance run.
- **No network, no telemetry.** The plugin reads completed assistant text only
  to locate the marker block and never posts anywhere.
- **Runtime owns native compaction and summarization.** The runtime's
  `compaction` block in `opencode.json` owns the algorithm and trimming. For a
  gate-triggered compaction the plugin requests — and only when its gate waiter
  is active and has observed a manual `session.compaction.started` — the
  runtime `compaction` hook lets the plugin supply the fresh checkpoint block
  as the summary (skipping the native model call per the runtime hook contract
  — **needs runtime verification**). All other compactions never inject the
  checkpoint; they use the runtime's native summary.

## 6. Limitations

- **Re-call detection is inferred.** The gate relies on `parentID` plus a prior
  completed response (tracked events, persisted `outcome` / `time.idle`, or a
  completed assistant message in the session context). If the runtime reports
  none of these for a session that did respond, the session is treated as a
  fresh launch and is not gated.
- **Prompt-hook coverage only.** Synthetic, skill, and shell inputs bypass the
  `prompt` hook, so re-calls through those paths are not gated.
- **Veto surface.** Throwing from the prompt hook vetoes admission (no inbox
  item, no persisted user message, immediate tool/HTTP failure). The exact
  error text and surface shape reported by the subagent tool/HTTP layer **needs
  runtime verification**.
- **Timeout trades safety for availability.** A busy session may not reach a
  step boundary before `CYBORGES_COMPACTION_TIMEOUT_MS`; the gate then fails
  closed and the prompt is vetoed.
- **Hook registration is awaited, then fail-open if missing.** `setup` is async
  and awaits both hook registrations before plugin activation completes, so
  there is no setup-vs-registration prompt window. If `ctx.session.hook` is
  missing or a registration rejects, that hook is absent (the other may still
  be active) and setup still resolves (no crash). Verify hook registration
  after restart.
- **Summary injection ordering.** The checkpoint summary is injected only when
  the session's gate waiter is active and has observed a manual
  `session.compaction.started`. If event-stream delivery of that `started`
  event lags behind the runtime invoking the `compaction` hook, the hook falls
  back to the runtime's native summary and never injects the checkpoint into an
  auto compaction. Exact event-vs-hook ordering **needs runtime verification**.
- **API shapes verified from installed v2.6.7 embedded source, not live-tested
  here.** `ctx.session.hook(name, cb)` returns `Promise<{ dispose: () => Promise<void> }>`;
  the prompt-hook payload, `session.compaction.*` event fields, and the
  `compaction` hook `event.result` contract should be re-verified after an
  opencode upgrade.
- **Native summary outside the gate.** Only gate-triggered compactions carry
  the agent-authored checkpoint summary via the runtime `compaction` hook (if
  the runtime exposes it and a matching manual `started` was observed); all
  other compactions use the native summary. A failed/vetoed gate clears its
  `pendingSummary`, so no stale summary leaks to a later compaction.
- **Kill switch removes the guarantee.** `CYBORGES_COMPACTION=off` disables the
  plugin entirely; with it off, re-called subagent sessions are not gated.

## 7. Cross-references

- [`agents/orchestrator.md`](../agents/orchestrator.md) → `## Context Budget`,
  `## Hard Limits`, and `## Resume instructions (if restart)` — owner of the
  working-set limit and consumer of the checkpoint convention.
- [`session-recovery.md`](./session-recovery.md) — interruption/STUCK recovery
  and the four resume fields the checkpoint maps to.
- [`maintenance.md`](./maintenance.md) §5 — cadence rule this protocol
  reconciles with (no maintenance cron/watcher; event-driven compaction-only
  plugin).
- [`agent-memory.md`](./agent-memory.md) — default-off memory contract, not used
  by this protocol.
- `plugins/compaction-checkpoint/README.md` — runtime plugin configuration and
  limitations.
