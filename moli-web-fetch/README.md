# Read web pages with Moli in Claude Code and Codex

The built-in page readers do not run JavaScript, so pages that load their content with scripts can come back empty. This example reads them with [Moli](https://github.com/lexmount/moli), a headless browser on your computer. You ask questions as before.

## Install

You need Node.js 18 or newer and Claude Code or Codex on macOS or Linux.

```sh
git clone https://github.com/lexmount/lexmount-examples
cd lexmount-examples/moli-web-fetch
./install.sh
```

Open a new terminal and ask as usual, for example: `Read https://quotes.toscrape.com/js/ and list the authors.`

`./install.sh uninstall` restores your previous settings.

## What changes

| | Claude Code | Codex |
| --- | --- | --- |
| Replaced | How WebFetch gets a page and converts it to Markdown | The built-in web tool, which covers both reading and searching |
| Unchanged | The WebFetch tool, its reader model, paging and WebSearch | Everything else |
| How | `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and `--mcp-config` at launch | `web_search = "disabled"` and an MCP server in `config.toml` |

Claude Code accepts a replacement page reader only at launch, so the installer adds a small `claude` function to your shell. Desktop and editor sessions that do not start from that shell keep the built-in reader.

Codex has one setting for reading and searching together. After installation, searches use public search engines through Moli.

## Limits

- Pages are requested from your computer and your IP address. Private network addresses are blocked.
- If Moli cannot read a page, you get an error. There is no silent return to the built-in reader.
- PDFs need `pdftotext` (from Poppler).
- Search engines may ask for a bot check. The search tool then tries the next engine.
- The Claude Code variable is not in its public documentation and may change. Tested with Claude Code 2.1.357, Codex 0.172.0 and Moli 1.1.36.

## Test

```sh
node --test test/server.test.mjs
```
