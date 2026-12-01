# daver-session-publisher (global)

An opencode V2 plugin that publishes **every** session this runtime sees to the
local BFF at `POST ${bff_url}/api/sessions/status`. This is the machine-wide
installation: it has no project filter, so sessions from all projects are
published.

It is deliberately **fire-and-forget**: every POST is bounded by a 1.5 s timeout,
wrapped in `try/catch`, and never awaited. There are no retries and no queue. A
dead or slow BFF cannot throw into, or stall, an opencode session.

## Registration

The plugin is registered through the top-level `plugins` array in the global
config (`~/.config/opencode/opencode.json`):

```json
"plugins": [
  { "package": "./plugins/daver-session-publisher", "options": { "machine": "" } }
]
```

The path is config-relative, so a clone under any `$HOME` loads it.

opencode also autoloads `.opencode/plugins/` from each project. This copy is
registered explicitly so that its `options.machine` reaches `ctx.options`; an
autoloaded copy would not receive those options. Because the source lives under
`~/.config/opencode`, it applies to every project on the machine.

Restart opencode after installing or changing the plugin — plugins are loaded at
startup. The BFF must also be running and expose the sessions endpoint; it reads
its bearer file at startup, so restart it after minting the token too.

## Machine identifier

Resolved once at setup, in this order (each candidate trimmed and sanitised;
the first non-empty value wins):

1. `ctx.options.machine` from the `plugins` entry above (empty means "skip").
2. `DAVER_SESSIONS_MACHINE` environment variable.
3. `os.hostname()` (guarded; a lookup failure falls through).
4. `"unnamed"`.

Sanitisation collapses whitespace runs, strips `[` and `]`, and caps the value at
~40 characters. The result is stored on the config and used only as a title
prefix.

### `[machine] title` interim carrier

Every published title is sent as `[<machine>] <title>`, or `[<machine>]` when the
title is empty, clamped to 120 code points. The prefix is applied at POST time,
not when the title is stored, so a metadata refresh or hydration can never drop
it.

Why an interim carrier: the BFF schema is strict and rejects unknown fields, so
there is no dedicated `machine` field to send yet. Encoding the machine in the
title keeps the wire payload unchanged until the BFF gains that field.

## Coexistence with a project-local copy

A project-local `daver-session-publisher` (id `daver-session-publisher`) may
coexist with this global one (id `daver-session-publisher-global`). The ids
differ, so both load. Duplicate publishes are accepted because the BFF upserts
by `session_id`.

**Honest caveat:** while both publishers are active they race on the same title.
The local copy sends the bare title and this copy sends `[machine] title`, so the
BFF may show the prefixed and unprefixed forms *alternately* depending on which
POST lands last. Retire one of them if a stable title matters.

## Mint the token

Generate one token and give the **same value** to both files. The BFF file is
`/etc/daver-bff/sessions-token`, owned by the BFF service user with mode `0600`
(replace `<BFF_USER>` with the `User=` value from
`bff/ops/daver-bff.service`). Both a root-owned `0600` file (unreadable by the
service) and a `0640` file (rejected by the secret-file check outside
`$CREDENTIALS_DIRECTORY`) are rejected. The plugin's own copy is owner-owned
`0600`; the plugin silently refuses group/other readable token files.

```bash
TOKEN="$(openssl rand -hex 32)"

# BFF: owned by the BFF service user, 0600.
sudo install -d -m 0755 /etc/daver-bff
printf '%s\n' "$TOKEN" | sudo install -m 0600 -o <BFF_USER> /dev/stdin /etc/daver-bff/sessions-token

# opencode plugin: owned by the user running opencode, 0600.
install -d -m 0700 "$HOME/.config/daver-session-publisher"
printf '%s\n' "$TOKEN" | install -m 0600 /dev/stdin "$HOME/.config/daver-session-publisher/token"
```

Both copies hold the same generated value.

## Configuration

Resolution order:

