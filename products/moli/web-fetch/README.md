# Moli Web Fetch for Codex and Claude Code

**English** · [简体中文](README.zh-CN.md)

Can you see a review on a product page that your agent can’t find? Let Moli Web Fetch load the page locally and pass the text back to your agent.

On 811 questions with a supplied URL, Codex subagents went from **44.5% to 73.7%** passing with **23.9% fewer tokens** per question. Claude Code went from **48.6% to 73.9%** with **13.3% fewer tokens**. Mean time rose by 3.63 s and 3.06 s per question, respectively.

**One prompt for any agent that can run local commands.** Use the copy button at the top right of each block. Codex and Claude Code can replace their built-in readers. In WorkBuddy, Antigravity and other MCP clients, you may need to enable or select Moli.

**Install or update**

```text
Install or update Moli Web Fetch for my user. Keep my search settings. Requires Node.js 18+, curl and tar.
Use the current empty directory or a new temporary directory if it isn't empty. Run each line exactly as written in a separate shell call. No prefixes, chained commands or extra checks. Always run the second line, even on update.
curl -fsSL --retry 3 --connect-timeout 20 --max-time 120 https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh -o moli-web-fetch.sh
env -u MOLI_BINARY sh moli-web-fetch.sh
node ~/.moli-web/setup.mjs verify
Proceed only on success. If blocked, request approval for that exact command. Stop and identify any failed step. Report verification results and which clients to restart.
```

Each run gets the latest installer and reuses a current private Moli. To change how it downloads Moli, replace only the second command.

| When | Second command |
|---|---|
| Keep the archive across uninstalls | `env -u MOLI_BINARY sh moli-web-fetch.sh install --cache` |
| Skip the cache and download Moli again | `env -u MOLI_BINARY sh moli-web-fetch.sh install --redownload` |

Use `--cache` on the first download and again on reinstall. The installer checks the archive’s SHA-256 before reuse. You can delete `~/.cache/moli-web-fetch/` at any time.

**Restore previous settings**

```text
Uninstall Moli Web Fetch for my user by running
node ~/.moli-web/setup.mjs uninstall
Let the uninstaller restore my settings. Do not edit files by hand.
Report the result and which clients to restart, then stop.
Check the previous reader only in a fresh session after restart.
```

