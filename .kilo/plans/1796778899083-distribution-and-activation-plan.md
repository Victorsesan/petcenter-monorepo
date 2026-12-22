# Distribution, Visibility & Activation Plan — session-foundation Environment

**Problem this plan fixes:** The session-foundation environment was shipped to branch
`kilo/lucid-meteor-pcv` (commits `59a1588`, `62c40c0`) but is **not on `main`**, the full
plan file was lost in workspace resets and never committed, no durable copy was exported
for the owner to read, and no broadcast told other sessions/users where it lives. Result:
the owner cannot find/read it, and new sessions only inherit it if they happen to run on
that branch. This plan makes it visible, durable, announced, and activated — free/OSS only,
no paid services, no Kilo upgrade.

**Verified current remote state (2026-12-12):**
- `origin/kilo/lucid-meteor-pcv` tip `62c40c0`; contains `.kilo/kilo.json`, `.kilo/skills/session-foundation/{SKILL.md,scripts/,templates/}`, `KILO_WORKING_PROTOCOL.md`, `SESSION_CONTEXT.md` (confirmed via `git ls-tree`).
- `origin/main` tip `fa70c66` — environment NOT on main yet.

---

## Decisions

| # | Decision | Why |
|---|----------|-----|
| DD1 | **Activation = merge `kilo/lucid-meteor-pcv` → `main`, executed by Kilo.** Owner authorizes with the single word `merge`; Code agent opens the PR and merges it via `gh` (presence-checked token auth, DD7). No merge ever happens without that word | Until merged, rules only apply to sessions on that branch. PR keeps it reviewable + reversible (`git revert` of merge commit) while removing the merge-click burden from a non-technical owner. Owner previously burned by a bad direct push to `main` — hence PR mechanics, not direct push |
| DD2 | **Commit this plan file** (override the older "don't commit plans" default) | Owner explicitly needs a readable copy in-repo. Process transparency beats tidiness. If `.kilo/plans/` is gitignored, `git add -f` this one file and note it. |
| DD3 | **Export owner copies to `/artifacts/kilo-session-foundation/`** | Survives workspace resets; downloadable after session ends. Dot-directories (`.kilo/`) are invisible to casual browsing/globs — root-level readable copies fix discoverability. |
| DD4 | **Durable broadcast = `SESSION_CONTEXT.md` update + post-merge board `ALL` post** | Board alone missed everyone last time (solo session, no peers existed). Committed context file is the persistent broadcast every future session reads at Phase 0; board post covers currently-live sessions. |
| DD5 | **Fresh-session proof on `main` after merge** (skill discovered + protocol loaded + checks run) | "Merged" ≠ "active". Evidence beats assertion — the exact failure mode this environment was built to kill. |
| DD6 | **Corrected task ownership:** only three things are human-only — (1) creating account credentials, (2) authorization decisions, (3) supplying the owner's own files. Everything else is AI-executed with a word/click/presence-check from the owner | Earlier "human setup" list over-assigned work to a non-programmer owner. MCP registration, Playwright install, hook activation, PR merge — all executable by Kilo once informed. |
| DD7 | **Never ask for secrets in chat.** Kilo checks env-var *presence* only (`test -n "$NAME"` → yes/no); values are never pasted, printed, logged, or committed | Owner is non-technical; pasting tokens into chat is the likeliest credential leak. Presence-check gives Kilo what it needs (proceed/blocked) with zero exposure. |

## What-If Analysis (the misses this plan closes)

| What-if | Current reality | Mitigation in this plan |
|---|---|---|
| Owner looks on `main` | Files absent (branch only) | DD1 merge; until then owner link = branch URL + commits (given in chat) |
| Workspace reset wipes local files | Happened repeatedly; plan files lost, deliverables survived only because pushed | Commit early (DD2); `/artifacts` export (DD3); remote branch is truth |
| Reset hits **before** the first commit of a fresh session (no artifacts copy yet either) | Happened at execution start: recreated plan vanished unfixed; executor rebuilt it from chat/history with all edits merged | If the plan file is absent at Phase 0, recreate it from the session record BEFORE anything else and disclose the loss; never proceed from memory silently |
| `gh auth status` says token invalid, yet `gh pr create` works (or vice-versa) | Happened 2026-12-12: status reported invalid GH_TOKEN; PR #2 creation succeeded anyway | Trust the execution result (exit code + returned URL) over status text; record both; only report blocked-on-auth after an actual operation fails |
| Dot-directory invisibility (`.kilo/` hidden from globs/browsing) | Owner couldn't find skill/config | DD3 `/artifacts` copies + root-level docs already at repo root |
| Solo-session board post reaches nobody | No peers existed at ship time | DD4: committed `SESSION_CONTEXT.md` + post-merge `ALL` post template (§13 of prior plan) |
| Skill description broken/typo | Skill not offered to model | `instructions` layer still auto-loads protocol (enforcement holds); DD5 proof catches it |
| Merge conflicts vs `main` (`fa70c66` docs commits) | Low risk: 11 files are additive-new paths; `main` never had them | Executor trial-checks (`git merge-tree` or scratch merge) before pushing PR; report, never force |
| Hook/MCPs/Playwright never activated | Pre-commit + connectors inert; protocol still works (graceful degradation by design) | Kilo activates them itself (step 5a/5c) the moment owner says `enable all`; until then `SESSION_CONTEXT.md` records "pending owner word" so no fresh session re-asks redundantly |

