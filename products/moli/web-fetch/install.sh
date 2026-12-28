#!/bin/sh
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 18 ? 1 : 0)' 2>/dev/null || { echo "Node.js 18 or newer is required." >&2; exit 1; }
exec node "$here/setup.mjs" "$@"
