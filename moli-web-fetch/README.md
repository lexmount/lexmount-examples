# Read web pages with Moli in Claude Code and Codex

[Moli](https://github.com/lexmount/moli) runs page scripts locally and returns Markdown. Try it on a page that only loads its content after JavaScript runs.

## Install

Use Node.js 18 or later on macOS or Linux. Sign in to the clients you use first. The installer configures both if both are on your PATH. It downloads Moli if needed. Set `MOLI_BINARY` to use an existing executable.

```sh
git clone https://github.com/lexmount/lexmount-examples
cd lexmount-examples/moli-web-fetch
./install.sh
```

Open a new terminal and ask as usual, for example, “Read https://quotes.toscrape.com/js/ and list the authors.”

Run `./install.sh status` in this directory. Look for a **new timestamp** and `Moli Web Fetch  OK`. The status file contains only the latest call's time, provider, outcome, duration and optional token count. It is shared between clients. A previous success does not confirm that a later question used Moli.

Run `./install.sh uninstall` and open a new terminal to restore the built-in tools.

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

The [Web Extract runner](benchmark/) compares native and Moli reads on both CLIs. It includes a one-question smoke test, an optional local OpenAI adapter for Claude Code, and offline scoring. You can run it without installing the shell integration.
