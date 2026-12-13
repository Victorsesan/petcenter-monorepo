#!/usr/bin/env bash
# Kilo managed-worktree setup (runs once before the agent session starts).
# Provisions what local MCP servers need at runtime:
#  - uv/uvx for the Python servers (git: mcp-server-git, fetch: mcp-server-fetch)
#    NOTE: @modelcontextprotocol/server-git does NOT exist on npm (404, proven
#    2026-12-13) — git MCP is Python-only via uvx. No uvx = git+fetch ABSENT.
#  - pre-warmed uvx packages so first connect doesn't time out downloading.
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
command -v node >/dev/null 2>&1 || echo "setup: WARNING node missing — npx MCP servers (memory/filesystem/playwright/sequential-thinking/github) cannot start"
echo "setup: done (uvx: $(command -v uvx || echo ABSENT), node: $(command -v node || echo ABSENT))"
exit 0
