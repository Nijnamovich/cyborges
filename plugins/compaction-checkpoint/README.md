# compaction-checkpoint

A small opencode V2 plugin that hard-gates re-called subagent sessions with
runtime compaction, plus the checkpoint convention defined in
[`protocols/compaction.md`](../../protocols/compaction.md).

**Only trigger — re-call hard gate.** When an existing child/subagent session
that already responded is **re-called with the same sessionID**, the plugin
compacts it **before** it processes the new prompt:

- The `prompt` hook runs before inbox admission and wake.
- The plugin resolves session metadata with `ctx.session.get`, checks that the
  session has a parent (`parentID != null`) and has already responded, then calls
  `ctx.session.compact({ sessionID })` and waits for **manual** compaction
  confirmation (`session.compaction.started` with `reason: "manual"` or the
  gate's inputID, then `session.compaction.ended` with `reason: "manual"`).
- The gate is **hard**: if compaction cannot be confirmed (missing API,
  `session.compaction.failed`, `session.deleted`, timeout, or unverifiable
  metadata), the hook throws, so admission is vetoed (no inbox item, no
  persisted user message) and the caller sees the failure.
- Brand-new subagent launches (`parentID != null`, no prior response) and the
  primary `delivery` session (`parentID == null`) are **not** gated.
- The plugin never implements compaction itself: the runtime compacts. If the
  runtime exposes a `compaction` hook, a gate-triggered compaction carries the
  latest agent-authored checkpoint block as its summary **only when the gate
  waiter is active and has observed a manual `session.compaction.started`**
  (skipping the native model call per the runtime hook contract — needs runtime
  verification); every other compaction leaves `event.result` untouched and
  uses the runtime's native summary.

There is no completion-based or turn-count trigger.

## Configuration

Environment variables (the supported configuration; opencode V2 plugin
`options` pass-through is unverified, so `opencode.json` passes no options):

| Variable | Meaning | Default |
|---|---|---|
| `CYBORGES_COMPACTION` | Kill switch: `off`, `false`, `0`, or `no` (case-insensitive) disables the plugin entirely. When disabled there is **no gate** (emergency override). Any other value — including unset — leaves it enabled. | enabled |
| `CYBORGES_COMPACTION_TIMEOUT_MS` | Positive integer milliseconds the gate waits for manual compaction confirmation before failing closed. Invalid or non-positive values fall back to the default. | `120000` |

Restart opencode after changing env vars or the plugin file — plugins load at
startup.

The plugin is registered in `opencode.json` → `plugins` as
`{ "package": "./plugins/compaction-checkpoint" }`. It is registered globally
and sees every session's prompt hook, but only re-called child/subagent sessions
that already responded are compacted; every other session is allowed
immediately.

## Signals consumed

Event handling is defensive: unknown payload shapes are ignored and no error
escapes into the event loop. Only intentional fail-closed gate errors propagate
from the `prompt` hook (they are the veto).

- `prompt` hook — runs before inbox admission/wake. Resolves session metadata
  via `ctx.session.get`; checks already-responded; on a gated re-call requests
  compaction and awaits manual confirmation. Throws to veto on failure/timeout.
- `ctx.session.context({ sessionID })` — used only when event/persisted
  response signals are absent, to detect a completed assistant message
  (`type: "assistant"`, `time.completed` set, no `error`).
- `session.text.ended` — marks the session responded and stores the last
  `[compaction-checkpoint]...[/compaction-checkpoint]` block (per assistant text
  part). It does not trigger compaction.
- `session.execution.succeeded` — marks the session responded.
- `session.compaction.started` — marks the gate's manual compaction as started
  (`startedSeen`) when `reason: "manual"` or `inputID` matches the gate's
  admission item.
- `session.compaction.ended` — resolves the gate waiter only for a matching
  manual compaction (or one the gate saw start manually) **and only then**
  clears `pendingSummary`. Auto/unrelated compaction events do not satisfy the
  gate, do not settle the waiter, and do not clear `pendingSummary`.
- `session.compaction.failed` — rejects the gate waiter only for a matching
  manual compaction and only then clears `pendingSummary`. Auto/unrelated
  compaction failures are ignored.
- `session.deleted` — drops session state and rejects any pending waiter.

Repeated/pending compaction is correlated by sessionID + manual reason (not
solely by inputID): a gate resolves on the next manual `session.compaction.ended`
for that session. A failed/vetoed gate clears `pendingSummary` in its own
cleanup, so no stale summary survives to a later compaction.

## Checkpoint marker

```text
[compaction-checkpoint]
objective: <one line: the goal>
status: done | in_progress | blocked
result: <verifiable evidence, or "unverified">
files: <comma-separated key files changed/read>
decisions: <non-negotiable decisions/constraints>
next: <next concrete action, or "none">
[/compaction-checkpoint]
```

The marker is stored as the session's latest checkpoint and used only as the
summary for a gate-triggered compaction (if present). `status` guides resume; it
does **not** trigger compaction.

## Privacy

- Reads completed assistant text **only** to locate the marker block; it does
  not store or forward the rest of the message.
- Keeps at most the latest checkpoint block per session in memory (bounded map;
  evicted on overflow and cleared on `session.deleted` and plugin dispose).
- Never posts anywhere; no network calls; no files written.

## Hook behavior

`setup` is async: it awaits both hook registrations before plugin activation
completes, so no prompt is processed in a setup-vs-registration window.
`ctx.session.hook(name, cb)` returns a Promise resolving to
`{ dispose: () => Promise<void> }`. Dispose callbacks are stored and invoked on
cleanup (or immediately if registration resolves after disposal). If
`ctx.session.hook` is missing or a registration rejects, that hook is absent
and setup still resolves.

- `prompt` — the hard gate described above. Per-session in-flight gates share
  one promise so two simultaneous prompt calls do not double-compact.
- `compaction` — a fresh summary is set **only** on a gate-triggered
  compaction: `pendingSummary` is stamped from the latest stored checkpoint
  block before the gate calls `compact`. The callback injects
  `event.result = { summary: <pendingSummary> }` only when **all** hold:
  `pendingSummary` exists for the session, a gate waiter is active for that
  session, and that waiter has `startedSeen === true` (a manual
  `session.compaction.started` was observed). On injection it clears
  `pendingSummary`; otherwise it leaves `event.result` untouched so the
  runtime's native summary is used. `pendingSummary` is also cleared on a
  matching gate `session.compaction.ended` / `session.compaction.failed` and in
  the gate's cleanup when the gate did not confirm, so a failed/vetoed gate
  leaves no stale summary.

If event-stream delivery of `session.compaction.started` lags behind the
runtime invoking the `compaction` hook, `startedSeen` is still false and the
hook falls back to the native summary; it never injects the checkpoint into an
auto/unrelated compaction.

The callback signature and the `event.result` contract are **unverified**
against the installed runtime; everything in both callbacks is wrapped in
try/catch (except the intentional gate veto on `prompt`), and the plugin still
works as a pure gate if the `compaction` hook is absent or behaves differently.

## Limitations

- **Re-call detection is inferred.** The gate relies on `parentID` plus a prior
  completed response (tracked events, persisted `outcome` / `time.idle`, or a
  completed assistant message in context). If the runtime reports none of these,
  the session is treated as a fresh launch and is not gated.
- **Prompt-hook coverage only.** Synthetic, skill, and shell inputs bypass the
  `prompt` hook and are not gated.
- **Veto surface.** Throwing from the prompt hook vetoes admission (no inbox
  item, no persisted user message, immediate tool/HTTP failure); the exact error
  text and surface shape reported by the subagent tool/HTTP layer needs runtime
  verification.
- **Timeout.** A busy session may wait for a step boundary; if manual
  confirmation does not arrive within `CYBORGES_COMPACTION_TIMEOUT_MS`, the gate
  fails closed and vetoes the prompt.
- **Hook registration is awaited, then fail-open if missing.** `setup` awaits
  both hook registrations before activation completes. If `ctx.session.hook`
  is missing or a registration rejects, that hook is absent (the other may
  still be active) and setup still resolves (no crash). Verify hook
  registration after restart.
- **Summary injection ordering.** The checkpoint summary is injected only when
  the session's gate waiter is active and has observed a manual
  `session.compaction.started`. If event-stream delivery of `started` lags
  behind the runtime invoking the `compaction` hook, the hook falls back to the
  runtime's native summary and never injects into an auto compaction. Exact
  event-vs-hook ordering needs runtime verification.
- **API shapes verified from installed v2.6.7 embedded source, not live-tested
  here.** Prompt-hook payload, `session.compaction.*` event fields,
  `ctx.session.compact` admission semantics, the hook skipping the native model
  call, and the `compaction` hook payload/`event.result` contract should be
  re-verified after an opencode upgrade.
- **Native summary outside the gate.** Only gate-triggered compactions carry
  the agent-authored checkpoint summary via the hook (if the runtime exposes it
  and a matching manual `started` was observed); all other compactions use the
  native summary. A failed/vetoed gate clears its `pendingSummary`, so no stale
  summary leaks to a later compaction.
- **Kill switch removes the guarantee.** With `CYBORGES_COMPACTION=off` there is
  no gate; re-called subagent sessions proceed without a compaction check.
- **No maintenance behavior.** This plugin performs no repository scan and
  triggers no maintenance run; see `protocols/maintenance.md` §5 and
  `protocols/compaction.md` §5 for the reconciliation.

## Verify after restarting opencode

- Confirm the config still parses: `python3 -m json.tool opencode.json`.
- Re-call a subagent session that already responded and confirm a manual
  compaction ends **before** the new prompt is processed (and that a fresh
  subagent launch is not gated).
- Test the failure/timeout veto: set `CYBORGES_COMPACTION_TIMEOUT_MS=1` (or use
  a busy session) and confirm the re-call prompt fails rather than proceeding,
  with a clear `compaction gate` error.
- Confirm `CYBORGES_COMPACTION=off` disables the gate entirely.
- If the runtime logs hook registration/results, verify both hooks registered
  and whether `event.result` summary injection takes effect; if the `compaction`
  hook is absent, the native summary path still applies.
