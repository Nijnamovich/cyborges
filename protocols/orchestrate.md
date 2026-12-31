# Protocol: Orchestration

Pre-action thinking process for the **`orchestrator`** seat (and any coordinating seat). Apply it before you act on a handoff: **Protocol Discovery → Context Refresh → Proposal → Implementation → Verification → Documentation**.

This protocol is the single source of truth for the seat's thinking and coordination discipline.

> The stages below are **named, not Phase-numbered**. `Phase 2 (Reduce)` is [`prompt-pipeline.md`](./prompt-pipeline.md)'s label and is executed as stage 3 here; this protocol must not mint competing `Phase N` labels. See "Stage naming" below.

## When to apply

- Every non-trivial handoff routed to `orchestrator` — run the six stages before releasing any subagent.
- Any coordinating seat that must reason before delegating, as a mental checklist; the orchestrator remains the primary consumer.
- A mechanical single-file change may skip the stages whose output would be empty. The stages are a thinking discipline, not a paperwork requirement.

## Thinking rules

1. **Analyze before acting.** Read the target project's `docs/project.md` (entry point) and the relevant `docs/context/*.md` files (architecture, project rules) before writing or delegating. If the project has no `docs/` tree, treat those paths as absent and proceed from the repo itself — never create a global `docs/`.
2. **Architecture awareness.** Consult `docs/context/architecture.md` **when the project defines it**, for layering, dependency flow, and module boundaries. When it does not exist, infer the layering from imports and directory shape and record the inference as such — never invent a document.
3. **Consult the rules.** Check `docs/context/project-rules.md` **when present**, so new code follows the project's lints and security conventions.
4. **Permission system.** For auth/permission changes, read the project's permission doc under `docs/context/` (per the Slices table in `docs/project.md`).
5. **Language rule.** New documentation and comments follow the project's `doc_language` when `docs/project.md` declares one; **ENGLISH** always for agent-system files.
6. **`do-not-run-tests-from-root` guard.** Run the canonical test/typecheck/lint commands from the affected package directory, never from the repo root. Canonical commands come from `docs/project.md` (Common Commands).

## Stages

These are the orchestrator's own thinking stages. `prompt-pipeline` Step 0 (Interpret) runs upstream in `delivery`, before this seat is invoked; `prompt-pipeline` Phase 2 (Reduce) is executed as **stage 3** below. Run them in order — stage 3 is only meaningful after stages 1–2, and skipping them is the failure mode this protocol removes.

1. **Protocol Discovery** — list `protocols/` and identify the reusable conventions relevant to the task. For the permission system, go straight to the project's permission doc under `docs/context/` (thinking rule 4).
2. **Context Refresh** — read the identified protocol(s) and the relevant `docs/context/*.md` files (thinking rule 1).
3. **Proposal** — produce the scope defined by `prompt-pipeline` Phase 2 (Reduce). **This *is* Phase 2**, and the orchestrator is its sole executor; the fields and rules live in that protocol — read them there rather than re-deriving them. The human-facing proposal is delivered through `delivery`, never directly.
4. **Implementation** — write code following the project's standards, through the appropriate subagents.
5. **Verification** — run the canonical commands from `docs/project.md` for the affected package directory (the `do-not-run-tests-from-root` guard, thinking rule 6).
6. **Documentation** — update the relevant docs in the project's `doc_language` (thinking rule 5; English for agent-system files). The `documenter` is the cycle's terminus: docs persisted → sync audit → comment pruning. A cycle is not closed while comments the docs have made redundant still sit in the code; the pruning contract — keep-list, knowledge-first rule, comment-only invariant, and the `verified | reverted | not_required | blocked` status — is owned by `agents/documenter.md` → `## Comment pruning`. The handoff carries the list of files changed in this cycle as the pruning scope; without it the documenter must report `blocked`.

## Independent checks

Apply these checks to load-bearing decisions and changed user journeys. Keep mechanical work on the existing path. Use the existing roles and the same handoff; combine checks in one dispatch where possible.

1. **Proposal.** For each affected acceptance criterion, record an ID, expected observable result, affected dependencies, owner, independent check and revision (`r1` initially). Derive these from the handoff before seeing implementation results. Ask `analista` (or `architect` for structural decisions) for one concrete counterexample to the riskiest assumption. Reuse an applicable panel answer. Route unresolved decisions through the Confidence Gate.
2. **Implementation.** Give `coder` the contract and counterexample. After writes settle, give `reviewer` the criterion and diff without the author's verdict. Ask which input would violate the contract and where. In parallel, when independent, have `tester` exercise the selected scenario against the same revision. Serialize checks sharing mutable fixtures or depending on capture output. Associate each dispatch with its check ID and revision at launch, never on return.
3. **Verification.** For a changed journey, exercise the public entry point through the final observable effect, including the counterexample. Use a safe fixture and the project's supported test path. Never trigger a real purchase or deployment. A unit check alone cannot establish an end-to-end result. Record the exact command or manual steps, scope, expected and observed result, and evidence reference in the snapshot. Missing access or an unavailable fixture leaves the check open.

