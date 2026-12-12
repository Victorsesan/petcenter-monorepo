# Kilo Working Protocol

How every session in this workspace must work, from first action to handoff.
This document contains only steps the AI performs itself. (Connector/credential
registration is handled by the human outside of sessions — see Appendix.)

The protocol text is loaded into every session via `instructions` in
`.kilo/kilo.json`. The detailed procedure lives in the `session-foundation`
skill (`.kilo/skills/session-foundation/SKILL.md`), offered to the model by its
description. `SESSION_CONTEXT.md` is deliberately not auto-loaded — read it
on demand at Phase 0.

## Before touching code
0. Invoke the `session-foundation` skill. If invocation is unavailable, follow
   this document directly — it is the same protocol, condensed.
1. Read `SESSION_CONTEXT.md` (state, contracts, claims, blockers).
2. `board_read` for parallel-session messages and claims.
3. `git status` + recent log. Dirty tree that isn't yours → stop and coordinate.
4. Run `.kilo/skills/session-foundation/scripts/detect-stack.sh`; read the
   project conventions and any spec named for the task. Missing reference →
   report BLOCKED with the exact filename; never guess requirements.
5. Run baseline checks (`run-checks.sh --all <app-dirs>` on a clean tree — no-args mode checks only changed files, which proves nothing at baseline); note pre-existing failures.
6. Restate scope (in/out files) and claim files in `SESSION_CONTEXT.md`.

## While coding
- Smallest change that satisfies the scoped task. No unrelated edits.
- After each change, run checks for the touched languages
  (`run-checks.sh <files>`: JS syntax, PHP lint, Python compile, shell syntax,
  JSON parse — whatever toolchains exist).
- UI-facing change + browser tool available → verify in the browser, iterate.
- Treat SKIP (tool missing) as unknown, never as pass. Say so in your summary.

## Multi-session rules (shared filesystem)
- Truth lives in files, not chat: `SESSION_CONTEXT.md` + `/artifacts/` + git.
- Claim files before editing; overlapping claim → `board_post` and pause.
- One task per branch/session. Never force-push a shared branch without a
  backup branch. Commit the `.kilo/` environment so new sessions inherit it.
- Integration claims in board posts must cite evidence (check summaries,
  artifact paths), not assertions.

## Definition of done
All of: scoped files changed only · checks run with output (failures fixed or
explicitly deferred with reason) · edge cases enumerated and addressed or
disclosed · `SESSION_CONTEXT.md` updated with claims released · board RESULT
posted where peers are affected · final summary split into
verified / assumed / blocked.

## Appendix — Recommended free connectors (rationale only)
Registration/credentials for these are a human-side step done outside sessions;
the protocol above works fully without any of them installed.

| Connector (free, open-source) | What it gives a session | Failure it prevents |
|---|---|---|
| memory (`@modelcontextprotocol/server-memory`) | Persistent knowledge graph across sessions | Re-learning facts every session; contradictory decisions |
| sequential-thinking (`@modelcontextprotocol/server-sequential-thinking`) | Structured step-by-step reasoning scaffold | Shallow, skipped-step reasoning on complex tasks |
| git (`@modelcontextprotocol/server-git`) | Structured git operations | Ad-hoc/sloppy git commands; accidental history damage |
| github (`@modelcontextprotocol/server-github`, free PAT) | PRs/issues from session | Manual copy-paste PR creation; unlinked work |
| fetch (`mcp-server-fetch`) | Official docs/pages at work time | Guessed APIs and hallucinated library behavior |
| Playwright MCP (`@playwright/mcp`) | Real browser: load, click, screenshot, assert | "Looks right" UI claims never observed in a browser |
| filesystem (`@modelcontextprotocol/server-filesystem`) | Scoped file ops beyond built-ins | Unbounded file access; accidental out-of-scope edits |