## Information Exchange Protocol (who does what — corrected classification)

The owner is **non-technical**. Every item below is written so the owner's total effort is
a click, a one-word reply, setting one env var, or dropping one file. All commands,
typing, and verification are Kilo's job. A plain-language rendering ships as
`HUMAN_SETUP.md` (repo root + `/artifacts` copy) written by the Code agent under step 5b.

| Former "human step" | True owner | Info Kilo needs from you | Kilo does with it / after |
|---|---|---|---|
| Install Node.js (if missing) | Shared | Approve the shell prompt if Kilo offers to run the installer; otherwise run the one copy-paste command Kilo gives for your OS | Detects absence itself (`detect-stack.sh`); prints exact command; re-verifies with `node -v` after |
| Register MCP connectors | **Kilo** | One word: `enable all` (or name the exceptions) | Writes real `.kilo/kilo.json` `mcp.servers` block from `mcp.example.json`; enables token-free servers (memory, sequential-thinking, filesystem, git, fetch, playwright); leaves `github` disabled until next row satisfied |
| GitHub token | **You only** — Kilo cannot mint credentials for your account (security boundary) | Create free fine-grained token on github.com (Kilo gives numbered click-steps); set env var `GITHUB_TOKEN` yourself; reply `token set`. **Never paste the value in chat** | Presence-check only (`test -n "$GITHUB_TOKEN"` → yes/no; value never seen/printed/committed); then enables `github` connector + verifies `gh auth status` read-only |
| Playwright Chromium install | **Kilo** | Click **Allow** when the shell permission prompt appears | Runs `npx playwright install chromium`; verifies install exit 0 + MCP smoke connection |
| Pre-commit hook activation | **Kilo** | Nothing (or one Allow click) | `cp .kilo/hooks/pre-commit .git/hooks/pre-commit && chmod +x ... && test -x ...` in the checkout |
| Reference files (e.g. target HTML) | **You supply file; Kilo does everything else** | Drop/upload the file; tell Kilo its filename | Verifies presence at expected path, indexes it in `SESSION_CONTEXT.md` Reference Files, reports BLOCKED with exact missing filename if absent (never guesses content) |
| Merge to `main` | **Decision yours, execution Kilo's** | One word: `merge` | Opens PR and merges via `gh` (if authenticated); verifies `origin/main` tip moved. Without the word, PR simply waits — nothing auto-merges |
| Shell permission prompts during runs | **You (one click each)** | Click Allow/Deny — Kilo cannot approve its own shell | Proceeds on Allow; on Deny reports that exact step as blocked with what was needed. No silent retries |

## Owner's Kilo Profile (default) — what belongs there vs in the project (added 2026-12-12)

