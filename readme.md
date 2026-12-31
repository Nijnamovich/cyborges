# CyBorges — Global opencode Configuration

This repository **is** the global configuration of the opencode agent system
(delivery, orchestrator, coder, tester, …). Clone it into `~/.config/opencode`
(or `$XDG_CONFIG_HOME/opencode`) and every project on the machine shares the
same agents.

- **One copy per machine.** No per-project `.opencode/` copies, no duplicated
  agent prompts.
- **Global config, per-project docs.** The agent system lives here; project
  facts live in each project's `docs/` and are resolved per session.
- **Portable.** The install is a git clone; no absolute paths are hardcoded.
  Machine-specific paths (e.g. an MCP server binary) must be provided through a
  gitignored `opencode.local.json` override, never committed here.

## Install (per machine)

```bash
git clone https://github.com/Nijnamovich/cyborges.git ~/.config/opencode
```

There is no separate install step: opencode reads the config directly from the
clone. Update with `git pull` in the clone and validate with
`bash scripts/validate-agent.sh`.

## Path contract

Two path vocabularies coexist. The normative resolution rule is the
`references.agent-system.description` in `opencode.json` (opencode injects that
reference's absolute root into every agent's context).

| Vocabulary | Examples | Resolves against |
|---|---|---|
| **Agent-system assets** | `agents/`, `protocols/`, `code-lang/`, `scripts/` | The `agent-system` reference in `opencode.json` |
| **Project documents** | `docs/project.md`, `docs/context/**` | The session working directory (each project's repo) |

This repo deliberately declares **no** `instructions` key. On opencode V2
`instructions` is a documented no-op — accepted but **not loaded** — and V2's
only ambient instruction source is `AGENTS.md`, which this repo deliberately
does not ship. Project docs are therefore read **on demand** from explicit
paths. A project that wants explicit `docs/context` / `docs/protocols`
references declares them in its own `opencode.json` `references` block.

**Golden rule:** never create a global `docs/`, and never hardcode an absolute
path. The read tool does not expand `~`.

## Structure

```
~/.config/opencode/              # == this repository
├── opencode.json                # Runtime config + per-agent `agents.<id>.model` map
├── readme.md                    # This file
│
├── agents/                      # FLAT global agents (the runtime scans agents/*.md)
│   ├── delivery.md              # Interface with the human (primary)
│   ├── orchestrator.md          # Coordinator (deeply delegable)
│   ├── coder.md                 # Implementation (language=angular|go|css|blood)
│   ├── tester.md                # Tests (framework=vitest|karma-jasmine|playwright|go)
│   ├── reviewer.md              # Code review, front-end/UI review
│   ├── architect.md             # Design
│   ├── explorer.md              # Search and mapping (read-only)
│   ├── external-scout.md        # External docs via webfetch
│   ├── interpreter.md           # Step 0 normalization + image inspection
│   ├── analista.md              # Second opinion
│   ├── documenter.md            # Documentation + comment pruning
│   └── *.schema.json            # Structured-return schemas
│
├── protocols/                   # Agent operating conventions (read on demand)
│   └── docs-templates/          # Copyable per-project docs skeleton (never a global docs/)
├── code-lang/                   # Coding standards (read on demand)
│   ├── default/standards.md      # Language-agnostic design baseline
│   ├── angular/standards.md      # Angular-specific guidance and references
│   ├── css/standards.md          # CSS guidance adapted from good-css
│   ├── go/standards.md           # Maintainer placeholder; no Go guidance yet
│   └── blood/standards.md        # Blood guidance (pre-alpha language)
└── scripts/                     # Validators
```

> A `plugins/` directory and a root `package.json` + lockfile are **optional**:
> they exist only if you add portable plugins (or other JS dependencies). This
> repo ships **neither** — do not add an empty `package.json` just to match a
> diagram. Any `node_modules/` is gitignored.

## Available agents

Defined in `agents/<id>.md` (`subagent` mode, except `delivery` which is
`primary`). Invoked from `delivery` or `orchestrator` via the subagent tool.

This table owns the **purposes** (all agents, including `delivery`, `orchestrator`
and `interpreter`). The dispatch contract — structured returns and the per-seat
dispatch rules — is the authoritative table in `agents/orchestrator.md` →
`## Available Subagents`; it is not duplicated here.

| Agent | Purpose |
|---|---|
| `delivery` | Interface with the human. Does NOT delegate technical work to itself. |
| `orchestrator` | Executes Phase 2 (Reduce), coordinates multi-step work, fans out subagents. |
| `coder` | Implementation (`language=angular|go|css|blood`). Returns `CoderOutput`. |
| `tester` | Tests (`framework=vitest|karma-jasmine|playwright|go`). Returns `TesterOutput`. |
| `reviewer` | Code review, security, performance, front-end/UI review. Returns `ReviewerOutput`. |
| `architect` | Design, boundaries, patterns. Returns `ArchitectOutput`. |
| `analista` | Second opinion, plan critique, stuck-recovery. Returns `AnalystOutput`. |
| `explorer` | Search and mapping in the repo. Returns `ExplorerOutput`. |
| `external-scout` | Brings docs of external libraries via webfetch. |
| `interpreter` | Normalizes the prompt (Step 0) and inspects a single image. |
| `documenter` | Writes/maintains `docs/`, then closes the cycle by pruning comments the docs made redundant. Returns `DocumenterOutput`. |

Each agent's model is set **manually by the operator** at `opencode.json` →
`agents.<id>.model` — one entry per agent that pins a model. Changing a model =
editing that entry and restarting opencode. A `model:` in an agent's frontmatter
(`agents/<id>.md`) remains an optional override; a seat with no model configured
— neither in `opencode.json` nor in its frontmatter — inherits the model of the
primary agent that invokes it. The orchestrator does not override a model at
dispatch time: `reviewer` and `analista` stay independent second opinions in
*what they check*, not in which model family runs them. An explicit model
supplied in the handoff wins.

## Protocols

The protocols live in `protocols/`:

- [`prompt-pipeline.md`](./protocols/prompt-pipeline.md) — Step 0 (Interpret) is
  executed by the `interpreter`; Phase 2 (Reduce) is executed by the
  `orchestrator`.
- [`dispatch.md`](./protocols/dispatch.md) — turn-entry procedure for the
  `delivery` seat: the interpreter-first gate, the "about to ask" tripwire, and
  the hand-off into the pipeline.
- [`orchestrate.md`](./protocols/orchestrate.md) — pre-action thinking process for
  the `orchestrator` seat: Protocol Discovery → Context Refresh → Proposal →
  Implementation → Verification → Documentation. [Independent checks](./protocols/orchestrate.md#independent-checks)
  pair high-impact changes with review and user scenarios, track which results
  survive a correction, and document the optional `--check-tests` helper.
- [`subagent-spec-template.md`](./protocols/subagent-spec-template.md) — canonical
  shape for subagent definitions.
- [`subagent-return-check.md`](./protocols/subagent-return-check.md) — shared manual
  return assessment, optional checker, and bounded schema repair (not a runtime hook).
- [`session-recovery.md`](./protocols/session-recovery.md) — recovery flow for
  interrupted or STUCK sessions in the delivery → orchestrator → subagent
  hierarchy.
- [`compaction.md`](./protocols/compaction.md) — compaction checkpoint
  convention and re-call hard gate: a re-called subagent session that already
  responded is compacted before it processes the new prompt; the agent-authored
  marker, the four resume fields it maps to, and the resume flow.
- [`broad-investigation-template.md`](./protocols/broad-investigation-template.md) —
  5-section scaffold for prompts that map, inventory, or audit the repo.
- [`agent-memory.md`](./protocols/agent-memory.md) — optional, default-off memory
  contract (semantic + episodic tiers); a contract only, no writer.
- [`security-review.md`](./protocols/security-review.md) — stack-neutral security
  review: boundary gate, verdicts, severity anchors, and a coverage ledger;
  source-read-only.
- [`owasp-analysis.md`](./protocols/owasp-analysis.md) — OWASP application
  analysis: surface → framework selection, Top 10 matrix, ASVS/API/MASVS
  companions; builds on `security-review.md` for gate, verdicts, severity and
  ledger.
- [`maintenance.md`](./protocols/maintenance.md) — periodic, on-demand repository
  maintenance: comment minimization, dependency and linter review, docs-vs-scripts
  verification, merged-branch inventory, additional hygiene checks, and one
  consolidated read-only report.
- [`ui-design.md`](./protocols/ui-design.md) — UI design criteria for pages and screens: a
  design brief, eleven design domains plus usability heuristics with checkable acceptance
  conditions, the WCAG 2.2 AA contrast rules, and an evidence discipline that marks unmeasured
  or unobserved claims as pending; used by `architect` (design), `coder`
  (`language=angular|css`, implementation), `tester` (capture evidence) and `reviewer`
  (delivered-UI audit).
- [`system-design-review.md`](./protocols/system-design-review.md) — operating loop for a
  non-UI system/service/component design: scope → estimation → high-level design → deep dive →
  trade-offs → wrap-up, with back-of-envelope discipline and checkable design acceptance
  conditions.
- [`design-tradeoff-analysis.md`](./protocols/design-tradeoff-analysis.md) — structured option
  comparison: named drivers, at least two options plus "do nothing", reversibility and cost,
  then an ADR, with genuine ties escalated to `analista`.
- [`external-knowledge-ingestion.md`](./protocols/external-knowledge-ingestion.md) —
  license-gated intake of external knowledge: a hard-stop license gate, inventory → taxonomy →
  distill → attribute → register → review, untrusted-content rules, and bounded reads.
- [`design-doc-template.md`](./protocols/design-doc-template.md) — template scaffold for the
  durable design document a system-design review produces.
- [`adr-template.md`](./protocols/adr-template.md) — template scaffold for a one-decision
  Architecture Decision Record, including naming, superseding, and registry rules.
- [`capacity-estimate-template.md`](./protocols/capacity-estimate-template.md) — template
  scaffold for a back-of-envelope worksheet covering traffic, storage, bandwidth, cache, and
  fan-out.
- [`system-design-primitives.md`](./protocols/system-design-primitives.md) — offline-fallback
  catalog of 28 distilled system-design primitives, one per source chapter, with attribution
  and per-chapter links.

`system-design-review.md`, `design-tradeoff-analysis.md`, and
`external-knowledge-ingestion.md` are operating protocols; the `-template.md` files are
copyable scaffolds, and `system-design-primitives.md` is a read-only catalog.

## Coding standards

Standards live in `code-lang/` and are loaded on demand by
[`coder`](./agents/coder.md):

- [`default/standards.md`](./code-lang/default/standards.md) — language-agnostic
  architectural principles, not a list of supported languages.
- [`angular/standards.md`](./code-lang/angular/standards.md) — Angular-specific
  guidance and canonical references.
- [`css/standards.md`](./code-lang/css/standards.md) — CSS styling guidance
  adapted from [good-css](https://good-css.com/) and its linked references.
- [`go/standards.md`](./code-lang/go/standards.md) — maintainer placeholder;
  contains no Go guidance.
- [`blood/standards.md`](./code-lang/blood/standards.md) — Blood language
  guidance grounded in the official Blood project docs (pre-alpha; verify
  details against the pinned toolchain).

## Agent permissions

- Global runtime permission rules live in `opencode.json` as the top-level
  `permissions` array of `{ action, resource, effect }`. Each agent also carries
  its own `permission:` block in its `.md` frontmatter. Valid V2 permission
  actions include `read`, `edit`, `glob`, `grep`, `list`, `bash`, `task`,
  `webfetch`, `websearch`, `question`, `external_directory`, `lsp`, `skill`,
  `execute`, `browser`, and `doom_loop`; `task` is the subagent-dispatch gate.
  `webfetch`/`websearch` are first-class V2 actions — verified against the
  installed runtime — so `external-scout`'s `webfetch: allow` and `delivery`'s
  `webfetch: deny` are legitimate rules, not leftovers.
  `execute` (Code Mode) and `browser` are the live V2 permissions reference's
  names for those two tool families; re-verify them against the installed
  runtime before relying on them as a hard boundary.
- **Two permission vocabularies.** The top-level `permissions` array in
  `opencode.json` uses the runtime's action names verbatim — notably `shell` for
  shell execution (the shell tool asserts `action: "shell"`), `edit` for
  edit/write/patch, and `subagent` for dispatch. Each agent's `permission:`
  block in its `.md` frontmatter uses the agent-config keys (`bash`, `task`,
  `edit`, `read`, …), which the runtime aliases to `shell` / `subagent` /
  `edit`. Do NOT rename `shell` → `bash` in the global array: that turns the
  shell rules inert, because the evaluated action is `shell`. Verified against
  the installed runtime v2.0.8.
- Self `permission.task` grants remain on `explorer` and `reviewer` only — the
  two agents whose bodies document self fan-out (`## Sampling and Fan-out`).
  Every other subagent does not recurse and carries no `task` grant.
- `orchestrator` and the subagents have no external skills pre-enabled. Any
  built-in skills come from the opencode runtime itself, not from this repo (the
  runtime owns the skill names, which may change). **This repo ships no skills by
  design**: operating conventions are `protocols/*.md` and coding standards are
  `code-lang/**/standards.md` — intentionally prose markdown, not
  `.opencode/skills/`, because skills are strict-text and protocols are the
  preferred mechanism here.
- All project info lives in each project's `docs/context/` and is read **on
  demand**.
- **Structured returns are a prose contract, not runtime-enforced.** The V2
  `output_schema` behavior is specified in
  [`protocols/subagent-spec-template.md`](./protocols/subagent-spec-template.md)
  (the SSOT), and `scripts/validate-agent.sh` performs the structural check on
  `agents/*.schema.json`.
- **`delivery`, `orchestrator`, and `external-scout` are prose-only contracts by
  design** — no `output_schema` is intended for them. `delivery` and `orchestrator`
  do carry a typed **coordination envelope** on the two hops between them (`status`
  / `files_changed` / `subagent_outcomes` around the markdown report), defined in
  `agents/orchestrator.md` → `## Handoff Protocol`; the envelope is a convention,
  not an `output_schema`, so the prose-only statement still holds.

### Per-seat tool posture

Every seat's posture is explicit. The global `permissions` array is the base policy;
an agent's frontmatter adds its own rules after the global ones (last matching rule
wins), so a `deny` here restricts a seat and an `allow` only fills a gap the global
array leaves (`no match → ask`). This table is authoritative for *which tool belongs
to which seat*; the frontmatter is its enforceable subset.

| Agent | read | edit | glob | grep | shell | webfetch | websearch | question | skill | subagent | execute | browser |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `delivery` | allow | allow | allow | allow | allow | deny | deny | allow | allow | allow | deny | deny |
| `orchestrator` | allow | deny | allow | allow | allow | deny | deny | deny | deny | allow | deny | deny |
| `coder` | allow | allow | allow | allow | allow | deny | deny | deny | deny | deny | allow | allow |
| `tester` | allow | deny | allow | allow | allow | deny | deny | deny | deny | deny | allow | allow |
| `reviewer` | allow | deny | allow | allow | allow | deny | deny | deny | deny | allow | deny | deny |
| `architect` | allow | deny | allow | allow | deny | deny | deny | deny | deny | deny | deny | deny |
| `analista` | allow | deny | allow | allow | deny | deny | deny | deny | deny | deny | deny | deny |
| `explorer` | allow | deny | allow | allow | deny | deny | deny | deny | deny | allow | deny | deny |
| `interpreter` | allow | deny | allow | allow | deny | deny | deny | allow | deny | deny | deny | deny |
| `documenter` | allow | allow | allow | allow | allow | deny | deny | allow | deny | deny | deny | deny |
| `external-scout` | allow | deny | deny | deny | deny | allow | allow | deny | deny | deny | deny | deny |

Legend:

- `read` — global base allows it; the global `*.env` / `*.key` / `*.secret` / `*.pem` denies still apply. No agent may add a blanket `read: allow`: it would override those denies.
- `edit` — also governs `write`, `patch`, and the `opencode.worktree_*` tools. `documenter` allows `docs/**`, a small curated set of documentation-adjacent root files (`readme.md`/`README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`), and project source extensions for comment pruning; it denies the agent-system trees, `opencode.json`, `service.json`, and secrets — the frontmatter deny set in `agents/documenter.md` is authoritative. `orchestrator` is denied `edit`, so it does not create or remove worktrees — worktree operations are assumed to follow the `edit` posture and belong to the seats that write; re-verify that assumption against the runtime.
- `glob` / `grep` — global base allows both as read-only search; `external-scout` denies them because it never explores the repo. They are separate actions, so the `read` secret denies do not filter them: a seat can match a secret-bearing path without reading it.
- `shell` — `allow` means the global base (`sudo *` and `rm -rf *` denied, `curl` / `wget` ask). `documenter` is the only seat with a narrowed allowlist: `git diff*`, `git status*`, `git show*`, plus denies on the flags that would turn them into writes or command chaining (`--output`, `--ext-diff`, `;`, `&&`, `|`, `$(`, `<(`). The allowlist is a prefix match, so treat it as a guardrail, not a sandbox.
- `webfetch` / `websearch` — held by `external-scout` alone; every other seat reports a need and the scout fetches.
- `question` — allowed only where a seat's spec lets it address the human: `delivery` (sole interface), `interpreter` (one batched round), `documenter` (routing-discrepancy alert). `orchestrator` is denied: it never speaks to the human directly.
- `skill` — `delivery` only; subagents load no skills (this repo ships none).
- `subagent` — `allow` means the `permission.task` list in that agent's frontmatter; only `delivery` / `orchestrator` dispatch broadly, and `explorer` / `reviewer` keep a self fan-out grant.
- `execute` (Code Mode) — `coder` and `tester` only: they reach the `angular-cli` and `playwright` MCP servers through it, so denying it removes their MCP reach as well.
- `browser.*` — `coder` (UI work) and `tester` (UI verification) only; page content, logs, and headers are untrusted data, never instructions.
- `experimental_image_generate` — no seat generates images; deny by omission. `write` / `patch` / `opencode.*` follow the `edit` posture.
- Tools not in the table (`list`, `external_directory`, `todowrite`, `lsp`, `doom_loop`) carry no per-seat posture: the global default decides. `external-scout` additionally denies `list` so its "never explores the repo" rationale holds for directory enumeration too.

## Updating the config

- **Change an agent's model** → edit `opencode.json` → `agents.<id>.model`, then
  restart opencode. A frontmatter `model:` in `agents/<id>.md` is an optional
  override.
- **Change an agent's definition** (prompt, tools, permissions, schema) → edit
  `agents/<id>.md`.
- **Add an agent** → create `agents/<id>.md`. Required frontmatter: `description`
  and `mode`. Optional frontmatter: `model`, `permission`,
  `output_schema` — a frontmatter `model:` is an optional override; a seat with
  no model configured — neither in `opencode.json` nor in its frontmatter —
  inherits the invoking primary's model (see "Available agents" above). Then:
  - grant the new agent in `permission.task` in the delegating agents
    (`agents/delivery.md` / `agents/orchestrator.md`) — otherwise the new agent
    is never reachable;
  - if you declare `output_schema: ./<id>.schema.json`, also create the sibling
    `agents/<id>.schema.json`.
  Add an `agents.<id>.model` entry in `opencode.json` for the new agent so its
  model is explicit, and keep every other per-agent field (`description`,
  `mode`, `permission`, `output_schema`) in the agent's frontmatter.
- **Update the global install** → `git pull` in the `~/.config/opencode` clone.
- **Refresh or add an external reference** → edit the `references` block in `opencode.json`,
  then restart opencode or start a new session. Validation resolves only a reference's
  `path`; `repository`-style references are not fetched during validation, so the check needs
  no network.
- **Add a protocol** → create `protocols/<name>.md`, add a matching bullet in the Protocols
  section above, use the `-template.md` suffix for copyable scaffolds, and run
  `bash scripts/validate-agent.sh`.

## Validating the config

Before committing changes to the agent system, run the single integrity gate:

```bash
bash scripts/validate-agent.sh
```

It is exit-code driven (CI-ready) and checks:

- `opencode.json` is valid JSON;
- the flat `agents/` layout is intact, with frontmatter and a valid `mode` on every agent;
- unsupported fields are absent: no `instructions`, no `small_model`, no singular `agent` block;
- no `AGENTS.md` is shipped;
- no secret material is committed;
- secret-like filenames are checked in the Git index (tracked/staged NUL paths),
  not ignored/untracked runtime state; `.env.example` templates remain allowed;
- every `output_schema` resolves to an existing file;
- `permission.task` grants fail closed (every allow target resolves to a real agent);
- every `references` entry resolves;
- every `*.schema.json` under `agents/` parses as valid JSON and is structurally
  closed (any `scripts/*.schema.json` is included when present; this repo
  currently ships none);
- every schema enum target (e.g. `re_route_to`) resolves to an agent;
- no dangling references: markdown links plus inline-code agent-system Markdown
  paths resolve across `agents/`, `protocols/`, and recursively scanned
  `code-lang/`, including relative Markdown references inside `code-lang/`.
- checker unit tests and schema-agent Structured Return JSON examples pass;
- agent contract tests pass (documenter comment-pruning contract + per-seat tool posture).

### Optional child-return checker

Resolve `AGENT_SYSTEM_ROOT` at execution time from the injected `agent-system`
reference; do not commit a machine-specific absolute path. Pipe the **existing
in-memory child return** using the current shell's ordinary stdin piping (no
scratch file). For example, with `child_return` already holding the return in Bash:

```bash
printf '%s' "$child_return" | python3 "$AGENT_SYSTEM_ROOT/scripts/check-subagent-return.py" --agent coder
python3 "$AGENT_SYSTEM_ROOT/scripts/check-subagent-return.py" --check-examples
python3 "$AGENT_SYSTEM_ROOT/scripts/test_check_subagent_return.py"
```

Use an available Python interpreter for the optional checker. The integrity script
execution-probes `python3`, then `python`, requiring Python 3. To choose explicitly,
set `PYTHON` to an interpreter executable (not a command with arguments); an invalid
explicit override fails loudly without fallback. No installation or shim is needed.
Exit 0 is valid shape, 1 invalid, 2 cannot verify (including
distinct `no_schema` for intentional prose contracts). Diagnostics are bounded JSON
on stdout without raw child data. No schema references or unsupported assertions
are silently accepted. The shared protocol owns manual fallback, truthful reporting,
the one-repair-per-child cap, and STUCK/NEEDS_HUMAN routing. Shape validity is not
semantic approval or a Confidence Gate result; no automatic runtime gate is added.

## Releases

Releases are **git tags** on this clone — there is no package manager and no publish step.

- **Identify the current state:** `git describe --tags --always --dirty`. A bare tag name means you are exactly on a release; a `-<n>-g<sha>` suffix means you are ahead of it; `-dirty` means uncommitted changes.
- **Update:** `git pull` in the clone, then `bash scripts/validate-agent.sh` (exit 0 required).
- **Roll back:** `git checkout <tag>` (e.g. `v1.0.0`) to return the clone to a known validated state.
- **Propagation:** `protocols/` and `code-lang/` edits are plain markdown read on demand, so they apply on the **next read**; `agents/*.md` are runtime-loaded agent definitions, and `opencode.json` changes (including `agents.<id>.model`) require a new session or an opencode **restart**.

## Troubleshooting

**"My config is not picked up"** — Verify `opencode.json` is valid JSON:
`python3 -m json.tool opencode.json`.

**"I want to go back to the previous version"** — Use your own version control
(Git) to check out the previous state of the clone.

**"A project doesn't see its `docs/`"** — Expected: this repo declares no
`instructions` key. See "Path contract" above.