1. Environment variables (if either is set, the JSON file is ignored):
   - `DAVER_SESSIONS_BFF_URL` — default `http://127.0.0.1:8080`
   - `DAVER_SESSIONS_TOKEN_FILE` — default
     `$XDG_CONFIG_HOME/daver-session-publisher/token`
     (`~/.config/daver-session-publisher/token`)
2. Otherwise, a single JSON config file at `DAVER_SESSIONS_PUBLISHER_CONFIG` or
   `~/.config/daver-session-publisher/config.json`:

```json
{
  "bff_url": "http://127.0.0.1:8080",
  "token_file": "/home/you/.config/daver-session-publisher/token"
}
```

If anything is missing or invalid — token file absent, wrong permissions, bad
URL, malformed JSON — the plugin publishes **nothing** and never errors. It is a
silent no-op when unconfigured. The token and session content are never logged.

## What it sends

Every session event is published (no project scoping). The body is:

```json
{
  "schema_version": 1,
  "session_id": "ses_...",
  "parent_id": "ses_...|null",
  "agent": "orchestrator",
  "title": "[machine] short title",
  "status": "idle|busy|retry|waiting|done|failed",
  "line": "tool: read",
  "occurred_at": "2026-11-30T12:00:00Z"
}
```

`session.deleted` sends `{ "schema_version": 1, "session_id": "...", "removed": true, "occurred_at": "..." }`.

`session.renamed` carries only `{ "sessionID", "title" }` and refreshes just the
`title`. `session.agent.selected` carries the new `agent` and refreshes just the
`agent`; it is how the agent changes after creation, so without it the portal
would show a stale creation-time agent. Both post the current status with an empty
`line`; the BFF merges empty text fields, so the last line and the recent-lines
ring are preserved. The `[machine]` prefix is reapplied on these frames too.

Privacy: the plugin never reads or sends prompts, message text, tool arguments,
tool inputs/outputs/results, or file contents. A tool event contributes only a
sanitized tool name, correlated by call id from `session.tool.input.started`
(`^[A-Za-z0-9_.:-]{1,40}$`, otherwise `tool`; an unseen id falls back to `tool`).
It never subscribes to message/text deltas.

Throttling: at most one POST per session per ~500 ms. `waiting`, `failed`, and
`idle`/`done` status transitions publish immediately and cancel a pending trailing
line update; other line updates inside the window are coalesced to the newest line
and flushed on a ~500 ms trailing timer. `line` is capped at 200 chars, `title` at
120, `agent` at 64, `session_id` at 128.

## Pre-existing sessions

Sessions created before the plugin loaded are not in its in-memory map, so no
state is fabricated for them. On the first event for such a session, the plugin
issues one guarded, fire-and-forget `session.get({ sessionID })` (1.5 s timeout)
to fill `agent`/`title`; each session is hydrated at most once. It prefers the
direct V2 `ctx.session.get` and falls back to `ctx.client.session.get` when the
direct form is absent. Hydration never blocks the event loop and never propagates
an error; in-flight requests are aborted on dispose.

## Subscribed events

The plugin passes an explicit `types` filter to `ctx.event.subscribe`, so the
runtime only streams what it handles:

`session.created`, `session.status`, `session.idle`,
`session.execution.started`, `session.execution.succeeded`,
`session.execution.failed`, `session.execution.interrupted`,
`session.tool.input.started`, `session.tool.called`, `session.tool.success`,
`session.tool.failed`, `permission.asked`, `permission.replied`,
`session.renamed`, `session.agent.selected`, `session.deleted`.

## Bounded state

Because there is no project filter, the plugin bounds its memory: both the
session map and the throttle map hold at most **512** entries. Adding a session
past the cap evicts the least-recently-seen session (tracked via `lastSeen`) and
its throttle; adding a throttle past the cap evicts the oldest `lastPostAt`. The
tool-name cache is independently capped at 512. No timer is used for eviction,
and a deleted session does not clear correlations belonging to other sessions.

## Scope

This is a **LAN / dev-machine** helper. It sends a bearer token over plain HTTP to
a local BFF. Do not expose the BFF or the token beyond the trusted network.
