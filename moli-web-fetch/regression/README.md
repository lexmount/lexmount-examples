# Install and restore · 安装与恢复回归

Run from this directory on macOS or Linux with Python 3.11+, Node.js 18+, curl and internet access. This is a manual check. Neither `make check` nor CI runs it.

在 macOS 或 Linux 上准备 Python 3.11+、Node.js 18+、curl 和网络连接，在本目录按需执行。日常测试和 CI 都不会运行这套流程。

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

Pass a single name to test just one client. Each selected CLI makes live requests before installation, after installation and after removal. Allow for model charges. Codex needs a working sign-in with a file-backed auth record. The script copies that record into the private temporary home. Claude Code needs authentication available in the environment, such as `ANTHROPIC_API_KEY`. Shell startup files and existing client settings are not imported. Use a disposable account when possible.

也可只指定一个客户端。每个客户端都会消耗模型额度。Codex 需已登录且本地有 auth.json，脚本只把该登录文件复制到临时用户目录。Claude Code 需通过环境提供认证，例如 `ANTHROPIC_API_KEY`。请优先使用测试账号。

Both native reads must return the first quote author from the same page. With Moli installed, each CLI must leave a new matching receipt. A missing receipt, a failed read or an unexpected setting after uninstall fails the run. The temporary home is removed on exit.

安装前、卸载后，原生工具都必须打开同一网页并读出第一条引文的作者。接入期间，每个客户端必须留下匹配本次请求的新回执。回执缺失、读取失败、配置未恢复都会报错。脚本退出时清理临时用户目录。
