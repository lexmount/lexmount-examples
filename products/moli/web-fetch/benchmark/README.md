# Reproduce the Moli Web Fetch comparison on Web Extract

Both entry points use the same offline report. Switch between mean, P50 and P95, then select a category and question to compare actions and answers. Use [comparison.py](comparison.py) and the adjacent HTML, CSS and JS for new reports. Keep run-specific findings out of the template.

**English** · [简体中文](README.zh-CN.md)

Run the comparison from a terminal without an editor, existing chat or global agent configuration. Live runs consume model quota and read changing websites. For recorded results, use the offline bundle below.

## Compare readers on a supplied URL

Start with one question across all six methods. You need macOS or Linux, Node.js 18+, uv, Codex, Claude Code and Moli. Sign in to Codex with GPT-6.3 Astra and GPT-6 Luna access. Export an official OpenAI project key as `OPENAI_API_KEY` for Claude Code. Remove conflicting service URLs. The Claude adapter key is only shared with Codex search when you explicitly select `MOLI_SEARCH_PROVIDER=openai`. The recorded comparison selected OpenAI and made zero searches. The benchmark defaults to URL reads only. Everyday installs preserve native Codex search. A key alone never enables search. Set `MOLI_BINARY` if Moli is outside PATH.

```sh
./pages.sh 1 results/smoke
CLAUDE_JOBS=30 CODEX_JOBS=28 CHILD_JOBS=8 ./pages.sh 811 results/pages
```

The full run makes 4,866 measurements and can consume over 100 million tokens. Reduce concurrency to suit your quota. To resume, keep the versions, directory and question limit unchanged. To replay a saved `pages.zip` from another run, use the second command below. Neither replay launches a model.

```sh
OFFLINE=1 ./pages.sh 811 results/pages
uv run page_report.py --bundle ~/Downloads/pages.zip --out results/review
```

Open `report.html` for six results overall and by category. The subdirectories contain per-question verdicts, tool actions and raw answers. The process and child runs use the same assigned-URL prompt. Process runs use ephemeral Codex homes and include startup time. Child runs use a fresh thread per question and list the parent’s tokens separately. Both Codex modes disable the shell. The original run offered search on both sides and recorded zero searches. Claude Code uses its own page-only prompt. Each parent delegates once to the built-in web-fetch agent, which can use only WebFetch. Credit requires returned page content and, for Moli, a successful backend receipt. Compare replacements within each pair.

## Run only the Codex pair you need

For processes, use the same options as the full comparison.

```sh
uv run run.py --client codex --codex-control page --out results/process --limit 811 --jobs 28
uv run page_runs.py --client codex --raw results/process/page --out results/audited
```

For children, use the commands below. For the separate search endpoint, export `MOLI_SEARCH_PROVIDER=openai` and set `MOLI_OPENAI_API_KEY` to an official project key. To use Moli with DuckDuckGo instead, export `MOLI_SEARCH_PROVIDER=moli` before launching the benchmark. Opening a URL and finding text do not require a search key. Start with one question. The full run uses a separate directory.

```sh
uv run children.py --url-only --out results/page-smoke
uv run children.py --url-only --limit 811 --jobs 8 --out results/page
```

Each side gets the same URL, question, schema and instructions. Open only that URL, repeat reads or find text within the page as needed, and return null if the answer is unavailable. Shell access is disabled. The native side keeps live web access. The Moli Web Fetch side uses the installer's MCP server with one `web` tool for open and find. To match the original availability of search, opt into openai as described above.

The scorer records two outcomes. `matched` checks the submitted JSON against the pinned answers. `ok` also requires a positive line count from the native reader on a response without a known error or bot-check title or nonempty page text from Moli. The native trace exposes line counts rather than the full text. Neither signal proves that every field appears on the page. Automatic redirects inside a read are allowed. An explicit request for another URL, a search, a command, an unknown action, or a native find before the page was opened disqualifies that answer. A Moli find reads the URL itself. A native find without a URL is accepted only after opening the assigned page. Each question stays in the denominator on both sides. Only incomplete dispatches are retried.

To replay raw receipts or independently rescore the portable archive, run either command below. The archive contains prompts by reference to the pinned tasks, tool evidence, answers and usage. Keep the full session logs private.

```sh
uv run children.py --url-only --offline --limit 811 --out results/page
uv run url_only.py --bundle results/page/url-only.zip --out results/replay
```

Read `url-summary.csv` for overall and category results, `url-cases.csv` for individual decisions, and `url-pairs.json` for answers and ordered actions. `url-dispatch.json` lists parent tokens separately. Use a fresh directory when changing modes, prompts or population size. A live rerun can differ as pages and models change.

