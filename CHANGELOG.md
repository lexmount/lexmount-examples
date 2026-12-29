# Lexmount Examples · Changelog · 版本记录

[Release guide · 发布指南](RELEASING.md)

## 0.8.1 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- If an agent adds a fragment such as `#Environment` to the verification URL, Moli Web Fetch now matches the read to its receipt. The receipt keeps the verification ID and omits the fragment.
- Agent 给验证网址加上 `#Environment` 等页内锚点时，Moli Web Fetch 也能识别本次读页。回执保留验证编号，不记录锚点。

## 0.8.0 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- The install and update prompt now uses separate commands that match Claude Code permissions. Use `install --cache` to keep a verified archive for reinstalls or `install --redownload` for a fresh download.
- 安装和更新提示词改为逐条执行，方便 Claude Code 按命令授权。用 `install --cache` 保留校验过的压缩包供重装，或用 `install --redownload` 重新下载。

## 0.7.4 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- Moli Web Fetch installs its own browser by default. Updates test the new browser before replacing the private copy. Uninstall leaves other applications' copies alone.
- Moli Web Fetch 默认安装独立的 Moli。更新前先验证新版能读网页，卸载时保留其他程序的 Moli。

## 0.7.3 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- A trailing `#` on the verification URL no longer causes a successful read to fail verification.
- Claude Code 在验证网址末尾加上 `#` 时，已成功读取的网页也能通过验证。

## 0.7.2 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- On macOS, the installer and verifier can now use the Codex CLI bundled with ChatGPT or Codex when the shell has no `codex` command. Verification also recognizes a read when the client adds a trailing `&` to the check URL.
- 在 macOS 上，即使终端找不到 `codex` 命令，安装器和验证程序也能使用 ChatGPT 或 Codex 应用自带的 CLI。客户端在验证网址末尾多加一个 `&` 时，验证程序也能识别本次回执。

## 0.7.1 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- Copy the same install, update and restore prompts into any agent with terminal access. Verification now asks Codex and Claude Code to read a page without naming a tool and checks for a fresh receipt.
- 能使用终端的 Agent 可复制同一套安装、更新和恢复提示词。验证时让 Codex 和 Claude Code 自行选择读页工具，并核对本次回执。

## 0.7.0 — 2026-12-29

### [Moli Web Fetch](products/moli/web-fetch/)

- New Codex installs use the local ChatGPT login for keyword searches unless search is disabled. Existing provider choices carry over. API key users can choose an HTTPS search proxy. A manual upgrade check covers Codex, Moli and Examples.
- 新装默认使用 Codex 的本机 ChatGPT 登录搜索，保留禁搜设置和已有选择。项目密钥模式支持 HTTPS 中转站。新增 Codex、Moli 和 Examples 跨版本手动回归。

## 0.6.0 — 2026-12-28

### [Moli Web Fetch](products/moli/web-fetch/)

- Codex users can opt into keyword search with their existing ChatGPT login (beta). Moli remains the default. No additional binaries are needed.
- Codex 用户可选择沿用本机 ChatGPT 登录进行关键词搜索（Beta）。默认仍由 Moli 搜索，无需下载额外程序。

## 0.5.0 — 2026-12-28

### [Moli Web Fetch](products/moli/web-fetch/)

- Moli searches DuckDuckGo by default. With an OpenAI project key you can route just keyword searches to OpenAI. The report now shows pass rates without bars and includes per-query data for four agent configurations.
- Moli 默认用 DuckDuckGo 搜索。配置 OpenAI 项目密钥后，可单独切换关键词搜索。报告去掉了通过率进度条，并提供四组逐题数据。

## 0.4.0 — 2026-12-28

- Codex now disables native web. The `moli.web` tool opens URLs, finds text and searches DuckDuckGo without an extra model or API key. Updates migrate the previous native and OpenAI modes. Use `off` for URL-only access.
- Codex 改用 `moli.web`，关闭原生网页工具。Moli 负责打开网页、页内查找和通过 DuckDuckGo 搜索。升级会迁移旧版的原生搜索和独立 OpenAI 搜索模式。仅需读页时可选 `off`。

## 0.3.3 — 2026-12-28

- Run the latest installer again to update Moli Web Fetch while keeping the same clients and search settings.
- 再次运行最新版安装脚本即可更新 Moli Web Fetch，保留已接入的客户端和搜索设置。

## 0.3.2 — 2026-12-28

- Moli Web Fetch now has the same name in setup, MCP clients and reports. The guide links directly to both diagrams and the demo covers all six results.
- 安装器、MCP 客户端和报告统一显示 Moli Web Fetch。指南增加两张原理图的独立入口，演示视频更新为六组结果。

## 0.3.1 — 2026-12-28

- Register Moli in empty MCP profiles and restore the original file on removal. Codex setup and status now report the installed search mode.
- 支持在空白 MCP 配置中注册 Moli，卸载时恢复原文件。Codex 安装和状态提示会显示实际配置的搜索方式。

## 0.3.0 — 2026-12-28

- Browse examples by product. The local reader now lives in `products/moli/web-fetch/`. The standalone installer keeps its filename.
- Codex keeps its own search settings by default. Reinstall to switch from 0.2.0. WorkBuddy and Antigravity have an optional live check.
- 案例按产品分类。Moli 读网页的案例移至 `products/moli/web-fetch/`，独立安装包名称不变。
- Codex 默认保留原搜索设置。0.2.0 用户重新安装即可切换。新增 WorkBuddy 和 Antigravity 按需实测步骤。

## 0.2.0 — 2026-12-28

- Read pages from a shell or any stdio MCP client. Register Moli in an existing host configuration and verify individual calls with a fresh URL.
- Run the full install, read, uninstall and recovery check on demand.

无需指定 Agent 即可读网页。支持注册到已有的 MCP 配置，通过一次性网址核对调用。新增可单独运行的安装与恢复回归。

## 0.1.0 — 2026-12-28

- Use the Claude launcher across PATH-based hosts and search from Codex without an extra key.
- Install Moli Web Fetch for Claude Code and Codex, verify a real call, inspect receipts and restore previous settings.
- Compare six methods on 811 questions with supplied URLs with eight interactive examples, a video and reproducible benchmark scripts.
- Build a standalone installer and an offline example archive with SHA-256 checksums.

Claude Code 支持继承 PATH 的宿主，Codex 默认搜索无需额外密钥。支持在 Claude Code 和 Codex 中接入 Moli Web Fetch、验证真实调用、查看回执并恢复配置。提供 811 题六组评测脚本、八类交互案例和视频。可在本地构建独立安装脚本和离线示例包，并校验文件。
