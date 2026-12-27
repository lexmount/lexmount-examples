# Reproduce the Web Extract comparison

The runner launches the installed CLIs from Python. It does not use an editor session, a custom agent, or the example's shell wrapper. No changes to your shell or global client settings are needed.

## Run one question

Use macOS or Linux with Python 3, uv, Node.js 18+, Moli, Claude Code and a signed-in Codex CLI on PATH. The measured versions were Moli 1.1.36, Claude Code 2.1.357 and Codex 0.172.0. Set `MOLI_BINARY` for a Moli executable outside PATH. Check whether `pdftotext` is installed when comparing PDF results. It was absent in the reference run.

From this directory, provide an official OpenAI project key through `OPENAI_API_KEY` in your shell or secret manager. The key must have GPT-6 Luna access. Codex uses its existing login. The two clients consume separate quotas.

```sh
./openai.sh
uv run run.py --offline
```

The first command starts a temporary, authenticated LiteLLM adapter on 127.0.0.1, runs one question through all four arms and stops the adapter. Set `BENCH_PORT` if port 42781 is busy. Only the adapter needs the OpenAI key. The second command recomputes the same scores from saved events without starting either client. The pinned Python dependencies must already be cached for a disconnected machine.

For Codex alone, use `uv run run.py --client codex`. If you already have a Messages endpoint for GPT-6 Luna, set `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` and use `uv run run.py --client claude`.

## Run all 811 questions

A complete comparison runs 3,244 client sessions and can consume more than 100 million tokens. Adjust concurrency to fit the account and machine. For the original batch boundaries, run the first 100 Codex questions with six workers and the first ten Claude questions with ten workers before extending the limits.

```sh
uv run run.py --client codex --limit 100 --jobs 6
uv run run.py --client codex --limit 811 --jobs 12
./openai.sh --client claude --limit 10 --jobs 10
./openai.sh --client claude --limit 811 --jobs 30
uv run run.py --offline --limit 811
```

Each client writes a version manifest, private raw events and a paired JSON file to `results/`. Raw events may contain local paths and page content. Keep them private. Repeating a command resumes missing rows. Use a fresh `--out DIR` when changing versions, credentials or endpoints. A failed route check writes an `.invalid` record and stops new work. The process watchdog defaults to 600 seconds. A timeout without a final receipt stops the run. Increase `--timeout` and resume to collect that missing measurement.

## What is held constant

- The runner downloads [LexBench Web Extract](https://huggingface.co/datasets/Lexmount/LexBench-Web-Extract) at revision `fef78a39` and the [Webstone evaluator](https://github.com/lexmount/webstone/blob/626c4aaf70823fac3b8db8f6a5c0b8556d7e1c4c/src/harness/web_extract/query_contract.py). Both SHA-256 hashes are verified before use. Task order is the hash of each page and question ID pair. Only the URL, question, schema and answer instructions go to the client. The two arms alternate which runs first.
- Codex gets a fresh, ephemeral process per question with GPT-6 Luna, low effort, no shell and no web call limit. The control uses live built-in web tools. The other arm uses the local MCP server. Its search bridge uses the installed CLI's default model with user config ignored. Record that model separately when comparing CLI versions. A model that answers without opening the page retains a read count of zero.
- Claude Code uses its built-in `web-fetch` agent in **both** arms. `CLAUDE_CODE_WEB_FETCH_AGENT=1` enables that path. Only the replacement arm receives `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and the matching MCP registration. A valid run requires one distinct built-in agent, a WebFetch call and, in the replacement arm, a matching Moli tool log. The parent submits the final JSON.
- Seconds measure the whole client process. Claude's child duration and parent tokens are subsets of the totals. Codex input already includes cached tokens. Inner searches add their reported tokens once, including failed searches with usage. Do not add their duration to the elapsed time.
- Live pages, regional content, provider defaults, cache hits and model answers can change. Offline replay reproduces the recorded answers and scores. A fresh run tests current behavior.

Run the receipt and isolation tests with `python3 -m unittest discover -s .`.

## Separate prompt and permission effects

Set `--client codex --codex-control MODE` to run paired diagnostics in a separate subdirectory for each mode. Use the same limits and concurrency for each. These diagnostics disable apps, plugins and memory in both arms. They use a disposable workspace. Run networked commands only on a machine suitable for untrusted web content.

| Mode | Instruction | Shell |
| --- | --- | --- |
| closed | Target page only | Off |
| prompt | Webstone natural JSON | Off |
| shell | Target page only | On, with network |
| both | Webstone natural JSON | On, with network |

With the shell enabled, the client may use curl or write code and skip the configured reader. Check the actual tool events before attributing a difference to page retrieval. The CLI prints per-question means, medians and nearest-rank P95 values for time and tokens.
