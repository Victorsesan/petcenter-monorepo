# Session Context — {{PROJECT_NAME}}

> Shared-filesystem coordination file. Every session in this workspace reads this
> at start (Phase 0) and updates it at handoff (Phase 6). Parallel sessions share
> the filesystem but NOT context — this file is the bridge. Keep it factual,
> timestamped, and current; other sessions act on what you write here.

## Current State
- **Branch:** {{BRANCH}}
- **Last sync:** {{ISO_TIMESTAMP}}
- **Stack:** {{DETECTED_STACK}} (from `detect-stack.sh`)
- **Active tasks:** {{TASK_LIST}}
- **Blocked:** {{BLOCKERS_OR_NONE}}

## Project Contracts / Invariants
<!-- The "don't break this" list for THIS project: API shapes, storage keys,
     event names, design tokens, naming/style rules other work depends on.
     Any session changing a contract must update this section and board_post it. -->
- {{CONTRACT_1}}
- {{CONTRACT_2}}

## Session Claims (file ownership)
<!-- Claim files before editing (Phase 3). Release at handoff (Phase 6). -->
- {{SESSION_OR_TASK_ID}}: {{FILES_CLAIMED_OR_NONE}}

## Validation Status
- **Last run:** {{TIMESTAMP_OR_NOT_RUN}}
- **Command:** `run-checks.sh ...`
- **Result:** {{PASS_FAIL_SKIP_SUMMARY}}
- **Pre-existing failures (baseline):** {{BASELINE_OR_NONE}}

## Reference Files (source of truth)
- {{SPEC_OR_REFERENCE_FILES_OR_NONE_YET}}

## Next Steps
- {{NEXT_STEPS}}

## Forbidden State
- Editing files claimed by another session without coordinating first.
- Force-pushing a shared branch (e.g. `main`) without a backup branch.
- Declaring work "done" without check output (verified vs assumed vs blocked).
- Pasting, printing, logging, or committing secret values (tokens/passwords) — presence-check env vars only (`test -n "$NAME"`), values never enter chat or git.
- Treating SKIP (missing toolchain/checker) as PASS.

---
*Update timestamp + sections at every handoff. Stale info here misleads parallel sessions.*
