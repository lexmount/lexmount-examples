# Moli Web Fetch · Install and restore · 安装与恢复回归

Run from this directory on macOS or Linux with Python 3.11+, Node.js 18+, curl and internet access. This is a manual check. Neither `make check` nor CI runs it.

在 macOS 或 Linux 上准备 Python 3.11+、Node.js 18+、curl 和网络连接，在本目录按需执行。日常测试和 CI 都不会运行这套流程。

## Run the published prompts · 用正式提示词从零安装

```sh
python3 prompts.py codex --lang en --rounds 3 --log-dir .
python3 prompts.py claude --lang zh --rounds 3 --log-dir .
python3 prompts.py claude --cache --redownload
python3 diagnostics_check.py
```

Use a disposable login with permission to run local commands. Codex needs file login. Claude Code needs an API key in the environment or its model settings. Each run uses model credits and a temporary home. The agent receives the README prompts and downloads the public release itself. The test checks a new URL after installation and update, then checks the original settings and native reader after removal. A temporary home isolates configuration but does not sandbox a process.

请使用可执行本机命令的测试账号。Codex 需要文件登录，Claude Code 需要通过环境变量或模型设置提供 API Key。每次运行会消耗模型额度。两个客户端各用独立的临时用户目录，按 README 提示词自行下载线上发行版。安装和更新后分别用新网址验证回执，卸载后核对原配置和原生读页。临时目录只隔离配置，不限制进程访问权限。

Before installation and after removal, the test checks the native reader. Only these two Claude Code calls limit built-in tools to WebFetch. After installation and update, a new session gets a URL and a question without a tool name. Each answer needs a matching Moli Web Fetch receipt.

安装前和卸载后各检查一次原生读页。只有这两次检查会把 Claude Code 的内置工具限定为 WebFetch。安装和更新后分别开启新会话，只给网址和问题，不指定工具。每次都要答对，并拿到对应的 Moli Web Fetch 回执。

Each round starts clean. A failed round still counts even if the next passes. `--cache` adds an uninstall and a fresh install from the verified archive. `--redownload` forces a download on the update step. Run `diagnostics_check.py` to test failure reporting offline.

The command prints a private diagnostics directory. Keep its JSONL files when reporting a failure. They record tool outcomes, permission denials, download errors, file changes and receipt IDs, without raw commands or model output. A client can exit successfully even if a command was denied.

每轮都从空目录开始，后续成功不会抵消之前的失败。`--cache` 会额外验证卸载后能否用缓存重装，`--redownload` 在更新时强制重新下载。离线检查故障分类可运行 `diagnostics_check.py`。

命令会打印诊断目录。反馈问题时请保留其中的 JSONL 文件。日志记录命令结果、权限拒绝、下载错误、文件变化及回执编号，不保存命令原文或模型输出。即使客户端正常退出，也要检查每一步是否执行成功。

## Standalone · 无需模型账号

```sh
python3 lifecycle.py
```

The script builds the standalone installer and creates a temporary home. It uses the official Moli download unless you set `MOLI_BINARY` to an absolute executable path. An independent stdio client discovers the web tool, opens a page and checks its receipt. The script also reads a JavaScript page, tests conflicting entries and compares configuration after removal. The WorkBuddy and Antigravity checks cover their JSON files. They do not launch either application.

脚本打包安装器，在临时用户目录中运行。默认下载 Moli，也可将 `MOLI_BINARY` 设为已有程序的绝对路径。独立客户端通过标准输入输出发现工具、打开网页并核对回执。脚本还会读取动态网页，检查同名服务冲突、重复安装、卸载恢复以及后来添加的服务是否保留。WorkBuddy 和 Antigravity 仅验证配置文件，未启动桌面应用。

## Live agents · 真实客户端

```sh
python3 lifecycle.py --clients claude codex
```

