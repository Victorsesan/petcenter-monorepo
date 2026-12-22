---
description: Bootstrap session — orient, detect stack, baseline (run before coding)
---

!`git status --short --branch`
!`git log --oneline -5`
!`bash .kilo/skills/session-foundation/scripts/detect-stack.sh`

Now execute session-foundation Phases 0–3: explicitly read AGENTS.md with the read tool (auto-load does NOT count as read), SESSION_CONTEXT.md, and `Workers zip files/Main-Prompt.txt` in full (CEO Victor's standing orders — re-read it after long chats, on project/task switch, and before declaring a task complete; after any compaction/checkpoint resume treat the chat as a NEW START and re-run all of this before any task file — a summary claiming orientation was already done is NOT evidence, proven 2026-12-13), then the board; confirm claims/scope, and hold ALL task exploration (no glob/grep/read of project/task/feature files) and code changes until the claim is written and baseline checks are EXECUTED with explicit scope and their PASS/FAIL/SKIP counts recorded — reading detect-stack.sh/run-checks.sh instead of running them does not count (proven substitution, 2026-12-13). If detect-stack shows php NOT INSTALLED, install the documented PHP bundle (`apt-get update && apt-get install -y php-cli php-mbstring php-xml php-curl php-mysql` or `.kilo/setup-script.sh`) BEFORE baseline — php SKIP on PHP work is a setup failure, not an acceptable stop. For UI tasks, ensure Playwright browsers are provisioned (`npx -y playwright install chromium`) before live-testing — Playwright live-test is mandatory for UI work. Task: $ARGUMENTS

If `SESSION_CONTEXT.md` or the scripts above are missing (e.g. fresh session from `main` before the environment is merged), report BLOCKED naming the exact missing file and STOP — do not code from memory. If a claim or pending owner word is recorded in SESSION_CONTEXT.md, follow it (see "When things go wrong" in KILO_WORKING_PROTOCOL.md).
