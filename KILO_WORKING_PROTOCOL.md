# Kilo Working Protocol

How every session in this workspace must work, from first action to handoff.
This document contains only steps the AI performs itself. Owner-side actions are
limited to three things (corrected ownership, DD6): creating account credentials,
giving one-word authorizations (`enable all` / `token set`), and supplying
the owner's own files — see `HUMAN_SETUP.md`. **Merges to `main` need NO word:
they are immediate once work is verified complete (CEO Victor standing rule,
2026-12-15, superseding DD1's wait-for-`merge` gate) so every other session
sees finished live code in `main` for perfect sync.** Registration, installs,
hook activation, and PR merges are Kilo-executed (merges immediate; the rest
once authorized). Secrets are
presence-checked only (`test -n "$NAME"`), never requested in chat, pasted,
printed, or committed (DD7).

The protocol text is loaded into every session via `instructions` in
`.kilo/kilo.json`. The detailed procedure lives in the `session-foundation`
skill (`.kilo/skills/session-foundation/SKILL.md`), offered to the model by its
description. `SESSION_CONTEXT.md` is deliberately not auto-loaded — read it
on demand at Phase 0.

## Before touching code
0. Invoke the `session-foundation` skill. If invocation is unavailable, follow
   this document directly — it is the same protocol, condensed.
1. Read `SESSION_CONTEXT.md` (state, contracts, claims, blockers) and
   explicitly read `AGENTS.md` with the read tool (auto-load ≠ read — proven
   gap 2026-12-13; no `read(AGENTS.md)` in first actions = incomplete).
2. Read `Workers zip files/Main-Prompt.txt` in full — CEO Victor's standing
   orders for all project/integration work (core condensed in `AGENTS.md`,
   which is auto-loaded first). Re-read it after any long chat/compaction,
   on switching project/task, and before declaring a task complete.
   **After a compaction/checkpoint resume, treat it as a new session start:
   re-run steps 0–7 before any task file; a summary claiming prior
   orientation/baseline is an assertion, not evidence (proven 2026-12-13).**
3. `board_read` for parallel-session messages and claims.
4. `git status` + recent log. Dirty tree that isn't yours → stop and coordinate.
   **Stale-base check:** `git fetch origin main` — if `origin/main`'s AGENTS.md
   rules differ from your worktree copy, your base is stale: merge
   `origin/main` into your branch and follow current text (owner's latest
   instruction + `origin/main` always win over local copies). Never act on
   superseded policy text (proven 2026-12-15: a stale-base session quoted the
   retired wait-for-`merge`-word rule). Merge by PR from your branch
   (`gh pr merge`) — never `git checkout main` to merge by hand.
5. **Execute** `.kilo/skills/session-foundation/scripts/detect-stack.sh` and
   record its output (tracked counts + toolchains) — reading the script is NOT
   running it (substitution proven 2026-12-13). **If php shows NOT INSTALLED,
   provision it now** (`apt-get update && apt-get install -y php-cli
   php-mbstring php-xml php-curl php-mysql`, or run `.kilo/setup-script.sh`)
   and re-run detect-stack to confirm — PHP is mandatory tooling in this repo
   (lint + `php -S` debugging); never proceed on PHP work with php absent.
   Then read the project conventions and any spec named for the task. Missing reference →
   report BLOCKED with the exact filename; never guess requirements.
6. **Execute** baseline checks (`run-checks.sh --all <app-dirs>` on a clean tree — no-args mode checks only changed files, which proves nothing at baseline); record pre-existing failures **and the PASS/FAIL/SKIP counts**. Skipped baseline or script-reading in its place = incomplete orientation, disclosed as such. No glob/search/read of task/project files until steps 0–7 (incl. claim) are done.
7. Restate scope (in/out files) and claim files in `SESSION_CONTEXT.md`.

> **Loading ≠ compliance (proven 2026-12-12):** a fresh session had this
> protocol auto-loaded yet skipped steps 0–5 and started coding, orienting
> only when challenged. Auto-load guarantees the text is *present*, not that
> the model *follows* it. Treat Phases 0–2 as a hard gate regardless — and
> if you notice you're already working un-oriented, stop, orient, and
> disclose the deviation in your summary. `AGENTS.md` (always loaded) now
> repeats this gate; the pre-commit hook and CI remain the mechanical
> backstops for outcomes.

## While coding
- Smallest change that satisfies the scoped task. No unrelated edits.
- After each change, run checks for the touched languages
  (`run-checks.sh <files>`: JS syntax, PHP lint, Python compile, shell syntax,
  JSON parse — whatever toolchains exist).
- **Mid-task self-correction loop (CEO Victor strict rule):** after every
  write batch and at ¼/½/¾ of a task, stop and re-read `Main-Prompt.txt` + the
  task-doc section being implemented + applicable `main-report.md` fixes
  (UNIVERSALLY ACCEPTED first; `report-fix.txt` before any report); compare
  written code line-by-line vs spec (paths/ids/names/values); run
  `.kilo/skills/session-foundation/scripts/self-audit.sh` (or `/self-audit`);
  fix deviations immediately. Repeat as the final sweep before done.
- **Merge to `main` immediately when verified complete** — do not wait for
  the owner's word (standing rule, 2026-12-15); other sessions must see
  finished live code in `main` for perfect sync. Means are interchangeable:
  PR-merge preferred, but direct push (`git push origin HEAD:main` after
  merging latest `main` in locally + re-running checks) is a fully sanctioned
  fallback when gh PR ops are token-refused — see the What-Ifs ladder.
- **UI work MUST be live-tested with Playwright** (browser MCP, configured in
  `.kilo/kilo.json`): serve the page (`php -S` for PHP, any static server
  otherwise), load it, assert the expected state, screenshot, iterate. If
  browser binaries are missing (`~/.cache/ms-playwright` empty / "Chrome not
  found"), provision FIRST (`npx -y playwright install chromium` or
  `.kilo/setup-script.sh`) and retry — "not browser-verified" is allowed ONLY
  after a provisioning attempt failed, quoting the exact error. Save the
  screenshot to `/artifacts/`; for self-contained single-file pages also copy
  the page to `docs/previews/` (+ merge to `main`) so the owner gets a
  no-localhost GitHub Pages link for immediate visual feedback.
- Treat SKIP (tool missing) as unknown, never as pass. Say so in your summary.

## Multi-session rules (shared filesystem)
- Truth lives in files, not chat: `SESSION_CONTEXT.md` + `/artifacts/` + git.
- Claim files before editing; overlapping claim → `board_post` and pause.
- One task per branch/session. Never force-push a shared branch without a
  backup branch. Commit the `.kilo/` environment so new sessions inherit it.
- Integration claims in board posts must cite evidence (check summaries,
  artifact paths), not assertions.

## When things go wrong (What-Ifs)
| What-if | Do this |
|---|---|
| Workspace reset wipes uncommitted/untracked files (happened repeatedly) | Commit + push early and often; `/artifacts/kilo-session-foundation/` holds owner copies; if a plan/doc vanishes, recreate it from git history/artifacts and say so — never pretend the loss didn't happen |
| New session starts from `main` before merge / `.kilo/` absent | Environment is inactive there — state that plainly; work on the branch that carries it until merged |
| Skill invocation unavailable or skill not listed | Follow this protocol doc directly (it is the same protocol, condensed); report skill absence as assumed-not-verified |
| Chat resumes from compaction/checkpoint summary mid-task | New-start rules apply in full: re-run steps 0–7 (skill, explicit AGENTS + Main-Prompt re-read, board, git, EXECUTE detect-stack + baseline, claim) before any task file. Never credit orientation/baseline merely asserted by the summary (proven 2026-12-13) |
| Session read `detect-stack.sh`/`run-checks.sh` instead of RUNNING them, skipped baseline, or globbed task files mid-orientation | Orientation incomplete (all proven 2026-12-13): execute both scripts now with explicit scope, record counts + claim in `SESSION_CONTEXT.md`, disclose the deviation. Reading ≠ running; no task files before claim |
| Inventory answer copied from `SESSION_CONTEXT.md` history instead of the live session | Invalid evidence: re-answer from the live tool catalog / `/mcps` only, quote output verbatim; anything not observed at start = "not observed" |
| `SESSION_CONTEXT.md` missing | Create it from `.kilo/skills/session-foundation/templates/SESSION_CONTEXT.template.md`, note branch/stack as far as known |
| Dirty tree isn't yours / overlapping claim | Stop, identify owner via board/context, coordinate before editing |
| Required reference/spec file missing | BLOCKED naming exact filename; never guess contents |
| Toolchain missing (php/python/node) → SKIP | **`php` is MANDATORY tooling here: provision before baseline** (`apt-get update && apt-get install -y php-cli php-mbstring php-xml php-curl php-mysql` or `.kilo/setup-script.sh`), re-run detect-stack, then proceed — a session must NEVER stop or report "no php tool" on PHP work without running this first (workers' recurring complaint; owner directive 2026-12-15). Other missing toolchains: SKIP = unknown, never pass; say so. Node missing also blocks `npx` MCP servers — report with the one install command |
| Baseline checks show pre-existing failures | Record them as baseline; don't silently fix or claim them |
| Token env var absent/invalid/expired, or `gh` auth fails | Presence-check only (DD7). Report blocked-on-auth with exact step; fall back to owner-opened PR with supplied title/body. Trust the execution result over `gh auth status` text alone (status once said invalid while `gh pr create` succeeded) |
| Owner clicks Deny on a shell prompt | That step is blocked — report what was needed; no silent retries, no workaround that bypasses the denial |
| Merge to `main` blocked (conflict / failed checks) | Standing rule (2026-12-15): merge IMMEDIATELY when verified complete — never wait for the owner's `merge` word. If checks fail or the merge conflicts, fix first; if truly blocked, STOP and report BLOCKED naming the exact error. (`enable all` / `token set` still wait for the owner's word — record "pending owner word" for those only.) |
| `gh pr create` fails: 'Resource not accessible by personal access token' | Token-scope issue (PAT without Pull-requests-write; proven 2026-12-15: a session declared BLOCKED while its branch push — Contents-write — worked fine). NOT a real blocker. Fallback ladder: (1) sanctioned direct push: fetch + merge `origin/main` locally, resolve conflicts, re-run checks on the merged tree, `git push origin HEAD:main` (bot git creds need only Contents-write; direct landings on main are proven daily); (2) cloud bot PR retry: `env -u GH_TOKEN -u GITHUB_TOKEN gh pr create …` (in cloud workspaces `gh auth status` may say the token is invalid while ops succeed via platform bot auth — trust execution over status text). Declare blocked-on-auth ONLY after both attempts fail, quoting both exact errors |
| Pre-commit hook inactive in a fresh workspace (resets wipe `.git/hooks/`) | Re-activate: copy `.kilo/hooks/pre-commit` → `.git/hooks/pre-commit` + chmod + `test -x`. Protocol still applies without it |
| MCP registration breaks `kilo.json` / a server fails to start | Validate JSON via `run-checks.sh`; revert to `mcp.example.json` state (all disabled); protocol works without connectors — graceful degradation by design |
| UI change but no browser tool available | Disclose "not browser-verified" in summary; never imply coverage |
| Bad merge/push lands | Rollback path: `git revert <merge-commit>` (PR merges are reversible). Force-push only with a backup branch per multi-session rules |
| Board has no peers (solo session) | Board post reaches nobody — the committed `SESSION_CONTEXT.md` update is the durable broadcast; still update it |
| Owner uploads an image/screenshot the model cannot read ("model does not support image input") | The upload button accepting a file ≠ this model can see it. Never claim to see it, never ask for endless re-uploads. Fallback ladder: (1) OCR it locally if tesseract is available or installable (`apt-get install -y tesseract-ocr`, then `tesseract <file> stdout --psm 6`) and quote the extracted text back as evidence; (2) if OCR unavailable/fails, ask the owner to type the visible headings/labels. Note: apt installs do not survive workspace resets — repeat per workspace |

## Definition of done
All of: scoped files changed only · checks run with output (failures fixed or
explicitly deferred with reason) · edge cases enumerated and addressed or
disclosed · `SESSION_CONTEXT.md` updated with claims released · board RESULT
posted where peers are affected · final summary split into
verified / assumed / blocked.

## Appendix — Recommended free connectors (rationale only)
Registration is **Kilo-executed** on the owner's one-word `enable all` (DD6);
creating the GitHub token itself is the owner's security-boundary step (DD7 —
presence-checked only). The protocol above works fully without any of them
installed. If registration breaks anything, revert to `.kilo/mcp.example.json`
(all disabled) — see What-Ifs table.

| Connector (free, open-source) | What it gives a session | Failure it prevents |
|---|---|---|
| memory (`@modelcontextprotocol/server-memory`) | Persistent knowledge graph across sessions | Re-learning facts every session; contradictory decisions |
| sequential-thinking (`@modelcontextprotocol/server-sequential-thinking`) | Structured step-by-step reasoning scaffold | Shallow, skipped-step reasoning on complex tasks |
| git (`@modelcontextprotocol/server-git`) | Structured git operations | Ad-hoc/sloppy git commands; accidental history damage |
| github (`@modelcontextprotocol/server-github`, free PAT) | PRs/issues from session | Manual copy-paste PR creation; unlinked work |
| fetch (`mcp-server-fetch`) | Official docs/pages at work time | Guessed APIs and hallucinated library behavior |
| Playwright MCP (`@playwright/mcp`) | Real browser: load, click, screenshot, assert | "Looks right" UI claims never observed in a browser |
| filesystem (`@modelcontextprotocol/server-filesystem`) | Scoped file ops beyond built-ins | Unbounded file access; accidental out-of-scope edits |