Owner created a Kilo profile and set it as default. **Confirmed 2026-12-12 via OCR**
(tesseract installed free in workspace; text quotes are evidence): profile name
**"Website Integrator"**, description *"Combine external codes and files into Github
website PetCenter monorepo, debug, modify, enhance and test for live production."*,
**Default profile ON**, and **PINNED TO REPOSITORIES: `victorsesan/petcenter-monorepo`**.
Visible CONFIGURATION sections: Environment variables · Setup commands · Slash
commands · MCP servers · Skills · Instructions · Profile agents · Import config.
Second image-blind What-If recorded in protocol/skill (upload button ≠ vision;
OCR fallback ladder).
Critical distinction: **a Kilo profile only sets account-level defaults (model,
agent, sign-ins, env vars, MCP). It does not activate the project environment.**
Pinned profile = useful account-level channel (env/MCP load for this repo today),
but project rules travel with repo files on `main` — full activation still requires
`merge` (PR #2).

| Setting | Where it belongs | Owner action |
|---|---|---|
| Default agent | Profile/defaults | Set **Code** (implement-capable). Plan/Ask as defaults would make new sessions read-only and unable to execute — sessions can still switch per task |
| Default model | Profile/defaults | Keep the **free** model (Kilo Gateway free / Auto Free). Do not add paid provider API keys |
| Sign-in (Kilo Gateway) | Profile | Sign in only if prompted; free models work signed out |
| Permissions (shell/edit prompts) | Profile/global config | Leave at **ask** defaults. Do NOT set allow-all — owner clicks Allow per prompt (Kilo cannot self-approve) |
| MCP servers | **Project** `.kilo/kilo.json` (committed, travels with repo) — not hand-built in profile UI | Nothing by hand: reply `enable all`, Kilo registers from `mcp.example.json` + installs Playwright browser |
| `GITHUB_TOKEN` | Environment of the workspace/machine (not chat, not a repo file) | Create token (HUMAN_SETUP Part 1), place value in env settings under that exact name if such a field exists on the profile/workspace screen, else workspace env settings; reply `token set` |
| Theme, keybinds, display | Profile/CLI settings | Cosmetic — optional, skip |

Per-section setup on the confirmed "Website Integrator" profile (owner clicks;
Kilo cannot edit the owner's Kilo profile from inside a workspace session):
- **Environment variables** → add `GITHUB_TOKEN` (value only here) after creating
  the token per `HUMAN_SETUP.md` Part 1; then reply `token set` in chat.
- **Instructions** → add the protocol URL
  `https://raw.githubusercontent.com/Victorsesan/petcenter-monorepo/kilo/lucid-meteor-pcv/KILO_WORKING_PROTOCOL.md`
  so even pre-merge `main` sessions load it via the pinned profile; after PR #2
  merges, switch the URL branch to `main` (repo `instructions` then covers it natively).
- **MCP servers** → leave empty until owner replies `enable all`; Kilo then
  registers the 7 free servers (project config + profile parity) and installs
  Playwright Chromium.
- **Skills / Slash commands / Setup commands** → leave empty for now; repo skill +
  `/session-start` arrive via merge (avoid duplicate definitions drifting apart).
- **Profile agents** → ensure default agent is Code if such a choice exists.
- **Import config** → unused; Kilo ships config as repo files, not pasted blobs.

## Execution Steps (Code agent, in order)

**Phase 0 — Orient**
1. `git checkout kilo/lucid-meteor-pcv` (create from `origin/kilo/lucid-meteor-pcv` if absent); `git status`; `board_read`; read `SESSION_CONTEXT.md`.
2. Claim in `SESSION_CONTEXT.md`: `/.kilo/plans/1796778899083-distribution-and-activation-plan.md` (new index commit), `/artifacts/kilo-session-foundation/**` (outside repo), PR creation. (No other session expected; if board shows a claim conflict, coordinate first.)

**Export + commit (durability)**
3. Create `/artifacts/kilo-session-foundation/`; copy in: `KILO_WORKING_PROTOCOL.md`, `SESSION_CONTEXT.md`, `.kilo/skills/session-foundation/SKILL.md`, and this plan file. List the dir back as evidence.
4. `git add .kilo/plans/1796778899083-distribution-and-activation-plan.md` (use `git add -f` only if gitignored; note which in commit body). Commit: `docs: distribution & activation plan for session-foundation environment`. Push (non-force) to `kilo/lucid-meteor-pcv`.
5. **Kilo-executed activations (per DD6 — only info needed from owner is noted):**
   - **5a. Hook:** `cp .kilo/hooks/pre-commit .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit && test -x .git/hooks/pre-commit && echo hook-active`. Report result; note resets may wipe it (re-activate per fresh workspace — one line in `SESSION_CONTEXT.md` Next Steps if not already present).
   - **5b. `HUMAN_SETUP.md` (repo root + `/artifacts` copy):** write the plain-language doc promised in the Information Exchange Protocol — numbered click-steps only for the three truly-human items (create free GitHub token, set env var `GITHUB_TOKEN`, drop in any reference files), each ≤5 clicks, explicitly stating "do not paste token values in chat"; everything else listed as "Kilo does this — your only job is clicking Allow / replying `enable all` / `token set` / `merge`". Commit it with step 4's commit (re-sequence: write 5b before committing in step 4, or amend with a follow-up commit pushed non-force — never amend a pushed commit).
   - **5c. MCP + Playwright (only if owner has replied `enable all`):** merge the token-free servers from `.kilo/mcp.example.json` into `.kilo/kilo.json` `mcp.servers` (memory, sequential-thinking, filesystem, git, fetch, playwright — all with `disabled` removed/false), leaving `github` disabled until the DD7 presence-check passes. Run `npx playwright install chromium` (owner clicks Allow); verify exit 0. If owner has not said `enable all`, skip silently — record "pending owner word" in `SESSION_CONTEXT.md` and proceed. Validate resulting JSON: `bash .kilo/skills/session-foundation/scripts/run-checks.sh .kilo/kilo.json`.

**Merge path (visibility on main)**
6. Trial-check mergeability without mutating `main`: `git merge-tree --write-tree origin/main HEAD` (or equivalent scratch check). Expected: clean additive merge. If conflicts → STOP, report exact files; do not force anything.
7. Open PR (free, via `gh` if authenticated): `gh pr create --base main --head kilo/lucid-meteor-pcv --title "Add session-foundation environment (skill, protocol, checks)" --body-file <summary-with-evidence>`. Body must include: what/why in 5 bullets, validation evidence from shipment (PASS counts, honesty test, commit hashes), activation instructions for reviewers, rollback (`git revert` merge commit). If `gh` unavailable → report BLOCKED-on-auth with the exact branch/commits and let human open PR from GitHub UI (2 clicks); do not invent a merge.
8. **Stop and wait for the owner's word.** If the owner replies `merge`, Code agent executes: `gh pr merge <PR#> --merge` (or `--squash` if owner specifies), then verifies `git ls-remote origin main` tip ≠ `fa70c66` and records the new tip + merge commit in `SESSION_CONTEXT.md` Activation block (step 11). If `gh` is unauthenticated or token presence-check fails → report BLOCKED-on-auth, supply exact PR URL + 2-click manual merge instructions; never force, never push commits directly to `main`. Without the word `merge`, nothing merges — PR simply waits. Code agent never merges unprompted and never pushes commits directly to `main` in this task.

**Post-merge activation proof (after Kilo-executed merge; may be a follow-up Code session)**
9. On fresh checkout of `main`: confirm skill `session-foundation` appears in available skills; confirm `KILO_WORKING_PROTOCOL.md` is in session instructions (system-loaded or `kilo2 debug config` if CLI present); run `/session-start` equivalent (git status + `detect-stack.sh`); run `run-checks.sh` baseline on `adopt/` scope note (PHP lint may SKIP if php absent — honest reporting).
10. `board_post` to `ALL`: merged commit hash, where files live (paths), activation proof summary, human pending steps (MCP registration, hook activation per clone).
11. Update `SESSION_CONTEXT.md` (on `main`): add **Activation** block — merged commit, date, proof results, remaining owner-pending items (token/`enable all` if not yet done). Ship as a small follow-up PR (step 7 mechanics); Kilo merges it under the same standing rule — only with the owner's `merge` word for this sequence, or a fresh one-word reply. Never a direct push to `main`.
12. Final summary buckets: verified (commands+outputs, PR URL, artifact listing) / assumed / blocked. Include exact branch + commit links for the owner.

## Validation Plan

- `git ls-tree origin/kilo/lucid-meteor-pcv` shows plan file after step 4 push.
- `/artifacts/kilo-session-foundation/` listing shows 4 files; sizes >0.
- PR URL returned by `gh` (or blocked-reason documented).
- Post-merge: fresh-session proof items in step 9 each evidenced (skill listed / instructions loaded / checks output) or honestly marked assumed.
- `origin/main` moves **only** via the Kilo-executed PR merge after owner's `merge` word (tip hash checked before/after; `fa70c66` → merge commit). No direct pushes by Code agent at any point.
- `HUMAN_SETUP.md` exists at repo root + `/artifacts` copy; contains zero commands requiring typing; token instructions contain no paste-into-chat step.
- `.kilo/kilo.json` remains valid JSON (`run-checks.sh` PASS) after any step 5c MCP merge; `github` server enabled only if `test -n "$GITHUB_TOKEN"` returned yes (presence-only, value never logged).
- Hook: `.git/hooks/pre-commit` executable (`test -x`) in executor's checkout, or honestly reported blocked.

## Risks & Failure Modes

- **Merge conflict surprise** → step 6 trial first; additive paths make this unlikely; stop-and-report rule applies.
- **`gh` unauthenticated** → step 7 fallback: human opens PR manually; Code agent supplies exact title/body text in final message.
- **`/artifacts` limits** (50 MiB/file) → files are KB-scale; non-issue.
- **Reset before push (steps 3–4)** → exports/commit are first actions after orient; minimize window.
- **Owner merges without reading** → PR body carries evidence + rollback; merge is reversible.

## Out of Scope

- Minting the GitHub token for the owner (security boundary — owner creates it; Kilo only presence-checks, DD7). MCP registration, Playwright install, hook activation, and PR merge are **in scope** as Kilo-executed steps (5a/5c/8) gated only on owner's one-word replies.
- Any change to the 11 shipped deliverables' contents (this task distributes them; it doesn't redesign them).
- Direct pushes to `main` by the agent.

## Open Questions (non-blocking; defaults chosen)

1. Merge mechanics — **default (DD1, revised):** Kilo opens PR and merges via `gh` when owner replies `merge`. No reply = no merge, PR waits. Direct push to `main` is never an option in this task.
2. Commit this plan file — **default:** yes (DD2), `-f` only if gitignored.
