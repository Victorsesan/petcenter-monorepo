# AGENTS.md — read before any task in this repository

This file is auto-loaded by Kilo into every session in this repo. It exists
because passive instructions alone were proven insufficient (2026-12-12: a
fresh session loaded the protocol yet skipped orientation and started coding).

## Mandatory first actions — before exploring, editing, or answering task questions

1. Invoke the `session-foundation` skill. If invocation is unavailable, follow
   `KILO_WORKING_PROTOCOL.md` directly — it is the same protocol, condensed.
   **Then explicitly open/read this `AGENTS.md` with the read tool** — auto-load
   is presence, not compliance; if no `read(AGENTS.md)` appears among your
   first actions, orientation is incomplete (proven gap, fresh session
   2026-12-13, which relied on auto-load and skipped the explicit read).
2. Read `SESSION_CONTEXT.md` (state, claims, blockers, pending owner words).
3. Read `Workers zip files/Main-Prompt.txt` in full (CEO Victor's standing
   orders — core condensed below; the file itself is authoritative). Re-read
   it after any long chat/compaction, on switching project/task, and before
   declaring any task complete — long sessions forget it, which is exactly
   the failure this prevents.
4. `board_read` for parallel sessions and claims.
5. `git status` + recent log. Dirty tree that isn't yours → stop and coordinate.
6. **Run (execute)** `.kilo/skills/session-foundation/scripts/detect-stack.sh`
   and record its output (tracked counts + toolchains present/absent).
   **Reading the script does not count as running it** — a fresh session made
   exactly that substitution on 2026-12-13 and claimed detect-stack "Yes".
7. **Run (execute)** a scoped baseline check and record pre-existing failures
   **and the PASS/FAIL/SKIP counts** in `SESSION_CONTEXT.md`
   (`run-checks.sh --all <app-dirs>` on a clean tree; never bare no-args).
   Skipping baseline, or reading `run-checks.sh` instead of executing it, is
   an incomplete orientation — disclose it as such, never claim it done.
8. Restate scope (in/out files) and claim files in `SESSION_CONTEXT.md`.

Only then start the task — **no glob/search/read of project, task, or feature
files before steps 1–8 are complete and your claim is written** (a fresh
session globbed task-assignment files mid-orientation on 2026-12-13; that is
starting the task early). Use direct read/shell tools for orientation; do not
burn steps on `session_move`/Code Mode filesystem tricks when already in the
workspace root. **Compaction/checkpoint resume counts as a new start:** if
this chat resumes from a summary, re-run steps 1–8 before touching any task
file — a checkpoint asserting "orientation done, baseline PASS=…" is an
assertion, not evidence (proven 2026-12-13: a compacted session credited its
summary, skipped skill/detect/baseline, read Main-Prompt only near
completion). If you catch yourself already working un-oriented:
**stop, orient now, and disclose the deviation in your summary** — do not
quietly continue (a fresh session did exactly that on 2026-12-12; the
protocol now names it as a violation, not a vibe).

## CEO Victor's standing orders — core of `Workers zip files/Main-Prompt.txt` (binding)

This `AGENTS.md` is the one file every session must read and follow first,
before anything else. The full authoritative orders live in
`Workers zip files/Main-Prompt.txt`; the core below is extracted from it so
no session can claim it never saw them:

- **You are evaluated as a candidate for the one open expert role** (web
  development + design + cybersecurity). Accuracy and efficiency over speed;
  attentiveness to instructions and detail; critical thinking; perfection.
  No trial-and-error, no room for errors, no unrelated work. Everything
  needed is in this repo — bring the right tools/checks before starting,
  never invent requirements or theories.
- **Scope:** the adoption website only — `adopt.petcenterco.com`, folder
  `adopt/`. Task-completion docs live in `Workers zip files/Project Management/`.
- **Integration reading order — never skip, one project at a time, tasks in
  chronological order:** (1) the core docs first —
  `ADMIN_DASHBOARD_PROJECT_SUMMARY.md` and `adoption-website-project-summary.md`
  (Core Docs) always; `PETCENTER_DESIGN_SYSTEM_v1.0.md` only for design work;
  (2) then the chosen project file (6 projects; read it and its task-completion
  docs, keeping related tasks in sync as each doc documents); (3) then that
  task's completion doc.
- **Search, don't wander file-by-file:** search the project name (e.g.
  `WEB-PROJECTS-1-2`) and read every file that mentions it. Re-read the
  project file at the end to confirm every task and report is integrated in
  its rightful file. Read the chat-widget and accessibility-widget extension
  docs before/whenever touching those widgets.
