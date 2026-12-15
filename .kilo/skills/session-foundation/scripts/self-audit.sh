#!/usr/bin/env bash
# self-audit.sh — mid-task self-correction helper (session-foundation).
# Runs the normal checks on everything changed vs HEAD, then scans the changed
# text files for abnormal leftovers (debug/TODO/mismatched-path prompts).
# Findings from the scan are ADVISORY prompts to review — some may be intended
# code (e.g. a deliberate TODO). Check FAILures are real and exit non-zero.
# SKIP (missing toolchain) is unknown, never a pass — see run-checks.sh.
set -u

ROOT=$(git rev-parse --show-toplevel 2>/dev/null || echo .)
cd "$ROOT" || { echo "self-audit: cannot cd to $ROOT" >&2; exit 99; }
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

mapfile -t CHANGED < <( { git diff --name-only HEAD 2>/dev/null; git ls-files --others --exclude-standard; } | sort -u )
FILES=()
for f in "${CHANGED[@]:-}"; do
  [ -n "$f" ] && [ -f "$f" ] && FILES+=("$f")
done

echo "== self-audit: ${#FILES[@]} changed file(s) vs HEAD =="
if [ "${#FILES[@]}" -eq 0 ]; then
  echo "self-audit: nothing changed — nothing to audit (commit/stage work first if expected)."
  exit 0
fi
printf '  %s\n' "${FILES[@]}"

echo "== checks on changed files =="
bash "$SCRIPT_DIR/run-checks.sh" "${FILES[@]}"
CHECKS_EXIT=$?

echo "== abnormal-code scan (advisory — review each hit, fix or justify) =="
PATTERN='TODO|FIXME|XXX|HACK|debugger|console\.log|var_dump\(|print_r\(|alert\(|localhost|127\.0\.0\.1'
HITS=$(grep -nIE -- "$PATTERN" "${FILES[@]}" 2>/dev/null | head -100 || true)
if [ -n "$HITS" ]; then
  echo "WARNING: possible leftovers/abnormal code in changed files:"
  echo "$HITS"
else
  echo "scan: no matches."
fi

echo "== diff stat =="
git diff --stat HEAD 2>/dev/null | tail -5

if [ "$CHECKS_EXIT" -ne 0 ]; then
  echo "self-audit: CHECKS FAILED (exit $CHECKS_EXIT) — fix before continuing."
  exit "$CHECKS_EXIT"
fi
echo "self-audit done: checks passed (SKIPs are unknown, not passes); review any scan hits above."
exit 0
