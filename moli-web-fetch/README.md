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

## What changed in Web Extract?

Each arm answered the same 811 questions using GPT-6 Luna. Process timings include client startup. The Codex child rows count the child turn alone. Tokens include cached input once and any extra Codex search calls.

| Client | Reader | Correct | Tokens per question (mean / P50 / P95) | Seconds per question (mean / P50 / P95) |
| --- | --- | ---: | ---: | ---: |
| Codex process | Built-in | 462 / 811 (57.0%) | 71,471 / 49,524 / 156,786 | 15.03 / 13.31 / 25.01 |
| Codex process | Moli | 623 / 811 (76.8%) | 55,374 / 42,466 / 123,073 | 18.18 / 14.72 / 34.66 |
| Codex child | Built-in | 555 / 811 (68.4%) | 65,061 / 43,830 / 176,527 | 13.94 / 10.55 / 33.26 |
| Codex child | Moli | 633 / 811 (78.1%) | 42,084 / 26,544 / 129,556 | 15.91 / 10.99 / 41.53 |
| Claude Code | Built-in | 406 / 811 (50.1%) | 23,149 / 16,132 / 48,791 | 8.99 / 7.93 / 16.41 |
| Claude Code | Moli | 608 / 811 (75.0%) | 20,077 / 15,928 / 46,262 | 12.05 / 10.47 / 23.66 |

Moli gained the most on dynamic and access-restricted sites. Both Codex process arms had shell access disabled to measure the web tools. With networked commands and the Webstone prompt, Codex children passed 555 questions with the built-in reader and 633 with Moli. Each question used a fresh Luna child. The GPT-6.3 Astra dispatcher consumed an additional 25,966,844 and 22,352,274 tokens respectively. Both Claude Code arms used the built-in web-fetch agent. These are saved results for Moli 1.1.36.

To distribute a standalone installer without repository access, run `node bundle.mjs > moli-web-fetch.sh` and share that file.

## How it works

**Claude Code** starts with `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and `--mcp-config` through a shell function in Bash or Zsh. WebFetch requests Markdown from the local MCP server. Claude keeps its reader, pagination and WebSearch. Editor and desktop sessions launched outside that shell keep their own settings. The launch variable is undocumented and version-sensitive.

**Codex** uses one switch for search, open and find. The installer sets `web_search = "disabled"` in the outer client and exposes two MCP tools.

- `web_fetch` runs `moli fetch --dump markdown`. Use `offset` or `find` for long pages. A short or incomplete page gets one retry with `--wait domstable`.
- `web_search` starts a separate, temporary `codex exec` with live OpenAI search enabled, user config ignored and shell access disabled. It returns links and snippets from a completed search event. It rejects mixed search and page-opening traces. There is no fallback to another search engine.

A search consumes an extra model turn and may take several seconds. Its token count is in the MCP result's `_meta.tokens`, separate from the outer turn. The inner client needs a working default Codex login. A custom provider in config.toml will not be inherited. Search terms go to OpenAI. Pages are fetched from your local network with private network access blocked by default.

## Limits

The model chooses when to call tools. Check the trace if it answers from memory. A successful tool call can still return incomplete text. PDF extraction needs Poppler's `pdftotext`. The server does not decode arbitrary binary files. This integration was exercised with Codex 0.172.0 and Moli 1.1.36. The Claude reader path was exercised separately with Claude Code 2.1.357.

## Tests

```sh
node --test test/*.mjs
```

## Reproduce the benchmark

The [Web Extract runner](benchmark/) compares six methods overall and across eight categories. It includes a one-question smoke test, an optional local OpenAI adapter for Claude Code, and offline scoring. You can run it without installing the shell integration.
