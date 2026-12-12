# AGENTS.md — read before any task in this repository

This file is auto-loaded by Kilo into every session in this repo. It exists
because passive instructions alone were proven insufficient (2026-12-12: a
fresh session loaded the protocol yet skipped orientation and started coding).

## Mandatory first actions — before exploring, editing, or answering task questions

1. Invoke the `session-foundation` skill. If invocation is unavailable, follow
   `KILO_WORKING_PROTOCOL.md` directly — it is the same protocol, condensed.
2. Read `SESSION_CONTEXT.md` (state, claims, blockers, pending owner words).
3. `board_read` for parallel sessions and claims.
4. `git status` + recent log. Dirty tree that isn't yours → stop and coordinate.
5. Run `.kilo/skills/session-foundation/scripts/detect-stack.sh`.
6. Run a scoped baseline check and record pre-existing failures
   (`run-checks.sh --all <app-dirs>` on a clean tree; never bare no-args).
7. Restate scope (in/out files) and claim files in `SESSION_CONTEXT.md`.

Only then start the task. If you catch yourself already working un-oriented:
**stop, orient now, and disclose the deviation in your summary** — do not
quietly continue (a fresh session did exactly that on 2026-12-12; the
protocol now names it as a violation, not a vibe).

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