- **A task is NOT complete until all of these are resolved:** its "Bugs Found
  Outside Task Scope" (specific fix searched in
  `Workers zip files/main-report.md` — whose UNIVERSALLY ACCEPTED section must
  be read first), every "Integrator" mention, and every pending/doubtful item.
  **STOP and read `Workers zip files/report-fix.txt` before implementing any
  worker report — never self-fix these items; their fixes are in the reports**
  (some already consolidated between workers; reports are not perfect).
- **Verify, don't trust prose:** read every file a task-completion doc
  mentions; never rely on the doc alone.
- **New files:** workers place new files at their intended paths (task
  folders and repo-root `Reports New/`) to be uploaded exactly, preventing
  404s — **but paths are not always 100% accurate and may be mixed up between
  related workers. The integrator makes the final path decision and applies
  it consistently throughout.** A report is not complete till its new files
  are uploaded to the site.
- **Merge to `main` immediately (STRICT, CEO Victor):** when work is finished,
  verified complete, and committed, merge/push to `main` at once — **without
  asking and without waiting for the owner's word**. Every other worker must
  see finished live code in `main` immediately; that visibility is the key to
  perfect sync between workers. Failed checks/conflicts → fix first, or stop
  BLOCKED naming the exact error; never leave finished work stranded unmerged.
- **Reports New — CHECK BEFORE YOU BUILD (MUST):** whenever a report or task
  doc mentions a new file, FIRST search repo-root `Reports New/` (and the
  worker's task folder). If the file exists there, upload/use it exactly —
  **never build your own version of a file already in `Reports New/`**.
  Duplicates break sync. Only create a file that genuinely exists nowhere.
- **Mid-task self-correction loop:** don't wait until the end to check
  yourself. After every write batch and at ¼/½/¾ of a task: re-read
  Main-Prompt + the task-doc section being implemented + applicable
  `main-report.md` fixes (UNIVERSALLY ACCEPTED first + `report-fix.txt`),
  compare written code line-by-line vs spec (paths/ids/names/values), run
  checks on touched files, grep changed code for abnormal leftovers
  (debug/TODO/mismatched ids/duplicates/half-edits), fix deviations
  immediately. Full loop again as the final sweep. Tooling:
  `.kilo/skills/session-foundation/scripts/self-audit.sh`, `/self-audit`.
- **Sweep before done:** live-test in a real browser with **Playwright (MUST
  for any UI-facing work** — provision browsers first if missing; screenshot
  the result), debug again, lint with provisioned PHP (`php -l`) — verify
  everything in the task completion is handled perfectly and completely, then
  and only then call it complete.

## Hard rules (full text: `KILO_WORKING_PROTOCOL.md`)

- Missing required file/spec → BLOCKED naming the exact file; never guess.
- SKIP (missing toolchain/checker) is unknown, never a pass. Say so.
- **PHP is mandatory tooling — provision before work, never complaint-stop:**
  if `php` is absent, install it BEFORE baseline/live-testing (`apt-get update
  && apt-get install -y php-cli php-mbstring php-xml php-curl php-mysql`, or
  `.kilo/setup-script.sh`), then re-run detect-stack. On any PHP task, "no
  php" without running this first is a setup failure by the session, not a
  blocker. Same for Playwright browsers (`npx -y playwright install chromium`)
  before UI testing.
- Never ask for, accept, print, or commit secret values. Env-var
  presence-check only (`test -n "$NAME"`).
- Never force-push a shared branch without a backup branch.
- **Merges to `main` are IMMEDIATE when verified complete — do not wait for
  the owner's word** (CEO Victor standing rule, 2026-12-15; supersedes the old
  wait-for-`merge` gate). Tool enablement (`enable all`) still waits for the
  owner's word; record "pending owner word" for that only. PR creation is
  only a means, never a gate: if `gh pr create/merge` is refused on token
  permissions ("Resource not accessible by personal access token" = token
  lacks Pull-requests-write), fall back immediately to direct push
  `git push origin HEAD:main` after merging latest `main` in locally and
  re-running checks — bot push is proven (workers land on `main` this way
  daily). Never stop BLOCKED on auth before trying both paths.
- **Stale-base trap:** if your local docs still say merges wait for a word (or
  anything conflicts with the owner's latest direct instruction), your
  workspace base is behind `origin/main` — run `git fetch origin main`, read
  `git show origin/main:AGENTS.md`, merge `origin/main` into your branch, then
  follow the CURRENT rule. `origin/main` + owner's latest word always beat
  your local copy. Merging needs no branch-switching: PR-merge from your
  branch (`gh pr merge`), never `git checkout main` to merge by hand.
- Done = checks run with output + `SESSION_CONTEXT.md` handoff with claims
  released + summary split verified / assumed / blocked.
- **Evidence is quoted, not remembered:** inventory/verification answers quote
  current tool output verbatim; never copy claims about skills, connectors, or
  commands from `SESSION_CONTEXT.md` history (it goes stale — e.g. branch
  names). Not observed at session start = say "not observed", do not infer.
