#!/bin/sh
# Usage: ./install.sh            add Moli web reading to Claude Code and Codex
#        ./install.sh uninstall  restore the previous settings
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
command -v node >/dev/null 2>&1 || { echo "Node.js 18 or newer is required." >&2; exit 1; }
if [ "${1:-install}" = install ] && [ -z "${MOLI_BINARY:-}" ] && ! command -v moli >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/moli" ]; then
  curl --proto '=https' --tlsv1.2 -fsSL https://github.com/lexmount/moli/releases/latest/download/moli-installer.sh | sh
fi
exec node "$here/setup.mjs" "${1:-install}"
