#!/bin/sh
# Three reader pairs, one portable report. Resume in the same directory.
set -eu
cd "$(dirname "$0")"
limit=${1:-1}
out=${2:-results/pages}
if [ "${OFFLINE:-0}" != 1 ]; then
    : "${OPENAI_API_KEY:?Set an official OpenAI project key for Claude Code}"
    ./openai.sh --client claude --jobs "${CLAUDE_JOBS:-1}" --limit "$limit" --out "$out/raw"
    if [ "${MOLI_SEARCH_PROVIDER:-}" = openai ]; then
        export MOLI_OPENAI_API_KEY="${MOLI_OPENAI_API_KEY:-$OPENAI_API_KEY}"
    fi
    unset OPENAI_API_KEY
    uv run run.py --client codex --codex-control page --jobs "${CODEX_JOBS:-1}" --limit "$limit" --out "$out/raw"
    uv run children.py --url-only --limit "$limit" --jobs "${CHILD_JOBS:-1}" --out "$out/child"
else
    uv run children.py --url-only --offline --limit "$limit" --out "$out/child"
fi
uv run page_runs.py --client claude --raw "$out/raw" --out "$out/claude" --limit "$limit"
uv run page_runs.py --client codex --raw "$out/raw/page" --out "$out/codex" --limit "$limit"
uv run page_report.py --out "$out"
