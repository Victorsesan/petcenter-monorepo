#!/usr/bin/env bash
# run-checks.sh — session-foundation helper.
# Runs syntax checks for whatever toolchains exist; reports PASS / FAIL / SKIP honestly.
# A check whose tool is missing is SKIP (never silently PASS).
#
# Usage:
#   run-checks.sh [--all [dirs...]] [files...]
#     --all [dirs] check every .js/.php/.py/.sh/.json under dirs (default "."),
#                  excluding .git, vendor, node_modules, .kilo. Pass app dirs
#                  explicitly on large repos (e.g. --all adopt) — an unscoped
#                  sweep crawls bundled/legacy trees and fails on unrelated code.
#     files...     explicit file list (preferred; handles paths with spaces)
#     (no args)    files changed vs HEAD (tracked files only)
#
# Exit code: 0 = no failures, 1 = at least one failure.
# In --all / no-args mode, also runs root package.json lint/test/build scripts if defined.
set -u

ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$ROOT" || exit 1

PASS=0; FAIL=0; SKIP=0
FAILED_LIST=""

note_skip() { SKIP=$((SKIP + 1)); echo "SKIP: $1 ($2)"; }
note_fail() { FAIL=$((FAIL + 1)); FAILED_LIST="${FAILED_LIST}
  FAIL: $1"; }

check_file() {
  local f="$1"
  [ -f "$f" ] || { note_skip "$f" "not a file"; return; }
  case "$f" in
    *.js)
      if command -v node >/dev/null 2>&1; then
        if node --check "$f" >/dev/null 2>&1; then PASS=$((PASS + 1)); else note_fail "$f (node --check)"; fi
      else note_skip "$f" "node not installed"; fi ;;
    *.php)
      if command -v php >/dev/null 2>&1; then
        if php -l "$f" >/dev/null 2>&1; then PASS=$((PASS + 1)); else note_fail "$f (php -l)"; fi
      else note_skip "$f" "php not installed — install: apt-get update && apt-get install -y php-cli php-mbstring php-xml php-curl php-mysql (or .kilo/setup-script.sh)"; fi ;;
    *.py)
      if command -v python3 >/dev/null 2>&1; then
        if python3 -m py_compile "$f" >/dev/null 2>&1; then PASS=$((PASS + 1)); else note_fail "$f (py_compile)"; fi
      else note_skip "$f" "python3 not installed"; fi ;;
    *.sh)
      if bash -n "$f" 2>/dev/null; then PASS=$((PASS + 1)); else note_fail "$f (bash -n)"; fi ;;
    *.json)
      if command -v node >/dev/null 2>&1; then
        if node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" "$f" >/dev/null 2>&1; then PASS=$((PASS + 1)); else note_fail "$f (JSON parse)"; fi
      else note_skip "$f" "node not installed"; fi ;;
    *) note_skip "$f" "no checker for this extension" ;;
  esac
}

MODE_ALL=0
if [ "${1:-}" = "--all" ]; then MODE_ALL=1; shift; fi
HAD_ARGS=0
[ "$#" -gt 0 ] && HAD_ARGS=1

declare -a FILES=()
if [ "$MODE_ALL" = 1 ]; then
  # Remaining args are scope dirs (default "."). Pass app dirs explicitly on
  # large repos, e.g. --all adopt — never sweep bundled/legacy trees by accident.
  declare -a SCOPES=()
  if [ "$HAD_ARGS" = 1 ]; then SCOPES=("$@"); else SCOPES=("."); fi
  while IFS= read -r -d '' f; do FILES+=("$f"); done < <(
    find "${SCOPES[@]}" \( -name .git -o -name vendor -o -name node_modules -o -name .kilo \) -prune \
      -o -type f \( -name '*.js' -o -name '*.php' -o -name '*.py' -o -name '*.sh' -o -name '*.json' \) \
      -print0 2>/dev/null)
elif [ "$HAD_ARGS" = 1 ]; then
  FILES=("$@")
else
  while IFS= read -r -d '' f; do FILES+=("$f"); done < <(
    git diff --name-only -z HEAD 2>/dev/null)
fi

# Empty-scope guard: --all over a wrong/empty scope must fail loudly,
# never report vacuous success. (No-args mode on a clean tree legitimately
# examines 0 files — that path stays exit-0 with the count printed.)
if [ "$MODE_ALL" = 1 ] && [ "${#FILES[@]}" -eq 0 ]; then
  echo "ERROR: --all examined 0 files — scope dirs wrong or empty? Refusing to report success."
  exit 1
fi

for f in ${FILES[@]+"${FILES[@]}"}; do
  check_file "$f"
done
echo "file checks done: ${#FILES[@]} file(s) examined"

# Project-level scripts (only in --all / no-args mode, only if defined)
if [ "$MODE_ALL" = 1 ] || [ "$HAD_ARGS" = 0 ]; then
  if [ -f package.json ] && command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
    for s in lint test build; do
      if node -e "process.exit((require('./package.json').scripts||{})['$s']?0:1)" 2>/dev/null; then
        echo "--- npm run $s ---"
        if npm run "$s" --silent >/dev/null 2>&1; then PASS=$((PASS + 1)); echo "PASS: npm run $s"; else note_fail "npm run $s"; fi
      else
        echo "SKIP: npm run $s (not defined in package.json)"
      fi
    done
  fi
fi

echo "-----"
echo "run-checks summary: PASS=$PASS FAIL=$FAIL SKIP=$SKIP"
if [ "$FAIL" -gt 0 ]; then
  printf "failures:%b\n" "$FAILED_LIST"
  exit 1
fi
echo "run-checks: no failures (skips listed above are NOT passes)"
exit 0
