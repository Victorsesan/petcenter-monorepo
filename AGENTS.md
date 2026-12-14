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
- **Sweep before done:** live-test, debug again, lint — verify everything in
  the task completion is handled perfectly and completely, then and only
  then call it complete.

## Hard rules (full text: `KILO_WORKING_PROTOCOL.md`)

- Missing required file/spec → BLOCKED naming the exact file; never guess.
- SKIP (missing toolchain/checker) is unknown, never a pass. Say so.
- Never ask for, accept, print, or commit secret values. Env-var
  presence-check only (`test -n "$NAME"`).
- Never force-push a shared branch without a backup branch.
- Merges to `main` and tool enablement wait for the owner's explicit word
  (`merge` / `enable all`); record "pending owner word" instead of re-asking.
- Done = checks run with output + `SESSION_CONTEXT.md` handoff with claims
  released + summary split verified / assumed / blocked.
- **Evidence is quoted, not remembered:** inventory/verification answers quote
  current tool output verbatim; never copy claims about skills, connectors, or
  commands from `SESSION_CONTEXT.md` history (it goes stale — e.g. branch
  names). Not observed at session start = say "not observed", do not infer.
