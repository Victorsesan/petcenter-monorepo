---
description: Mid-work self-correction — re-read docs, run self-audit, fix deviations before continuing
---

!`bash .kilo/skills/session-foundation/scripts/self-audit.sh`

Now perform the mid-task self-correction loop (CEO Victor strict rule — do not just report, FIX):

1. Re-read `AGENTS.md` standing orders + `Workers zip files/Main-Prompt.txt` in full, the task/project doc section you are currently implementing, and the applicable fixes in `Workers zip files/main-report.md` (UNIVERSALLY ACCEPTED section first). If you are implementing any worker report, STOP and re-read `Workers zip files/report-fix.txt` before touching it.
2. Compare what you actually changed (the self-audit file list + diff above) line-by-line against that spec: file paths, ids, function names, values. If a report mentions a new file, confirm you searched repo-root `Reports New/` first and did NOT build your own version of a file that exists there.
3. Review every abnormal-scan hit from the script output: fix leftovers (debug code, forgotten TODOs, mismatched ids/paths, duplicated blocks, half-finished edits) or explicitly justify intentional ones.
4. Fix every deviation you found, then re-run `self-audit.sh` (or `run-checks.sh` on touched files) until checks pass. SKIP = unknown, never pass — say so.
5. Record what you re-read, what you found, and what you fixed in `SESSION_CONTEXT.md`. Do not declare the task (or sub-task) complete from memory — quote the check counts.

Context for this audit: $ARGUMENTS
