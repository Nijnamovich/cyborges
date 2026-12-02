# daver-session-publisher

An opencode V2 plugin that publishes this project's agent-session status to the
local BFF at `POST ${bff_url}/api/sessions/status`.

It is deliberately **fire-and-forget**: every POST is bounded by a 1.5 s timeout,
wrapped in `try/catch`, and never awaited. There are no retries and no queue. A
dead or slow BFF cannot throw into, or stall, an opencode session.

## Install

The plugin autoloads from this exact path:

```text
.opencode/plugins/daver-session-publisher/index.ts
```

Restart opencode after installing or changing the plugin — plugins are loaded at
startup. The BFF must also be running and must expose the sessions endpoint; it
reads its bearer file at startup, so restart it after minting the token too.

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

1. Environment variables (if any of them is set, the JSON file is ignored):
   - `DAVER_SESSIONS_BFF_URL` — default `http://127.0.0.1:8080`
   - `DAVER_SESSIONS_TOKEN_FILE` — default
     `$XDG_CONFIG_HOME/daver-session-publisher/token`
     (`~/.config/daver-session-publisher/token`)
   - `DAVER_SESSIONS_PROJECT_DIR` — default: the plugin's own project root
     (via the opencode context or this file's location)
2. Otherwise, a single JSON config file at `DAVER_SESSIONS_PUBLISHER_CONFIG` or
   `~/.config/daver-session-publisher/config.json`:

```json
{
  "bff_url": "http://127.0.0.1:8080",
  "token_file": "/home/you/.config/daver-session-publisher/token",
  "project_dir": "/run/media/admin/Datos/projects/daver-home-system"
}
```

If anything is missing or invalid — token file absent, wrong permissions, bad
URL, unresolvable project directory, malformed JSON — the plugin publishes
**nothing** and never errors. It is a silent no-op when unconfigured.

## What it sends

Only events whose `location` belongs to `project_dir` are published. The body is:

```json
{
  "schema_version": 1,
  "session_id": "ses_...",
  "parent_id": "ses_...|null",
  "agent": "orchestrator",
  "title": "short title",
  "status": "idle|busy|retry|waiting|done|failed",
  "line": "tool: read",
  "occurred_at": "2026-11-30T12:00:00Z"
}
```

`session.deleted` sends `{ "schema_version": 1, "session_id": "...", "removed": true, "occurred_at": "..." }`.

`session.updated` and `session.renamed` refresh `agent` and `title` by posting the
current status with an empty `line`; the BFF merges empty text fields, so the last
line and the recent-lines ring are preserved.

Privacy: the plugin never reads or sends prompts, tool arguments, tool
inputs/outputs/results, reasoning, compaction summaries, shell text, or file
contents. A tool event contributes only a sanitized tool name, correlated by call
id from `session.tool.input.started` (`^[A-Za-z0-9_.:-]{1,40}$`, otherwise `tool`;
an unseen id falls back to `tool`). It never subscribes to message/text deltas.
Since ADR-0021 it may send one redacted assistant snippet per completed text part
(see below); user prompts remain forbidden.

Throttling: at most one POST per session per ~500 ms. `waiting`, `failed`, and
`idle`/`done` status transitions publish immediately and cancel a pending trailing
line update; other line updates inside the window are coalesced to the newest line
and flushed on a ~500 ms trailing timer. `line` is capped at 200 chars, `title` at
120, `agent` at 64, `session_id` at 128.

## Assistant text (ADR-0021)

The plugin captures exactly one additional event type and posts it to a **separate
additive route**, `POST ${bff_url}/api/sessions/text`:

```json
{
  "schema_version": 1,
  "session_id": "ses_...",
  "parent_id": "ses_...|null",
  "assistant_message_id": "msg_...",
  "ordinal": 0,
  "aggregate_id": "ses_...|null",
  "seq": 42,
  "text": "redacted assistant snippet"
}
```

- **Event.** Only `session.text.ended` is consumed (`data.text`). `started` carries
  no text and `delta` is not durable, so both are ignored, as is every other event
  type. There is no delta assembler and no fallback.
- **Ring.** The BFF keeps an in-memory 8-snippet ring per session and broadcasts it
  as `recent_text`; nothing is persisted. The publisher keeps no text.
- **Redaction before cap.** The full part text passes the ordered redaction table
  first (so PEM `BEGIN … END` pairing and URL userinfo survive), then format/bidi
  characters are stripped, whitespace is collapsed, and the result is capped at
  **280 runes** (never bytes). The BFF re-runs the same pipeline.
- **Separate post path.** Text bypasses the status coalescer entirely: it uses its
  own immediate fire-and-forget `postText` with a 1.5 s `AbortSignal` timeout. Two
  text parts 100 ms apart produce two POSTs. Text never flows through
  `emit`/`flushNow`.
- **Positive scope.** Text requires a confirmed in-scope session: a matching event
  `location.directory`, or a known meta whose `directory` matches `project_dir`.
  The status path's default-allow branch is never reused; no confirmation means no
  text POST.
- **Dedupe.** Identity is `aggregateID` + `seq` when both are present, otherwise
  `assistantMessageID` + `ordinal`. A bounded 512-entry seen-set drops a repeat
  before posting.
- **Parent attribution.** `parentID` is absent from the text event, so the plugin
  hydrates it through one guarded `session.get` and also keeps it from
  `session.created`/`session.updated`. A snippet that races ahead of hydration
  carries `parent_id: null` and the portal regroups it later.
- **Kill switch.** `DAVER_SESSIONS_TEXT=off` (also `false`/`0`/`no`) makes text
  capture a silent no-op in the publisher: no redaction, no POST. Status publishing
  is unchanged, and the BFF removes the route independently.

## Pre-existing sessions

Sessions created before the plugin loaded are not in its in-memory map, so no
state is fabricated for them. On the first admitted event for such a session, the
plugin issues one guarded, fire-and-forget `session.get({ sessionID })` (1.5 s
timeout) to fill `agent`/`title`/`parentID`; it now runs even when `agent` and
`title` are already known, because `parentID` must still be hydrated, and each
session is hydrated at most once. A first live event with no location is treated as
project-local, so it registers the session and publishes; a first event that names
another project is ignored.

## Scope

This is a **LAN / dev-machine** helper. It sends a bearer token over plain HTTP to
a local BFF. Do not expose the BFF or the token beyond the trusted network.
