#!/usr/bin/env bash
# Kilo managed-worktree setup (runs once before the agent session starts).
# Provisions what local MCP servers need at runtime:
#  - uv/uvx for the Python servers (git: mcp-server-git, fetch: mcp-server-fetch)
#    NOTE: @modelcontextprotocol/server-git does NOT exist on npm (404, proven
#    2026-12-13) — git MCP is Python-only via uvx. No uvx = git+fetch ABSENT.
#  - pre-warmed uvx packages so first connect doesn't time out downloading.
#  - PHP CLI + extensions (MANDATORY tooling: php -l lint + php -S local
#    serving/debugging). Workers must never again hit "no php tool".
#  - Playwright Chromium browser (MANDATORY for UI live-testing; the MCP
#    package itself arrives via npx, but browser binaries do not — proven
#    "Chrome not found" stalls in fresh workspaces).
# Idempotent; never fails the worktree creation (best-effort with warnings).
set -u
export PATH="$HOME/.local/bin:$PATH"
if ! command -v uvx >/dev/null 2>&1; then
  echo "setup: uvx missing — installing uv (free, astral.sh installer)..."
  curl -LsSf https://astral.sh/uv/install.sh | sh || echo "setup: WARNING uv install failed — git/fetch MCP will be absent until uvx exists"
  export PATH="$HOME/.local/bin:$PATH"
fi
if command -v uvx >/dev/null 2>&1; then
  # Service processes often lack ~/.local/bin on PATH (proven 2026-12-13:
  # pid1 PATH=/usr/local/sbin:/usr/local/bin:...). Symlink where writable so
  # bare `uvx` spawns succeed; harmless failure where not writable.
  if [ -w /usr/local/bin ]; then
    ln -sf "$(command -v uvx)" /usr/local/bin/uvx 2>/dev/null || true
    ln -sf "$(command -v uv)" /usr/local/bin/uv 2>/dev/null || true
  fi
  echo "setup: pre-warming uvx packages (git, fetch)..."
  timeout 120 uvx mcp-server-git --help >/dev/null 2>&1 || echo "setup: WARNING git MCP pre-warm failed"
  timeout 120 uvx mcp-server-fetch --help >/dev/null 2>&1 || echo "setup: WARNING fetch MCP pre-warm failed"
fi
# --- PHP: mandatory (lint + local serving/debugging) ---
if ! command -v php >/dev/null 2>&1; then
  echo "setup: php missing — installing php-cli + extensions (mbstring/xml/curl/mysql)..."
  if command -v apt-get >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq php-cli php-mbstring php-xml php-curl php-mysql || echo "setup: WARNING php install failed — run manually: apt-get update && apt-get install -y php-cli php-mbstring php-xml php-curl php-mysql"
  else
    echo "setup: WARNING no apt-get — install php-cli manually (see KILO_WORKING_PROTOCOL.md)"
  fi
fi
# --- Playwright browsers: mandatory for UI live-testing (best-effort, one-time) ---
if command -v npx >/dev/null 2>&1 && [ -z "$(ls -A "$HOME/.cache/ms-playwright" 2>/dev/null)" ]; then
  echo "setup: Playwright browsers missing — installing chromium (one-time download)..."
  timeout 240 npx -y playwright install chromium || echo "setup: WARNING playwright browser install failed — run manually: npx -y playwright install chromium"
fi
command -v node >/dev/null 2>&1 || echo "setup: WARNING node missing — npx MCP servers (memory/filesystem/playwright/sequential-thinking/github) cannot start"
echo "setup: done (uvx: $(command -v uvx || echo ABSENT), node: $(command -v node || echo ABSENT), php: $(php -v 2>/dev/null | head -1 || echo ABSENT), playwright-browsers: $(ls -A "$HOME/.cache/ms-playwright" 2>/dev/null | head -1 || echo ABSENT))"
exit 0