[Codex diagram](moli-web-fetch-codex.webp) · [Claude Code diagram](moli-web-fetch-claude.webp) · [Watch the 54-second demo](demo.mp4) · [Eight worked examples](#eight-worked-examples) · [Standalone installer](https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh)

## Which part of the request changes?

### Codex

The installer sets `web_search = "disabled"` and registers one required MCP server with a single tool, `moli.web`. Given a URL, `open` loads it locally and `find` locates a passage. By default, `search` sends keywords to OpenAI using your Codex login. All three actions run in the current session. The subagent benchmark below recorded zero searches across 811 questions with supplied URLs.

![Codex subagent with Moli Web Fetch, 44.5% to 73.7% passing with 23.9% fewer tokens per question](moli-web-fetch-codex.webp)

### Claude Code

The launcher passes `CLAUDE_CODE_WEBFETCH_MCP_TOOL='{"server":"moli","tool":"web_fetch"}'` and `--mcp-config`. The built-in web-fetch subagent still calls WebFetch. Moli Web Fetch loads the page and returns Markdown. WebSearch stays unchanged.

![Claude Code uses a launch variable to select Moli Web Fetch](moli-web-fetch-claude.webp)

## Choose where it runs

On macOS or Linux you can read a page without an agent account. The standalone script needs Node.js 18+, curl and tar. The installer downloads a private [Moli release](https://github.com/lexmount/moli/releases) to `~/.moli-web/bin/moli` or the project's `.moli-web/bin/moli`. The installer checks the archive against the release SHA-256. If GitHub limits version checks, a fresh install uses the release pinned in the installer. Updates keep the installed version. Other copies stay untouched. To manage your own version, set `MOLI_BINARY` to its absolute path when running the installer.

| Scope | From this directory | With the standalone file |
| --- | --- | --- |
| Current user, all detected clients | `./install.sh` | `sh ~/Downloads/moli-web-fetch.sh` |
| Only Codex or only Claude Code | `./install.sh install --client codex` | `sh ~/Downloads/moli-web-fetch.sh install --client claude` |
| One project | Run the installer by absolute path from the project with `install --scope project` | `sh ~/Downloads/moli-web-fetch.sh install --scope project` |

To update Moli Web Fetch, download the latest script again. Run it without arguments for a user install or with `install --scope project` in the original project. Leave `MOLI_SEARCH_PROVIDER` unset and omit `--client`. Updates check the private browser version and test a new release before replacing the old copy. Client choices and uninstall backups stay intact. Existing choices, including Moli and off, carry over. Legacy native mode moves to Codex login search unless search is disabled. Restart clients before verification.

For one project, use `./.moli-web/mcp.json` or start `./.moli-web/codex` or `./.moli-web/claude` explicitly. Use `./.moli-web/setup.mjs` in place of `~/.moli-web/setup.mjs` below and in the restore prompt. User settings stay untouched. If Codex cannot read your project settings, the launcher keeps only `open` and `find`. To enable search in that project, run `MOLI_SEARCH_PROVIDER=codex sh moli-web-fetch.sh install --scope project`.

## Codex search

| `MOLI_SEARCH_PROVIDER` | Keyword destination | Requires |
| --- | --- | --- |
| `codex` (new installs) | OpenAI’s Codex search endpoint | File-based ChatGPT login in Codex |
| `moli` | DuckDuckGo | No account |
| `openai` | OpenAI API or your HTTPS proxy | Project key with search access |
| `off` | No keyword requests | Only open and find remain |

Download the latest installer, run `MOLI_SEARCH_PROVIDER=codex sh moli-web-fetch.sh` and restart Codex. Substitute any value above. For project installs, append `install --scope project` in that project. Disabled search stays off by default. Existing Moli users can switch explicitly.

Only a `codex` search reads the access token and account ID from the [Codex login file](https://developers.openai.com/codex/auth/) (normally `~/.codex/auth.json`). The local MCP sends them only to the official Codex search endpoint. This alpha interface uses your account allowance. It takes keywords without chat history or a second model turn. Native cache settings do not carry over. For keychain-only accounts choose another provider. Renew expired logins in Codex. Search never falls back to another provider. Moli handles `open` and `find` independently.

### OpenAI API and proxies

For `openai`, set `OPENAI_API_KEY` and optionally `OPENAI_BASE_URL` (default `https://api.openai.com/v1`) in the environment that launches Codex. Lowercase names also work. Use the same case for both variables. To override these for Moli alone, use `MOLI_OPENAI_API_KEY` and optionally `MOLI_OPENAI_BASE_URL`. Dedicated settings take precedence as a pair. Inject keys through a secret manager.

For example, a proxy at `https://relay.example/v1` receives the key and keywords. It must support `POST /v1/alpha/search` and return text in `output`. A chat-only endpoint will fail. Run `node ~/.moli-web/setup.mjs logs` to check the provider.

## Claude Code search

Claude Code keeps its built-in `WebSearch`. No search variables are needed. Moli reads pages for `WebFetch`.

## Connect another agent

The installer writes `~/.moli-web/mcp.json`. The `moli` stdio MCP server offers one `web` tool with open and find by default. No specific agent, skill or plugin is required.

- If their user directories exist, the default installer registers the service in [WorkBuddy](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide) at `~/.workbuddy/mcp.json` and [Antigravity](https://antigravity.google/docs/mcp/) at `~/.gemini/config/mcp_config.json`. A conflicting server stops installation.
- For another host with a strict JSON `mcpServers` map, substitute its actual config path in the first command below. Use the second for a standalone configuration, or the third after installation if the host only runs shell commands.

```sh
sh moli-web-fetch.sh install --mcp-config "$HOME/.workbuddy/mcp.json"
sh moli-web-fetch.sh install --client mcp
node ~/.moli-web/setup.mjs fetch https://quotes.toscrape.com/js/
```

For long pages, pass the next character offset printed in the response, e.g. `node ~/.moli-web/setup.mjs fetch URL 20000`.

Set the host's reader to `moli.web` or disable competing built-in readers where supported. Without such controls both routes can remain available. The installer removes entries it manages. Remove manual imports separately.

**Check the host** after restarting it. Run `node ~/.moli-web/setup.mjs probe` and ask the host to open the entire printed URL with its usual web tool. Within ten minutes, run `node ~/.moli-web/setup.mjs proof ID` using the value after `moli_check=`. This checks the actual read. The `verify mcp` command checks registration and the service alone.

[Run the optional install, read and restore regression](regression/README.md)

**WorkBuddy** users can enable moli under Connectors → Custom connectors. In **Antigravity CLI**, check registration with `agy mcp list`. In either client, start a task, ask “Use the moli web tool to open this URL” and check the receipt.

## Check a real call

For Claude Code and Codex, restart the clients and open a new terminal in your project. One command tests both configured CLIs. Each test sends a short model request to read example.com with a fresh ID. A missing or stale receipt fails the check.

```sh
node ~/.moli-web/setup.mjs verify
node ~/.moli-web/setup.mjs logs
```

To test just one client, append `codex` or `claude` to `verify`. Repeat in projects with their own client settings.

| Where you work | What activates Moli Web Fetch | If verification fails |
| --- | --- | --- |
| Codex | Native web is disabled and the Moli MCP server is required. | Check CODEX_HOME, the active profile and project overrides. |
| Claude Code in Bash or Zsh | The PATH launcher passes both the environment variable and the MCP file at startup. | Check that `command -v claude` in a new terminal points to `~/.moli-web/shims/claude`. |
| Claude Code in VS Code | The default user profile launches the extension binary through `~/.moli-web/claude-vscode`. | Check `claudeCode.claudeProcessWrapper` in the active profile. Use the full path to the editor wrapper, reload the window and test inside the extension. |

Environment variables alone do not switch either client. On Claude Code 2.1.357, a user MCP connection and a variable in settings could leave WebFetch on the built-in reader. Codex verification reads the effective configuration for the current directory and checks that the Moli Web Fetch service is required. It checks the standard CLI launch. Explicit CLI flags and separate editor profiles need their own checks.

For an editor session, ask “Use WebFetch to read https://quotes.toscrape.com/js/ and give the first quote’s author.” Look for a fresh `Moli Web Fetch  OK` entry for the right client. The answer alone proves little. `status` shows configuration and the last call separately. `logs` shows up to 20 recent calls per client with UTC time, provider, action, outcome, tool latency and output length. The receipts omit URLs, keywords, page text and secrets. A failed read also leaves a receipt.

## Eight worked examples

[Download the interactive comparison](cases.html) and open it in a browser to switch between Codex subagents, Claude Code and Codex processes. Each example shows the category average, the recorded calls, the output and the time and token costs for one question.

These cases highlight differences in answers or cost. Use the category figures to judge typical performance. Time includes failed attempts.

### Dynamic sites · The first review

Both readers opened the same page. Codex searched the returned text for `review` and returned a null field. Moli Web Fetch returned the review text in one read. This question finished faster with Moli Web Fetch, though mean time across the 116 dynamic questions rose 2.0% for Codex processes.

![Dynamic review extraction, question 227](cases/227.png)

### Access checks · The Division B event list

The original reader returned a 13-line challenge page. Moli Web Fetch retrieved the 23 events. That took longer. Across 173 access-check questions, Codex processes answered 114 more correctly and spent 31.4% more time per question.

![Science Olympiad event list, question 415](cases/415.png)

### Static sites · A Kubernetes reference page

Both readers got all three fields right. Moli Web Fetch used fewer tokens but took longer on this question. Across the category the pass rate rose by 7.1 percentage points for Codex processes, far less than on dynamic sites.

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
| Codex subagent | Built-in | 361 / 811 (44.5%) | 36,197 / 29,219 / 60,948 | 12.33 / 9.62 / 23.08 |
| Codex subagent | Moli Web Fetch | 598 / 811 (73.7%) | 27,543 / 24,609 / 48,171 | 15.96 / 14.30 / 30.37 |
| Claude Code | Built-in | 394 / 811 (48.6%) | 23,149 / 16,132 / 48,791 | 8.99 / 7.93 / 16.41 |
| Claude Code | Moli Web Fetch | 599 / 811 (73.9%) | 20,077 / 15,928 / 46,262 | 12.05 / 10.47 / 23.66 |
| Codex process | Built-in | 364 / 811 (44.9%) | 40,181 / 38,244 / 62,998 | 19.59 / 17.85 / 30.50 |
| Codex process | Moli Web Fetch | 589 / 811 (72.6%) | 28,460 / 24,800 / 48,885 | 21.43 / 21.10 / 35.81 |

Mean time grew by 29.5% for Codex subagents, 33.9% for Claude Code and 9.4% for Codex processes. Mean token use fell by 23.9%, 13.3% and 29.2% respectively. Compare readers within a pair. All answers used GPT-6 Luna. Codex processes include startup time. Codex subagents exclude the GPT-6.3 Astra parent, whose usage is listed separately in the report. Claude Code includes both the parent and its built-in web-fetch agent. Tokens include cached input once. These figures cover completed cases on Moli 1.1.36. Live pages can change. For PDFs, install Poppler first. The benchmark ran without it, so these results understate what Moli Web Fetch can read with a PDF parser.

To distribute a standalone installer without repository access, run `node bundle.mjs > moli-web-fetch.sh` and share that file.

## How it works

**Claude Code** starts with `CLAUDE_CODE_WEBFETCH_MCP_TOOL` and `--mcp-config` through a launcher on PATH. WebFetch requests Markdown from the local MCP server. Claude keeps its reader, pagination and WebSearch. The installer also sets the Claude process wrapper in VS Code’s default user settings if its user directory exists. Direct binary launches, other editors and custom profiles can bypass these hooks. The launch variable is undocumented and version-sensitive.

**Codex** lets you [configure web access](https://developers.openai.com/codex/config-reference/) as a whole. The installer registers the local MCP tool `moli.web` as required. A failed MCP startup stops the CLI. Clients must read the same `CODEX_HOME`. A project setting, command-line override or managed policy can change the effective configuration. Your current agent chooses an action each time. A research task can take several calls. The integration never launches another agent or model to search.

| Action | Inputs | What happens |
| --- | --- | --- |
| `open` | URL, optional character offset | Moli Web Fetch returns Markdown. Short or incomplete pages get one retry after the DOM settles. |
| `find` | URL, phrase, optional offset | Moli Web Fetch returns the passage around the first match. Pages stay cached for 15 minutes within a server process. |
| `search` | Query | Codex login search by default. See the provider table above. |

[Codex 0.172.0 disables the native web tool](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/ext/web-search/src/extension.rs#L136-L138) before it attaches Codex credentials. Only the `codex` search mode reads the local login file.

## Limits

The model chooses when to call tools. Check the trace if it answers from memory. A successful tool call can still return incomplete text. PDF extraction needs Poppler's `pdftotext`. The server does not decode arbitrary binary files. This integration was exercised with Codex 0.172.0 and Moli 1.1.36. The Claude reader path was exercised separately with Claude Code 2.1.357.

## Tests

```sh
node --test test/*.mjs
```

## Reproduce the benchmark

The [Web Extract runner](benchmark/) compares six methods overall and across eight categories. It includes a one-question smoke test, an optional local OpenAI adapter for Claude Code, and offline scoring. You can run it without installing the shell integration.
