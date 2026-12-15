---
name: session-foundation
description: Master session protocol for every coding task. ALWAYS invoke at the start of any task before editing code — orient via SESSION_CONTEXT.md and the board, detect the stack, run baseline checks, claim files, execute with a verification loop, sweep edge cases, and hand off by updating shared context. Use for all implementation, debugging, refactoring, and integration work in any project.
---

# Session Foundation — Master Protocol

This skill is the foundation every session runs before and during coding work.
It exists because most coding failures are process failures: coding before reading
context, guessing requirements, declaring "done" without running checks, and
colliding with parallel sessions. Follow the phases **in order**. Do not skip
Phase 0–2 to "save time" — that is exactly the failure this skill prevents.

Bundled resources (relative to this skill folder):
- `scripts/detect-stack.sh` — print detected stack + available check commands (zero deps)
- `scripts/run-checks.sh` — run syntax/lint/test checks that exist; honest PASS/FAIL/SKIP
- `templates/SESSION_CONTEXT.template.md` — copy to workspace root if `SESSION_CONTEXT.md` is missing

---

## Phase 0 — Orient (no code changes yet)

1. Read `SESSION_CONTEXT.md` at the workspace root. If missing, create it from
   `templates/SESSION_CONTEXT.template.md` and note branch/stack as far as known.
   Also explicitly `read(AGENTS.md)` — auto-load presence does not count as
   compliance (proven gap 2026-12-13: a fresh session relied on auto-load,
   never opened the file, and only disclosed it under audit).
2. Read `Workers zip files/Main-Prompt.txt` in full — CEO Victor's standing
   orders (binding for all project/integration work; core condensed in the
   always-loaded `AGENTS.md`). Re-read after any long chat/compaction, on
   project/task switch, and before declaring a task complete. For integration
   work Phase 1 then applies its reading order (core docs → project →
   task-completion doc → `main-report.md` fixes + `report-fix.txt` → new files
   incl. repo-root `Reports New/` → sweep).
3. `board_read` — look for parallel sessions and file-ownership claims.
4. `git status` + recent `git log` (+ `git fetch origin main`). If the tree is
   dirty with changes that are not yours, **stop**: identify the owner via
   board/context file and coordinate before touching anything. Never overwrite
   another session's work. **Stale-base check:** if `origin/main:AGENTS.md`
   differs from your worktree copy, your base lags — merge `origin/main` into
   your branch first and follow current text; policy text in a stale local
   copy is superseded (proven 2026-12-15).

> **Loading ≠ compliance (proven 2026-12-12):** a fresh session had the
> protocol auto-loaded and the skill offered, yet skipped Phases 0–2 and
> started work, orienting only when challenged. Presence of instructions
> never guarantees execution. If you detect you've started un-oriented:
> stop, run Phases 0–2 now, and disclose the deviation — never silently
> continue. `AGENTS.md` at repo root repeats this gate (always loaded).

> **Compaction resume = new start (proven 2026-12-13):** a checkpoint summary
> asserting "orientation done, baseline PASS=…" is hearsay, not evidence. On
> resume, re-run Phases 0–2 yourself — explicit `read(AGENTS.md)`, Main-Prompt
> re-read, `board_read`, git status, **execute** detect-stack + baseline,
> verify the claim against the live tree — before touching any task file.
> (A compacted session credited its summary, skipped all of these, read
> Main-Prompt only near completion — then honestly disclosed it under audit.)

## Phase 1 — Discover

1. **Execute** `scripts/detect-stack.sh` (reading the script is NOT running it —
   proven substitution, 2026-12-13). Record the stack and which check commands
   exist, quoting its output counts/toolchains in `SESSION_CONTEXT.md`.
   **If php = NOT INSTALLED, provision PHP immediately** (`apt-get update &&
   apt-get install -y php-cli php-mbstring php-xml php-curl php-mysql`, or
   `../setup-script.sh`) and re-run detect-stack to confirm — PHP lint +
   `php -S` debugging are mandatory capabilities; php SKIP on PHP work is a
   setup failure, never an acceptable stop (owner directive 2026-12-15).
   Until Phases 0–3 finish, do not glob/grep/read project, task, or feature
   files — that is starting the task early, however innocent it looks.
2. Read project conventions before coding: `README`, `CONTRIBUTING`, `AGENTS.md`,
   `.kilo/rules/` if present, and any spec/task document named in
   `SESSION_CONTEXT.md` or the task itself.
3. If a required reference/spec file is missing, report **BLOCKED** naming the
   exact file needed. Never invent requirements to fill the gap.

## Phase 2 — Baseline

1. **Execute** `scripts/run-checks.sh` or the project commands found in Phase 1
   (reading the script is not a baseline — proven substitution, 2026-12-13).
   Note: no-args mode checks only files changed vs HEAD — on a clean tree that
   examines 0 files and proves nothing. For a real baseline pass explicit scope,
   e.g. `scripts/run-checks.sh --all <app-dirs>`, or the files your task will touch.
   Record pre-existing failures **and the PASS/FAIL/SKIP counts** in
   `SESSION_CONTEXT.md`. A baseline you cannot quote counts for was not run.
2. Baseline failures are not yours to silently fix or claim credit for. If the
   task depends on them, say so explicitly.

## Phase 3 — Scope & Claim

1. Restate the task in your own words. List files **in scope** and **out of scope**.
2. Claim your in-scope files in `SESSION_CONTEXT.md` (task/session id + files).
   If another session already claims an overlapping file, `board_post` to
   coordinate **before** editing. Shared filesystem ≠ shared ownership.

## Phase 4 — Execute with Verification Loop

1. Make the smallest change that satisfies the scoped task.
2. Immediately run checks for touched languages:
   `scripts/run-checks.sh <touched files>` (JS `node --check`, PHP `php -l`,
   Python `py_compile`, `bash -n`, JSON parse — whatever exists).