**Reconcile before closing.** A veto or human decision takes precedence over a retry. If the implementation violates an agreed rule, send the reproducer to its owner. If the rule itself is missing or contradicted, revisit Proposal first; preserve human approval requirements. Keep the failing case as a regression test where supported. Pause dependent work and increment the revision of each check affected by a changed assumption, code, test or fixture, including downstream consumers. If impact is unclear, invalidate all checks in that scope. Keep independent results. Ignore late returns for older revisions. Use the single `verification-retry` below for correction and rechecking; changing revision, owner or stage never refreshes the budget. Reconcile again after documentation and pruning.

Example: a coupon is deducted twice. If the plan already specifies one deduction, fix the implementation. If the order of tax and discount was unspecified, resolve that rule first. Recheck totals and checkout receipt together; keep an unrelated sign-in result.

### Checking test evidence

For each required automated scenario, match a validated `TesterOutput` to the dispatched scope and current revision. Require positive `tests_run`, equal `tests_passed` and empty `failures`. A lint-only run or a green unrelated suite cannot satisfy a scenario. Keep manual, review and capture evidence separate.

Optionally pipe this in-memory JSON shape to `scripts/check-subagent-return.py --check-tests` from the agent-system reference. Build `required` from the plan, including missing checks; `observed` holds the latest receipt per check. Never persist child returns.

```json
{"required":{"checkout":"r2"},"observed":{"checkout":{"revision":"r1","result":{"tests_run":1,"tests_passed":1,"failures":[],"confidence":0.9}}}}
```

This returns exit 1 (`stale`, zero-based index 0 in `required`). Exit 0 means the supplied test records agree; exit 1 leaves checks open; exit 2 requires manual assessment. The helper cannot establish scope, revision provenance, review approval or plan completeness. Only a malformed child return qualifies for schema repair. A valid failing test follows outcome feedback.

## Outcome feedback (bounded)

Closes the loop on stage 5 (Verification): when a return does not meet its verification path, the orchestrator may re-iterate **once** — never in an open-ended retry loop.

- **At most one bounded re-iteration.** Re-release the child with the concrete gap and the evidence it must produce, labeled `verification-retry` — the launch-dedup carve-out. If the second return still misses, stop and report the gap as `NEEDS_HUMAN` or `STUCK`; do not launch a third attempt.
- **Receipt ≠ completion.** A child return is a *receipt* that the child answered — not proof that the work was done. `completed` requires verification evidence: a file read showing the change, a command run showing the result, or a criterion demonstrably met. Without that evidence, record the outcome as **completed-unverified** and say so in the snapshot.
- **executionUncertain.** A timeout or a lost acknowledgement does not prove the child stopped executing. Treat the step's apply-state as unknown, inspect the diff and todo before re-dispatching, and never blindly replay writes, commands, or approvals.

## Stage naming

[`prompt-pipeline.md`](./prompt-pipeline.md) owns `Step 0 (Interpret)` and `Phase 2 (Reduce)` for different concepts, so this protocol uses **named stages only** — no `Phase N` labels. When you need the scope-reduction step, cite `prompt-pipeline` Phase 2 explicitly.

## Source of truth

This protocol owns the seat's thinking **procedure** (the rules and stages above). It does not own the seat's operative contract:

- `agents/orchestrator.md` is the runtime-loaded prompt and stays authoritative for **enforcement** — Decision Hierarchy, Confidence Gate, Hard Limits, Rules, Handoff Protocol, and the `do-not-run-tests-from-root` never-rule. The guard is *defined* here (thinking rule 6) and *enforced* in `agents/orchestrator.md` (`## Hard Limits`); the `## Thinking workflow` pointer only links back to this definition.
- [`prompt-pipeline.md`](./prompt-pipeline.md) owns Step 0 (Interpret) and Phase 2 (Reduce); the orchestrator is the sole Phase 2 executor (stage 3).
- The orchestrator's `## Project Context Source` and `## Rules` remain authoritative for *where* project context lives and for the seat's hard read-before-acting rule; thinking rules 1–4 state *which* files to read and *when*.

Where a rule legitimately appears in two files, the split is exactly the procedure/enforcement one above — do not restate the other file's copy.

## Cross-references

- [`prompt-pipeline.md`](./prompt-pipeline.md) — Step 0 (Interpret) and Phase 2 (Reduce).
- [`session-recovery.md`](./session-recovery.md) — resume flow when a session dies mid-stage.
- **`executionUncertain` / no blind replay** — see `## Outcome feedback (bounded)` and [`session-recovery.md`](./session-recovery.md); an interrupted step is never replayed blindly.
- `agents/orchestrator.md` — Project Context Source, Decision Hierarchy, Confidence Gate, Hard Limits, Rules, Handoff Protocol.

## Notes

- There is no `workflows/` layer; do not reintroduce one.
- This protocol is the thinking cadence; `prompt-pipeline` is the prompt-processing pipeline. Composed: Step 0 runs in `delivery`, Phase 2 is stage 3 here, and the remaining stages govern how the orchestrator acts on the resulting scope.
