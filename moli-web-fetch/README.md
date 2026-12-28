# Read web pages with Moli in Claude Code and Codex

**English** · [简体中文](README.zh-CN.md)

**Install** — Paste this into Claude Code or Codex.

> Use the attached moli-web-fetch.sh or the moli-web-fetch installer from https://github.com/lexmount/lexmount-examples to install Moli Web Fetch for my user across all projects in every installed Claude Code and Codex CLI, install missing dependencies including Node.js 18+ and Moli, run node ~/.moli-web/setup.mjs verify from my project in a fresh terminal, and show the new receipts and any launch paths left unchanged.

**Restore**

> Run node ~/.moli-web/setup.mjs uninstall to restore my previous settings, keep unrelated edits, check that the Moli hooks are gone, and tell me which clients to restart.

[Watch the 54-second demo](demo.mp4) · [Eight worked examples](#eight-worked-examples) · [Standalone installer](https://github.com/lexmount/lexmount-examples/releases/download/v0.1.0/moli-web-fetch.sh)

## Choose where it runs

On macOS or Linux, sign in to the clients you use. The standalone script needs Node.js 18+ and curl. It reuses Moli on your PATH or downloads the [official release](https://github.com/lexmount/moli/releases) into the installation directory. Set `MOLI_BINARY` for an existing executable.

| Scope | From this directory | With the standalone file |
| --- | --- | --- |
| Current user, all detected clients | `./install.sh` | `sh ~/Downloads/moli-web-fetch.sh` |
| Only Codex or only Claude Code | `./install.sh install --client codex` | `sh ~/Downloads/moli-web-fetch.sh install --client claude` |
| One project | Run the installer by absolute path from the project with `install --scope project` | `sh ~/Downloads/moli-web-fetch.sh install --scope project` |

For one project, start `./.moli-web/codex` or `./.moli-web/claude` explicitly. Use `./.moli-web/setup.mjs` in place of `~/.moli-web/setup.mjs` below and in the restore prompt. User settings stay untouched.

## Check a real call

Open a new terminal in the project you use. Restart Codex and reload VS Code. One command tests all configured CLIs. Each test sends a short model request to read example.com with a fresh ID. A missing or stale receipt fails the check.

```sh
node ~/.moli-web/setup.mjs verify
node ~/.moli-web/setup.mjs logs
```

To test just one client, append `codex` or `claude` to `verify`. Repeat in projects with their own client settings.

| Where you work | What activates Moli | If verification fails |
| --- | --- | --- |
| Codex | The installer sets `web_search = "disabled"` and registers the required Moli MCP server in the active Codex home. | Check `CODEX_HOME`, the active profile and the project’s `.codex/config.toml`. Remove conflicting overrides you own. Ask the administrator about managed restrictions. |
| Claude Code in Bash or Zsh | The PATH launcher passes both the environment variable and the MCP file at startup. | Check that `command -v claude` in a new terminal points to `~/.moli-web/shims/claude`. |
| Claude Code in VS Code | The default user profile launches the extension binary through `~/.moli-web/claude-vscode`. | Check `claudeCode.claudeProcessWrapper` in the active profile. Use the full path to the editor wrapper, reload the window and test inside the extension. |

Environment variables alone do not switch either client. On Claude Code 2.1.357, a user MCP connection and a variable in settings could leave WebFetch on the built-in reader. Codex verification reads the effective configuration for the current directory and fails if native web is still enabled, even if Moli is available. It checks the standard CLI launch. Explicit CLI flags and separate editor profiles need their own checks.

For an editor session, ask “Use WebFetch to read https://quotes.toscrape.com/js/ and give the first quote’s author.” Look for a fresh `Moli Web Fetch  OK` entry for the right client. The answer alone proves little. `status` shows configuration and the last call separately. `logs` shows up to 20 recent calls per client with UTC time, provider, action, outcome, tool latency and output length. The receipts omit URLs, keywords, page text and secrets. A failed read also leaves a receipt.

## Read one URL or search the web

For a page-specific question, try “Open this URL and use only what the page says. If the page does not answer the question, say so. Do not search or follow links.” For research, ask Codex to search as usual.

Codex uses one `web` tool. It opens a supplied URL directly. Both `open` and `find` use Moli, regardless of the search setting. No search key is needed for either action.

**No skill or plugin is required.** Scripts and other hosts that inherit PATH and invoke `claude` by name use the same launcher. If a host uses a fixed executable, set its Claude executable to the absolute path of `~/.moli-web/shims/claude`. Hosts that cannot change their bundled executable may bypass the integration. VS Code needs a separate adapter for its bundled CLI. The model still decides when to use a web tool.

By default, Moli reads DuckDuckGo results. No extra API key is needed. The integration never reads Codex login tokens. To opt into the separate OpenAI search endpoint, start Codex with a dedicated project key.

```sh
MOLI_OPENAI_API_KEY="$OPENAI_API_KEY" codex
```

Existing dedicated keys keep OpenAI search active. An explicit `MOLI_SEARCH_PROVIDER=moli` or `openai` takes precedence. A failed query never goes to a second provider automatically.

## Eight worked examples

[Download the interactive comparison](cases.html) and open it in a browser to switch between Codex process, Codex child and Claude Code. Each example shows the category average, the recorded calls, the output and the time and token costs for one question.

These cases highlight differences in answers or cost. Use the category figures to judge typical performance. Time includes failed attempts.

### Dynamic sites · The first review

Both readers opened the same page. Codex searched the returned text for `review` and returned a null field. Moli returned the review text in one read. This question finished faster with Moli, though mean time across the 116 dynamic questions rose 2.0% for Codex processes.

![Dynamic review extraction, question 227](cases/227.png)

### Access checks · The Division B event list

The original reader returned a 13-line challenge page. Moli retrieved the 23 events. That took longer. Across 173 access-check questions, Codex processes answered 114 more correctly and spent 31.4% more time per question.

![Science Olympiad event list, question 415](cases/415.png)

### Static sites · A Kubernetes reference page

Both readers got all three fields right. Moli used fewer tokens but took longer on this question. Across the category the pass rate rose by 7.1 percentage points for Codex processes, far less than on dynamic sites.

![ConfigMap fields and size limit, question 522](cases/522.png)

<details><summary>Popular sites · Four customer figures on DingTalk</summary>

![DingTalk homepage, question 460](cases/460.png)

</details>

<details><summary>Articles · Browser resume times in a technical post</summary>

![Memory page sizes and resume times, question 709](cases/709.png)

</details>

<details><summary>Documents · BERT model sizes in a PDF</summary>

![BERT paper with pdftotext unavailable, question 456](cases/456.png)

</details>

<details><summary>Media pages · File size in a Blender directory listing</summary>

![Blender archive size, question 582](cases/582.png)

</details>

<details><summary>Media files · An audio stream inside a WebM file</summary>

![Claude Code reading WebM audio properties, question 261](cases/261.png)

</details>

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

Across all 811 questions, mean time rose by 9.4% for Codex processes, 29.5% for Codex children and 33.9% for Claude Code. Mean token use fell by 29.2%, 23.9% and 13.3% respectively. Compare readers within a pair. All answers used GPT-6 Luna. Codex processes include startup time. Codex children exclude the GPT-6.3 Astra parent, whose usage is listed separately in the report. Claude Code includes both the parent and its built-in web-fetch agent. Tokens include cached input once. These figures cover completed cases on Moli 1.1.36. Live pages can change. The test host lacked Poppler. All nine document questions that passed only in the native Codex process arm required PDF reads. Install Poppler before using Moli with PDFs.

To distribute a standalone installer without repository access, run `node bundle.mjs > moli-web-fetch.sh` and share that file.

## How it works

**Claude Code** starts with `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and `--mcp-config` through a launcher on PATH. WebFetch requests Markdown from the local MCP server. Claude keeps its reader, pagination and WebSearch. The installer also sets the Claude process wrapper in VS Code’s default user settings if its user directory exists. Direct binary launches, other editors and custom profiles can bypass these hooks. The launch variable is undocumented and version-sensitive.

**Codex** lets you [configure web access](https://developers.openai.com/codex/config-reference/) as a whole. The installer disables the built-in web tool and registers the local MCP tool `moli.web` as required. A failed MCP startup stops the CLI. Clients must read the same `CODEX_HOME`. A project setting, command-line override or managed policy can change the effective configuration. Your current agent chooses an action each time. A research task can take several calls. The integration never launches another agent or model to search.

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
