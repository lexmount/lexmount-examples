# Read web pages with Moli in Claude Code and Codex

Use [Moli](https://github.com/lexmount/moli) when a site needs JavaScript before it shows the content you want.

## Switch readers

[Watch the 54-second demo](demo.mp4) · [Open the full comparison](https://yours.lexmount.cn/artifact-site/s/Z6SAFdm1cU9t) (internal)

On macOS or Linux, install Node.js 18+ and sign in to the clients you use. From this directory, run `./install.sh`. Alternatively, download the standalone script from the use case and run `sh ~/Downloads/moli-web-fetch.sh`. It configures both clients if present and downloads Moli if needed. Set `MOLI_BINARY` to use a local executable.

Open a new terminal. Ask “Read https://quotes.toscrape.com/js/ and give the first quote’s author.” Expect **Albert Einstein**. Check the timestamp and `Moli Web Fetch  OK` for your client.

```sh
node ~/.moli-web/setup.mjs status
```

To restore the built-in tools, run `node ~/.moli-web/setup.mjs uninstall` and open a new terminal.

## Read one URL or search the web

For a page-specific question, try “Open this URL and use only what the page says. If the page does not answer the question, say so. Do not search or follow links.” For research, ask Codex to search as usual.

Codex uses one `web` tool. It opens a supplied URL directly. Both `open` and `find` use Moli, regardless of the search setting. No search key is needed for either action.

To search, choose one command in the terminal that starts Codex. The first uses an official OpenAI project key already in your environment. The second uses Moli to read DuckDuckGo results.

```sh
MOLI_OPENAI_API_KEY="$OPENAI_API_KEY" codex
MOLI_SEARCH_PROVIDER=moli codex
```

The default provider is `openai`. To make your choice persistent, set the corresponding variable in your shell environment. The installer saves only variable names. If search fails, Codex gets an error. A query never moves to a different provider automatically.

## What changed in Web Extract?

Each method answered the same 811 questions. A pass required the expected JSON and evidence of reading the assigned page. No search or shell calls were observed. The [benchmark](benchmark/README.md#compare-readers-on-a-supplied-url) reproduces all six methods and breaks the results down by page type.

| Client | Reader | Correct | Tokens per question (mean / P50 / P95) | Seconds per question (mean / P50 / P95) |
| --- | --- | ---: | ---: | ---: |
| Codex process | Built-in | 364 / 811 (44.9%) | 40,181 / 38,244 / 62,998 | 19.59 / 17.85 / 30.50 |
| Codex process | Moli | 589 / 811 (72.6%) | 28,460 / 24,800 / 48,885 | 21.43 / 21.10 / 35.81 |
| Codex child | Built-in | 361 / 811 (44.5%) | 36,197 / 29,219 / 60,948 | 12.33 / 9.62 / 23.08 |
| Codex child | Moli | 598 / 811 (73.7%) | 27,543 / 24,609 / 48,171 | 15.96 / 14.30 / 30.37 |
| Claude Code | Built-in | 394 / 811 (48.6%) | 23,149 / 16,132 / 48,791 | 8.99 / 7.93 / 16.41 |
| Claude Code | Moli | 599 / 811 (73.9%) | 20,077 / 15,928 / 46,262 | 12.05 / 10.47 / 23.66 |

Compare readers within a pair. All answers used GPT-6 Luna. Codex processes include startup time. Codex children exclude the GPT-6.3 Astra parent, whose usage is listed separately in the report. Claude Code includes both the parent and its built-in web-fetch agent. Tokens include cached input once. These figures cover completed cases on Moli 1.1.36. Live pages can change. The test host lacked Poppler. All nine document questions that passed only in the native Codex process arm required PDF reads. Install Poppler before using Moli with PDFs.

To distribute a standalone installer without repository access, run `node bundle.mjs > moli-web-fetch.sh` and share that file.

## How it works

**Claude Code** starts with `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and `--mcp-config` through a shell function in Bash or Zsh. WebFetch requests Markdown from the local MCP server. Claude keeps its reader, pagination and WebSearch. Editor and desktop sessions launched outside that shell keep their own settings. The launch variable is undocumented and version-sensitive.

**Codex** lets you [configure web access](https://developers.openai.com/codex/config-reference/) as a whole. The installer disables the built-in web tool and registers the local MCP tool `moli.web`. Your current agent chooses an action each time. A research task can take several calls. The integration never launches another agent or model to search.

| Action | Inputs | What happens |
| --- | --- | --- |
| `open` | URL, optional character offset | Moli returns Markdown. Short or incomplete pages get one retry after the DOM settles. |
| `find` | URL, phrase, optional offset | Moli returns the passage around the first match. Pages stay cached for 15 minutes within a server process. |
| `search` | Query | OpenAI returns search results, or Moli reads DuckDuckGo when selected. |

OpenAI mode posts keywords to the [standalone endpoint used by Codex 0.172.0](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/codex-api/src/endpoint/search.rs). The request includes the required model identifier `gpt-6-luna` and omits conversation history. This alpha endpoint may change or be unavailable to some projects. It requires a separate project key. A Codex sign-in alone does not authorize it. Tool results use context in the current model. Search service charges may apply. Moli mode sends keywords to DuckDuckGo, which may throttle or block requests. Both modes fetch pages from the local network with private destinations blocked by default.

## Limits

The model chooses when to call tools. Check the trace if it answers from memory. A successful tool call can still return incomplete text. PDF extraction needs Poppler's `pdftotext`. The server does not decode arbitrary binary files. This integration was exercised with Codex 0.172.0 and Moli 1.1.36. The Claude reader path was exercised separately with Claude Code 2.1.357.

## Tests

```sh
node --test test/*.mjs
```

## Reproduce the benchmark

The [Web Extract runner](benchmark/) compares six methods overall and across eight categories. It includes a one-question smoke test, an optional local OpenAI adapter for Claude Code, and offline scoring. You can run it without installing the shell integration.
