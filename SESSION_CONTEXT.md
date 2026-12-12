# Session Context — Pet Center Adoption Platform (monorepo root)

> Shared-filesystem coordination file. Every session reads this at start
> (Phase 0) and updates it at handoff (Phase 6). Parallel sessions share the
> filesystem but NOT context. Keep it factual and timestamped.

## Current State
- **Branch:** `kilo/lucid-meteor-pcv` (working branch for this setup task)
- **Last sync:** 2026-12-12T02:11:27Z (session-foundation-setup handoff)
- **Stack:** PHP (132 tracked files) + JS (36 tracked), no root build system; node v24.22.1 present, php/python3 NOT installed in this env (`detect-stack.sh`, 2026-12-12)
- **Active tasks:** Install general Kilo session-foundation environment (skill, protocol, checks, free connector examples)
- **Blocked:** None known. Note: `main` was reset to `fa70c66` earlier (2026-12-11); remote backup branch `backup/dec-2026-changes-20261210` + tag `backup-main-pre-revert-20261210` hold the reverted December commits. (Executor: verify with `git log --oneline origin/main -3` before relying on this.)
- **Recent changes:** 2026-12-12 — session-foundation environment installed (11 files, see Validation Status). Workspace resets wiped uncommitted `.kilo/` twice during setup — commit+push promptly is now proven necessary, not optional.

## Project Contracts / Invariants
<!-- Fill per-project as work proceeds: API shapes, storage keys, event names,
     design tokens other work depends on. Update + board_post on any change. -->
- TODO: record project-specific contracts here (this file ships generic on purpose)

## Session Claims (file ownership)
- distribution-activation (2026-12-12): `.kilo/plans/1796778899083-distribution-and-activation-plan.md`, `HUMAN_SETUP.md`, `/artifacts/kilo-session-foundation/**`, PR creation for `kilo/lucid-meteor-pcv` → `main` (release at handoff)
- **Pending owner words (step 5c/8 gates):** `enable all` (MCP+Playwright — NOT yet given), `token set` (GITHUB_TOKEN presence-check FAILED 2026-12-12 — env absent; `gh` GH_TOKEN invalid), `merge` (PR merge — NOT yet given)

## Validation Status
- **Last run:** 2026-12-12T02:11:27Z
- **Command:** `bash .kilo/skills/session-foundation/scripts/run-checks.sh <new files>` (+ honesty test, spot-check)
- **Result:** new files PASS=4 FAIL=0 SKIP=1 (pre-commit hook: no checker for extensionless file); honesty test FAIL-as-expected exit=1 (temp file named, deleted); spot-check `adopt/admin/chat-widget.js` PASS=1; loading evidence: Kilo discovered `session-foundation` skill and auto-loaded `KILO_WORKING_PROTOCOL.md` via `instructions` (observed in-session); `kilo2 debug config` CLI unavailable in this env
- **Pre-existing failures (baseline):** none found in spot-check; full `--all adopt` baseline NOT run (php toolchain absent here — PHP lint would SKIP)

## Reference Files (source of truth)
- `.kilo/plans/1796772762567-general-kilo-free-environment-plan.md` — environment plan + implementation pack (§11). NOTE: wiped by a workspace reset before execution; deliverables were executed from the session's working copy and shipped in commit `59a1588`.
- `KILO_WORKING_PROTOCOL.md` — session protocol (human-readable twin of the master skill)

## Next Steps
- Implementing session: create Files 1–11 from plan §11, run validation (§12), commit to `kilo/lucid-meteor-pcv`, push (non-force), update this file with real outputs, release claims.
- Human (outside sessions): register free MCP connectors when ready — see chat handoff list. Protocol works without them.

## Forbidden State
- Editing files claimed by another session without coordinating first.
- Force-pushing a shared branch (e.g. `main`) without a backup branch.
- Declaring work "done" without check output (verified vs assumed vs blocked).

---
*Update timestamp + sections at every handoff.*
