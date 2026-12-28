#!/bin/sh
# Keep the original process and WebFetch arms separate from the Codex children.
set -eu
cd "$(dirname "$0")"
limit=${1:-1}
dest=${2:-results}
if [ "${OFFLINE:-0}" = 1 ]; then
    uv run run.py --offline --out "$dest" --limit "$limit"
    uv run children.py --offline --out "$dest/children" --limit "$limit"
else
    : "${OPENAI_API_KEY:?Set OPENAI_API_KEY for Claude Code}"
    ./openai.sh --client claude --jobs "${CLAUDE_JOBS:-1}" --limit "$limit" --out "$dest"
    if [ "${MOLI_SEARCH_PROVIDER:-}" = openai ]; then
        export MOLI_OPENAI_API_KEY="${MOLI_OPENAI_API_KEY:-$OPENAI_API_KEY}"
    fi
    unset OPENAI_API_KEY
    uv run run.py --client codex --jobs "${CODEX_JOBS:-1}" --limit "$limit" --out "$dest"
    uv run children.py --jobs "${CHILD_JOBS:-1}" --limit "$limit" --out "$dest/children"
fi
uv run report.py --out "$dest"
