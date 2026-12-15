#!/usr/bin/env bash
# detect-stack.sh — session-foundation helper.
# Prints the detected stack + check commands available in this repo.
# Zero dependencies (bash + find + grep; node/php/python only reported, never required).
# Usage: bash detect-stack.sh
set -u

ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$ROOT" || exit 1

echo "== session-foundation: stack detection =="
echo "root: $ROOT"

count_ext() {
  # Tracked files only (fast; no vendor/node_modules sweep of bundled trees)
  git ls-files 2>/dev/null | grep -E "$1\$" \
    | grep -v -E '(^|/)vendor(/|$)|(^|/)node_modules(/|$)' | wc -l | tr -d ' '
}

echo "tracked files (excluding vendor/, node_modules/):"
echo "  js:   $(count_ext '\.js')"
echo "  php:  $(count_ext '\.php')"
echo "  py:   $(count_ext '\.py')"
echo "  sh:   $(count_ext '\.sh')"

echo "toolchains:"
command -v node >/dev/null 2>&1 && echo "  node: $(node -v 2>/dev/null)" || echo "  node: NOT INSTALLED"
command -v php >/dev/null 2>&1 && echo "  php: $(php -v 2>/dev/null | head -n 1)" || echo "  php: NOT INSTALLED"
command -v python3 >/dev/null 2>&1 && echo "  python3: $(python3 --version 2>&1)" || echo "  python3: NOT INSTALLED"

git rev-parse --git-dir >/dev/null 2>&1 || echo "  WARNING: not a git repository — tracked-file counts above are unavailable (0)"

echo "project markers:"
[ -f package.json ] && echo "  package.json present" || echo "  package.json: absent"
[ -f composer.json ] && echo "  composer.json present" || echo "  composer.json (root): absent"
[ -f pyproject.toml ] && echo "  pyproject.toml present" || echo "  pyproject.toml: absent"
[ -f Makefile ] && echo "  Makefile present" || echo "  Makefile: absent"

echo "available check commands:"
if [ -f package.json ] && command -v node >/dev/null 2>&1; then
  node -e 'const s=(require("./package.json").scripts||{});for(const k of["lint","test","build","check"])if(s[k])console.log("  npm run "+k)' 2>/dev/null
fi
if [ -f Makefile ]; then
  grep -E '^(test|lint|check):' Makefile 2>/dev/null | sed 's/:.*//' | sed 's/^/  make /'
fi
echo "  bash .kilo/skills/session-foundation/scripts/run-checks.sh [--all] [files...]"