3. **UI-facing change → Playwright live-test is MANDATORY** (browser MCP from
   `.kilo/kilo.json`): serve locally (`php -S` for PHP pages), load the page,
   assert the expected state, screenshot; iterate on failures. Browser
   binaries missing ("Chrome not found") → provision first
   (`npx -y playwright install chromium`), retry; claim "not
   browser-verified" only after a failed provisioning attempt, quoting the
   exact error. Give the owner a visual without localhost: screenshot in
   `/artifacts/`, plus — for self-contained single-file pages — a copy under
   `docs/previews/` merged to `main` (GitHub Pages URL, see protocol).
4. Fix → re-run checks → repeat. **"Done" requires check output, not confidence.**
   A check that was skipped (tool missing) must be reported as skipped, never
   reported as passed.
5. **Mid-task self-correction loop (CEO Victor strict rule, Main-Prompt):**
   don't wait until the end to check yourself. After every write batch and at
   ¼/½/¾ of a task: re-read `Main-Prompt.txt` + the task-doc section being
   implemented + applicable `main-report.md` fixes (UNIVERSALLY ACCEPTED first,
   `report-fix.txt` before any report); compare written code line-by-line vs
   spec (paths/ids/names/values); run `scripts/self-audit.sh` (checks changed
   files + scans for abnormal leftovers: debug/TODO/mismatched/duplicated/
   half-finished code — findings are prompts to review and fix, quoted in your
   summary); fix every deviation immediately before continuing. Full loop
   again before handoff. Also exposed as the `/self-audit` command.

## Phase 5 — Edge-Case Sweep

For *this* change, explicitly enumerate failure modes and test or reason each:
empty/loading/error states, mobile viewport, scripts disabled, conflicting
parallel change, and the rollback path. Disclose anything you could not test
(e.g. "not browser-verified — no browser tool available") rather than implying
coverage you don't have.

Environment failure modes (always sweep these — all have happened for real):
- **Workspace reset wipes uncommitted/untracked files.** Commit + push early;
  keep owner copies in `/artifacts/`. If a file vanishes, recreate from git
  history/artifacts and disclose the loss — never silently proceed.
- **Secrets.** Never ask for, accept, print, log, or commit secret values.
  Presence-check only (`test -n "$NAME"` → yes/no). Token absent/invalid →
  report blocked-on-auth for that exact step; fall back to owner-performed
  action with supplied instructions. Trust execution results over status-text
  alone (e.g. `gh auth status` once said invalid while `gh pr create` worked).
- **Owner authorization gates (corrected 2026-12-15).** MCP enablement and
  installs run via shell still wait for the owner's explicit word
  (`enable all` / `token set`); no word = record "pending owner word" and
  proceed without it. **PR merges to `main` do NOT wait for any word** — CEO
  Victor's standing rule: merge immediately once work is verified complete so
  other sessions see finished live code in `main` (perfect sync). Failed
  checks/conflicts → fix first or report BLOCKED with the exact error. A Deny click blocks that step — report it, never retry
  silently or work around the denial.
- **Missing toolchain / inactive hook.** SKIP ≠ PASS. Hook activation is
  per-workspace (resets wipe `.git/hooks/`) — re-activate + `test -x` when you
  rely on it; the protocol applies regardless. For `php` specifically:
  provision first (Phase 1) — a session that stops at "no php tool" without
  installing has failed setup, not hit a blocker.
- **Broken registration.** If MCP config breaks `kilo.json`, validate JSON,
  revert to the all-disabled example state; graceful degradation is by design.
- **Solo board.** With no peer sessions, the committed context-file update is
  the broadcast — a board post alone reaches nobody.
- **Script-reading substitution + stale-copy evidence (proven 2026-12-13):** a
  fresh session read `detect-stack.sh` instead of executing it (yet claimed
  "Yes"), skipped baseline entirely, globbed task files mid-orientation,
  burned steps on failed `session_move` calls, and answered connector/command
  inventory by copying `SESSION_CONTEXT.md` history instead of observing the
  live session. Counters now in AGENTS.md/protocol: execute + quote output,
  explicit `read(AGENTS.md)`, no task files before claim, inventory only from
  the live catalog/`/mcps` — "not observed" beats a confident copy.
- **Unreadable uploads.** If the model cannot read an uploaded image, say so
  plainly and fall back to OCR (`tesseract <file> stdout --psm 6`; install via
  `apt-get install -y tesseract-ocr` where permitted — installs don't survive
  resets), quoting extracted text as evidence. Never claim to see an image you
  could not actually read; never demand endless re-uploads.

## Phase 6 — Handoff (mandatory before your final response)

1. Update `SESSION_CONTEXT.md`: current state, what you changed, contracts
   touched, validation results, blockers, next steps, timestamp. Release your
   file claims.
2. **Merge to `main` immediately** (CEO Victor standing rule, 2026-12-15):
   once checks pass and the handoff is recorded, merge the verified work to
   `main` without asking for the owner's word, then verify on `origin/main`
   and quote the merge commit. Never leave finished work stranded on a
   branch. (Failed checks/conflict → fix, or BLOCKED with the exact error.)
   Means: PR-merge preferred; if gh PR ops are token-refused ("Resource not
   accessible by personal access token"), do NOT stop — direct-push fallback
   (`git push origin HEAD:main` after local merge of latest main + re-checks);
   see protocol What-Ifs ladder.
3. `board_post` a RESULT/INFO to affected sessions (parent, siblings) including
   evidence: check output summary and `/artifacts/` paths for large evidence.
4. Final summary separates three buckets: **verified** (command + result),
   **assumed**, **blocked**. Never blur them.