Pass a single name to test just one client. Each selected CLI makes live requests before installation, after installation, after an in-place update and after removal. Allow for model charges. Codex needs a working sign-in with a file-backed auth record. The script copies that record into the private temporary home. Claude Code needs authentication available in the environment, such as `ANTHROPIC_API_KEY`. Shell startup files and existing client settings are not imported. Use a disposable account when possible.

也可只指定一个客户端。脚本在安装前、安装后、原地更新后和卸载后分别读页。每个客户端都会消耗模型额度。Codex 需已登录且本地有 auth.json，脚本只把该登录文件复制到临时用户目录。Claude Code 需通过环境提供认证，例如 `ANTHROPIC_API_KEY`。请优先使用测试账号。

The Codex test requests keyword search, opening a result and finding text on that page without naming a provider. It checks that the same MCP tool completed all three actions and fails on any native web event. This live test is separate from the assigned-URL benchmark.

Codex 回归会要求按关键词搜索、打开结果并查找原文，提示词不指定工具名。三步都要由 `moli.web` 完成，出现任何原生网页调用即失败。此项单独运行，不计入指定网址评测。

Both native reads must return the first quote author from the same page. With Moli Web Fetch installed, each CLI must leave a new matching receipt. A missing receipt, a failed read or an unexpected setting after uninstall fails the run. The temporary home is removed on exit.

安装前、卸载后，原生工具都必须打开同一网页并读出第一条引文的作者。接入期间，每个客户端必须留下匹配本次请求的新回执。回执缺失、读取失败、配置未恢复都会报错。脚本退出时清理临时用户目录。

## WorkBuddy / Antigravity

Use the [user install](../README.md) in a clean test account. Sign in and enable the connector. Run each command separately. The CLI uses your active plan. WorkBuddy needs a new desktop task. Each check requires a fresh matching read within ten minutes. A failed natural check with a passing explicit check means the host can use Moli but chose a different route or skipped the read.

在干净的测试账号下按[用户安装说明](../README.zh-CN.md)接入，登录并启用连接器。逐条执行，客户端会使用当前账号的额度。WorkBuddy 需要手动新建任务。每次都要在十分钟内拿到匹配回执。若指定工具通过，普通提问失败，说明 Moli 可用，但这次没有通过它读到指定页面。

```sh
python3 host.py workbuddy
python3 host.py workbuddy --natural
python3 host.py antigravity
python3 host.py antigravity --natural
```

Run `node ~/.moli-web/setup.mjs uninstall` in the test account. Restart the client and confirm the connector is gone and its original reader works again.

最后在测试账号卸载并重启客户端，确认连接器已移除，原有网页工具恢复可用。

## Version upgrades · 跨版本升级

Run manually when Codex, Moli or Lexmount Examples changes. Use verified local executables for your platform and a previous standalone installer. Keep both Moli distributions intact. Run from this directory with Python 3.11+.

Codex、Moli 或 Lexmount Examples 换版时，在本目录手动运行。准备已核验的上一版安装脚本和两套对应系统的可执行文件，保留 Moli 的完整目录。使用 Python 3.11 或更新版本。

```sh
python3 versions.py --previous /old/moli-web-fetch.sh \
  --codex /old/codex /new/codex --moli /old/moli /new/moli
```

In a temporary home the script upgrades Codex, then Moli at the same path, then the installer from this checkout. It reads the Kubernetes ConfigMap limit through the MCP registered in Codex after each change. It checks the previous search choice, reinstalls with current defaults, updates again and verifies both removals. No login or model call is needed.

脚本使用临时用户目录，依次原位升级 Codex 和 Moli，再用当前仓库的安装器更新。每次变化后都通过 Codex 注册的 MCP 读取 Kubernetes 文档中的 ConfigMap 容量限制。脚本检查原有搜索选择是否保留，卸载后按新默认值重装、再次更新，并检查两次卸载是否还原原配置。无需账号，不调用模型。