## Historical comparison with unrestricted research

Use macOS or Linux with Python 3.11+, uv, Node.js 18+, Moli, Claude Code and Codex on PATH. We tested Node.js 24.2.0, Moli 1.1.36, Claude Code 2.1.357 and Codex 0.172.0. Set `MOLI_BINARY` to an absolute path if needed. The reference machine lacked `pdftotext`.

Sign in to Codex with access to GPT-6.3 Astra and GPT-6 Luna. The runner copies the CLI authentication file when present into an owner-only temporary directory, keeping benchmark history out of the normal profile. Use a disposable test machine. Both Codex child methods can execute networked commands.

Supply an official OpenAI project key with GPT-6 Luna access through `OPENAI_API_KEY` for Claude Code. Remove conflicting provider URLs. The adapter checks the key prefix and endpoint settings before starting. Set `BENCH_PORT` if port 42781 is busy.

Run one question from this directory, then replay it without starting either client.

```sh
./six.sh 1 results/smoke
OFFLINE=1 ./six.sh 1 results/smoke
```

For the full set, use a separate directory. Run the same command again after interruption. Keep versions and the question limit fixed.

```sh
CLAUDE_JOBS=30 CODEX_JOBS=12 CHILD_JOBS=5 ./six.sh 811 results/full
```

| Pair | Execution | Built-in | Replacement |
| --- | --- | --- | --- |
| Codex process | One process per question, shell off | Live web | Moli Web Fetch |
| Codex child | Astra dispatcher, fresh Luna child, shell on | Live web | Moli Web Fetch |
| Claude Code | Built-in web-fetch agent, Luna in both roles | WebFetch | WebFetch with Moli Web Fetch |

The published six-method run used [the earlier search bridge](https://github.com/lexmount/lexmount-examples/tree/994bf01/moli-web-fetch) in both Codex replacement arms. Fresh runs use the single tool. Compare readers within each pair. The child prompt is Webstone’s natural JSON template. A child can choose curl even with Moli enabled. A zero-read answer stays in the denominator.

## Add the two child methods to a four-method run

With the original codex-pairs.json and claude-pairs.json in results/full, run only the new pair.

```sh
uv run children.py --out results/full/children --limit 811 --jobs 5
uv run children.py --out results/full/children --limit 811 --offline
uv run report.py --out results/full
```

Each worker reuses a private Codex App Server and dispatcher for up to three batches of four cases, then releases their history. Jobs apply per reader. Each task gets a fresh child with `fork_turns="none"`, GPT-6 Luna and low effort. The parent uses GPT-6.3 Astra with low effort. It can only spawn and wait. The controller matches the spawn call ID to the native thread and reads the child's final answer. The CLI may store the forwarded message in an opaque envelope, preventing byte-for-byte checks. Children share the temporary working tree within a worker.

Child time runs from turn start to completion. Child tokens include cached input once and any historical inner search usage. Dispatcher usage is the difference between successive cumulative parent receipts, reported separately. A failed dispatch retries the unfinished batch up to twice with a new parent. Retries without a complete receipt are excluded from recorded totals. Keep raw events private.

## Rebuild the tables without model access

Use the six.zip generated by the historical run.

```sh
uv run report.py --bundle results/full/six.zip --out results/rebuilt
```

The script verifies pinned input hashes, question order, unique sessions and scores. It produces report.html, summary.csv and cases.csv. Cache Python dependencies before disconnecting. The portable archive contains answers and URLs.

Each of the 434 page IDs maps to a Web Fetch 530 task. The eight families follow Webstone, splitting media by embedded content versus direct files. Counts are Web Extract questions. Means, medians and nearest-rank P95 include incorrect answers.

## Original four methods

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
- Codex gets a fresh, ephemeral process per question with GPT-6 Luna, low effort, no shell and no web call limit. The control uses live built-in web tools. The other arm uses the local MCP server. The search provider is selected when the client starts. A model that answers without opening the page retains a read count of zero.
- Claude Code uses its built-in `web-fetch` agent in **both** arms. `CLAUDE_CODE_WEB_FETCH_AGENT=1` enables that path. Only the replacement arm receives `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and the matching MCP registration. A valid run requires one distinct built-in agent, a WebFetch call and, in the replacement arm, a matching Moli tool log. The parent submits the final JSON.
- Seconds measure the whole client process. Claude's child duration and parent tokens are subsets of the totals. Codex input already includes cached tokens. For historical runs only, replay adds reported inner search tokens once. Do not add their duration to the elapsed time.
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
