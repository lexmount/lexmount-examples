#!/bin/sh
# Start a private, loopback-only Messages adapter for one benchmark run.
set -eu
: "${OPENAI_API_KEY:?Set an official OpenAI project key for the Claude Code arm}"
case "$OPENAI_API_KEY" in
    sk-proj-*) ;;
    *) echo "Use an official OpenAI project key for this adapter" >&2; exit 2 ;;
esac
for base in "${OPENAI_BASE_URL:-}" "${OPENAI_API_BASE:-}"; do
    case "$base" in
        ""|https://api.openai.com|https://api.openai.com/v1|https://api.openai.com/v1/) ;;
        *) echo "Use an official OpenAI project and remove conflicting endpoint variables" >&2; exit 2 ;;
    esac
done
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
port=${BENCH_PORT:-42781}
export LITELLM_LOCAL_MODEL_COST_MAP=True LITELLM_TELEMETRY=False LITELLM_LOG=ERROR
export OPENAI_BASE_URL=https://api.openai.com/v1 OPENAI_API_BASE=https://api.openai.com/v1
LITELLM_MASTER_KEY=$(python3 -c 'import secrets;print("sk-"+secrets.token_hex(32))')
export LITELLM_MASTER_KEY
export ANTHROPIC_AUTH_TOKEN="$LITELLM_MASTER_KEY" ANTHROPIC_BASE_URL="http://127.0.0.1:$port"
unset ANTHROPIC_API_KEY
proxy=$(uv run --no-project --python 3.12 --with 'litellm[proxy]==1.115.1' python -c 'import shutil;print(shutil.which("litellm"))')
"$proxy" --host 127.0.0.1 --port "$port" --config "$here/gateway.yaml" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
trap 'exit 1' INT TERM
unset OPENAI_API_KEY LITELLM_MASTER_KEY OPENAI_BASE_URL OPENAI_API_BASE
python3 - <<'PY'
import os, time, urllib.request
for _ in range(90):
    try:
        req = urllib.request.Request(os.environ['ANTHROPIC_BASE_URL']+'/v1/models',
            headers={'Authorization': 'Bearer '+os.environ['ANTHROPIC_AUTH_TOKEN']})
        with urllib.request.urlopen(req, timeout=2) as response:
            if b'gpt-6-luna' in response.read():
                break
    except OSError:
        time.sleep(1)
else:
    raise SystemExit("Local adapter did not start. Check BENCH_PORT and LiteLLM.")
PY
uv run "$here/run.py" "$@"
