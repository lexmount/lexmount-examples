# 用 Moli Web Fetch 替换 Codex 和 Claude Code 的网页读取工具

[English](README.md) · **简体中文**

给 Agent 一个商品链接，它却找不到页面上明明可见的评论？用 Moli Web Fetch 在本地加载网页，再让 Agent 从页面里找答案。

811 道指定网址的题目，换用 Moli Web Fetch 后，Codex 子代理通过率从 **44.5% 升至 73.7%**，平均每题少用 **23.9%** 的 token。Claude Code 从 **48.6% 升至 73.9%**，少用 **13.3%**。代价是平均每题分别多花 3.63 秒和 3.06 秒。

**一套提示词，适用于不同 Agent。** 点击右上角的复制按钮，粘贴给能在本机执行命令的 Agent。Codex 和 Claude Code 可替换原生读取工具。WorkBuddy、Antigravity 和其他 MCP 客户端可接入 Moli，可能还需在客户端中启用或指定它。

**安装或更新**

```text
请为当前用户安装或更新 Moli Web Fetch，保留已有搜索设置。需要 Node.js 18+、curl 和 tar。
使用当前空目录（非空时另建临时目录）。逐行原样执行以下三条命令，每条单独调用一次终端。不要合并、加前缀或另行检查。即使已安装也执行第二条。
curl -fsSL --retry 3 --connect-timeout 20 --max-time 120 https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh -o moli-web-fetch.sh
env -u MOLI_BINARY sh moli-web-fetch.sh
node ~/.moli-web/setup.mjs verify
上一步成功才执行下一步。需要授权时申请原命令的权限。失败时报告哪一步出错并停止。成功后告知验证结果和需要重启的客户端。
```

每次都下载最新接入脚本，已安装的 Moli 默认按版本复用。需要改变下载方式时，只改第二条命令。

| 场景 | 第二条命令 |
|---|---|
| 反复安装，卸载后保留压缩包 | `env -u MOLI_BINARY sh moli-web-fetch.sh install --cache` |
| 跳过缓存，重新下载 Moli | `env -u MOLI_BINARY sh moli-web-fetch.sh install --redownload` |

首次下载时加 `--cache`，重装时也加上它。缓存位于 `~/.cache/moli-web-fetch/`，每次复用前校验 SHA-256。可随时删除。

**恢复原设置**

```text
请卸载当前用户的 Moli Web Fetch，运行
node ~/.moli-web/setup.mjs uninstall
让卸载程序恢复原设置，不要手动修改文件。
报告执行结果和需要重启的客户端后就结束。
只在重启后的新会话里验证原来的网页读取功能。
```

[Codex 替换图](moli-web-fetch-codex.webp) · [Claude Code 替换图](moli-web-fetch-claude.webp) · [下载安装脚本](https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh) · [54 秒视频](demo.mp4) · [八类网页实测](#八类网页实测) · [六组结果](#六组结果) · [复现评测](benchmark/README.zh-CN.md)

## Moli Web Fetch 接手了哪一步？

### Codex

安装器将 `web_search` 设为 `"disabled"`，在 Codex 中注册一个必需的 MCP 工具 `moli.web`。给了网址就用 `open` 打开，用 `find` 查找原文。需要找网址时，默认由 `search` 用你的 Codex 登录向 OpenAI 查询关键词。三个动作都在当前会话中调用。图下方的子代理数据来自 811 道指定网址的题目，搜索调用为零。

![Codex 子代理用 Moli Web Fetch 打开和查找，811 题通过率从 44.5% 升至 73.7%，平均每题少用 23.9% 的 token](moli-web-fetch-codex.webp)

### Claude Code

内置 web-fetch 子代理继续调用 WebFetch。启动器传入 `CLAUDE_CODE_WEBFETCH_MCP_TOOL='{"server":"moli","tool":"web_fetch"}'` 和 `--mcp-config`。Moli Web Fetch 负责加载网页并返回 Markdown，WebSearch 保持原样。

![Claude Code 通过启动变量接入 Moli Web Fetch](moli-web-fetch-claude.webp)

## 选择安装范围

macOS 和 Linux 用户需要 Node.js 18+、curl 和 tar。直接读网页无需模型账号。默认从[官方发行版](https://github.com/lexmount/moli/releases)下载独立副本，保存在 `~/.moli-web/bin/moli`。项目模式装在项目的 `.moli-web/bin/moli`。安装器会校验压缩包的 SHA-256。若 GitHub 限制版本查询，首次安装使用安装器指定的版本，更新时保留已有版本。其他程序的 Moli 不受影响。如需自行管理版本，可在运行安装器时将 `MOLI_BINARY` 设为指定程序的绝对路径。

| 范围 | 在本目录执行 | 用独立脚本 |
| --- | --- | --- |
| 当前用户的所有项目 | `./install.sh` | `sh ~/Downloads/moli-web-fetch.sh` |
| 只装一个客户端 | `./install.sh install --client codex` | `sh ~/Downloads/moli-web-fetch.sh install --client claude` |
| 仅当前项目 | 在目标目录用安装器绝对路径加 `install --scope project` | `sh ~/Downloads/moli-web-fetch.sh install --scope project` |

再次运行最新版脚本即可更新 Moli Web Fetch。全局更新不带参数，项目更新在原项目目录加 `install --scope project`。更新时不设置 `MOLI_SEARCH_PROVIDER`，也不传 `--client`。更新时检查独立副本的版本，新版本通过读页验证后才替换旧副本。保留客户端选择和卸载备份。更新保留已有选择，包括 Moli 和禁搜。旧版 `native` 模式迁移到 Codex 登录搜索，禁搜设置优先。重启客户端后再验证。

项目模式可直接使用 `./.moli-web/mcp.json`。若使用两个示例客户端，请通过 `./.moli-web/claude` 或 `./.moli-web/codex` 启动。验证和恢复时也要把命令中的 `~/.moli-web/` 换成 `./.moli-web/`。如果 Codex 读不到项目配置，启动器只启用 `open` 和 `find`。要在该项目中开启搜索，请运行 `MOLI_SEARCH_PROVIDER=codex sh moli-web-fetch.sh install --scope project`。

## Codex 搜索

| `MOLI_SEARCH_PROVIDER` | 关键词发往哪里 | 需要什么 |
| --- | --- | --- |
| `codex`（新装默认） | OpenAI 的 Codex 搜索接口 | Codex 的 ChatGPT 文件登录 |
| `moli` | DuckDuckGo | 无需账号 |
| `openai` | OpenAI API 或指定的 HTTPS 中转站 | 有搜索权限的项目密钥 |
| `off` | 不发送关键词 | 仅保留打开和页内查找 |

下载最新版脚本，在下载目录运行 `MOLI_SEARCH_PROVIDER=codex sh moli-web-fetch.sh`，然后重启 Codex。把 `codex` 换成表中其他值即可切换。项目安装在原项目目录运行，追加 `install --scope project`。原来已禁搜的配置默认保持关闭。旧版已选 Moli 的用户需显式切换一次。

仅在 `codex` 模式搜索时，本机 MCP 读取 [Codex 登录文件](https://developers.openai.com/codex/auth/)（默认 `~/.codex/auth.json`）中的访问令牌和账号 ID，只发给官方 Codex 搜索接口。接口仍处于 alpha 阶段，使用账号额度。它接收关键词，不带会话历史，不另启模型，也不复刻原生缓存策略。仅用钥匙串登录时请选择其他模式。登录过期请在 Codex 重新登录。搜索失败不自动换服务，`open` 和 `find` 仍由 Moli 处理。

### OpenAI API 与中转站

选择 `openai` 后，在启动 Codex 的环境里设置 `OPENAI_API_KEY`，可选 `OPENAI_BASE_URL`（默认 `https://api.openai.com/v1`）。也支持小写的 `openai_api_key` 和 `openai_base_url`，请勿混用大小写。若只想给 Moli 配置，改用 `MOLI_OPENAI_API_KEY` 和可选的 `MOLI_OPENAI_BASE_URL`。专用设置优先，两组不混用。请用密钥管理器注入密钥。

例如地址为 `https://relay.example/v1` 时，中转站会收到密钥与关键词，必须支持 `POST /v1/alpha/search` 并返回 `output` 文本。只支持聊天接口的服务无法搜索。切换后运行 `node ~/.moli-web/setup.mjs logs` 核对搜索来源。

## Claude Code 搜索

继续使用内置 `WebSearch`，无需设置上述变量。只有 `WebFetch` 的网页读取交给 Moli。

## 接入其他 Agent

安装器会生成 `~/.moli-web/mcp.json`，其中的 `moli` 服务通过标准输入输出提供一个 `web` 工具，默认支持打开和页内查找。不需要 Skill、插件、Claude Code 或 Codex。

- 默认安装会检查 [WorkBuddy](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide) 的 `~/.workbuddy/` 和 [Antigravity](https://antigravity.google/docs/mcp/) 的 `~/.gemini/config/`。已有目录时分别注册到 `mcp.json` 和 `mcp_config.json`。若有同名服务，安装器会停止并保留原配置。
- 其他采用 `mcpServers` 的宿主，可用下方第一条命令指定实际的严格 JSON 配置路径。只需要生成配置时用第二条。不支持 MCP 但能运行命令的工具可直接用第三条。三种方式任选其一。

```sh
sh moli-web-fetch.sh install --mcp-config "$HOME/.workbuddy/mcp.json"
sh moli-web-fetch.sh install --client mcp
node ~/.moli-web/setup.mjs fetch https://quotes.toscrape.com/js/
```

长网页按段返回。下一段的起点见返回内容，例如 `node ~/.moli-web/setup.mjs fetch 网址 20000`。

若宿主允许管理工具，请将网页读取指定为 `moli.web`，或关闭与它竞争的原生读取工具。WorkBuddy 可从[工具管控](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Permission-Modes)检查。宿主不提供控制项时，Moli Web Fetch 和原版可能同时可用。手动导入的配置需从宿主移除，安装器写入的条目会自动恢复。

**验证宿主**　重启宿主，运行 `node ~/.moli-web/setup.mjs probe`，让它用日常网页工具读取输出的完整网址，保留查询参数。十分钟内运行 `node ~/.moli-web/setup.mjs proof 编号`，编号取网址中 `moli_check=` 后面的值。只有这次成功读页才能通过。`verify mcp` 只检查注册配置和服务。

[按需运行安装、读取和卸载回归](regression/README.md)

**WorkBuddy**　在「专家·技能·连接器 → 连接器 → 自定义连接器」中核对并启用 moli。**Antigravity CLI** 用 `agy mcp list` 检查注册。两个客户端都可新建任务，指定「用 moli 的 web 打开这个网址」，再核对回执。

## 确认这次读网页用了 Moli Web Fetch

若使用 Claude Code 或 Codex，重启客户端，在实际项目的新终端执行下面两条命令。每个已接入的 CLI 会用唯一标识读取一次 example.com，消耗少量模型额度。旧回执无法通过验证。

```sh
node ~/.moli-web/setup.mjs verify
node ~/.moli-web/setup.mjs logs
```

只检查一个客户端时，在 `verify` 后加 `codex` 或 `claude`。核对 **Moli Web Fetch OK**、客户端、动作和时间。日志每个客户端最多显示最近 20 次回执，包括失败、耗时和返回长度。日常回执不含网址、搜索词和正文。

单设环境变量无法保证全局生效。改过项目配置或启动方式后，在对应目录和客户端重新检查。

| 入口 | 生效条件和排查方法 |
| --- | --- |
| Codex | 关闭原生网页工具，注册必需的 Moli Web Fetch 服务。在实际项目中运行验证，检查配置档、启动参数和项目设置是否覆盖用户配置。 |
| Claude Code | 安装器把通用启动器放到 Bash 和 Zsh 的 PATH 前面。它同时传入 `CLAUDE_CODE_WEBFETCH_MCP_TOOL` 和 `--mcp-config`。用 `command -v claude` 检查，路径应为 `~/.moli-web/shims/claude`。此变量未公开承诺兼容，升级后请复验。 |
| VS Code 中的 Claude Code | 安装器会为已有的默认用户目录配置启动器。其他配置档需将 `claudeCode.claudeProcessWrapper` 指向 `~/.moli-web/claude-vscode` 的绝对路径，重新加载窗口，在扩展里实际读一页并核对日志。 |

Claude Code 继续用自身的 WebFetch 处理 Markdown，WebSearch 保持原样。

**无需安装 Skill 或插件。** 从新终端启动的脚本和其他程序，只要通过继承的 PATH 查找 `claude`，就能使用同一入口。若宿主自带 Claude 二进制或直接指定了路径，请将它的 Claude 可执行文件设为 `~/.moli-web/shims/claude` 的绝对路径。无法修改启动方式的宿主不在覆盖范围内。VS Code 扩展有自己的二进制，所以安装器单独处理它。接入后，模型仍会自行决定是否需要读网页。

## 八类网页实测

下载[交互图](cases.html)，用浏览器打开并切换到中文，可在三对客户端间切换。下面选的是答案或开销差异明显的题，各类平均表现见图中汇总。

![动态网站第 227 题的回答与执行路径](cases/227.zh-CN.png)

| 类别与逐步对照 | 任务 |
| --- | --- |
| [静态网站 #522](cases/522.zh-CN.png) | 查 Kubernetes ConfigMap 限制。双方都答对，Moli Web Fetch 少用 token，耗时更长。 |
| [动态网站 #227](cases/227.zh-CN.png) | 找商品首条评论。原版在页内查找后仍返回空值，Moli Web Fetch 一次读到。 |
| [热门网站 #460](cases/460.zh-CN.png) | 提取钉钉首页的四项客户数据。 |
| [风控网站 #415](cases/415.zh-CN.png) | 原版读到 13 行验证页，Moli Web Fetch 读到 23 项赛事。 |
| [文章 #709](cases/709.zh-CN.png) | 对照技术文章里浏览器恢复时间的变化。 |
| [文档正文 #456](cases/456.zh-CN.png) | 从 PDF 查 BERT 参数。Moli Web Fetch 读取 PDF 需要 Poppler。 |
| [网页内嵌媒体 #582](cases/582.zh-CN.png) | 从下载目录读取 Blender 文件大小。 |
| [直接媒体文件 #261](cases/261.zh-CN.png) | 读取 WebM 音轨属性。Claude Code 原版答对，Moli Web Fetch 未答对。 |

## 六组结果

每组 811 题，答案和指定页面的读取证据都合格才算通过。六组均未触发搜索或执行终端命令。下表的用量和时间均为每题统计，包含失败题。

| 客户端 | 读取方式 | 通过 | token 均值 / P50 / P95 | 秒数均值 / P50 / P95 |
| --- | --- | ---: | ---: | ---: |
| Codex 子代理 | 原版 | 361 / 811 (44.5%) | 36,197 / 29,219 / 60,948 | 12.33 / 9.62 / 23.08 |
| Codex 子代理 | Moli Web Fetch | 598 / 811 (73.7%) | 27,543 / 24,609 / 48,171 | 15.96 / 14.30 / 30.37 |
| Claude Code | 原版 | 394 / 811 (48.6%) | 23,149 / 16,132 / 48,791 | 8.99 / 7.93 / 16.41 |
| Claude Code | Moli Web Fetch | 599 / 811 (73.9%) | 20,077 / 15,928 / 46,262 | 12.05 / 10.47 / 23.66 |
| Codex 进程 | 原版 | 364 / 811 (44.9%) | 40,181 / 38,244 / 62,998 | 19.59 / 17.85 / 30.50 |
| Codex 进程 | Moli Web Fetch | 589 / 811 (72.6%) | 28,460 / 24,800 / 48,885 | 21.43 / 21.10 / 35.81 |

按表中三对的顺序，替换后平均耗时增加 29.5%、33.9%、9.4%，平均 token 减少 23.9%、13.3%、29.2%。动态网站的通过率提高 56.0 至 56.9 个百分点，风控网站提高 50.3 至 65.9 个百分点，静态网站提高 6.0 至 7.1 个百分点。常读 PDF 的用户请先安装 Poppler，确认能运行 `pdftotext`。

建议在同一对内比较。答题模型均为 GPT-6 Luna。Codex 进程计入启动时间，子代理单列 GPT-6.3 Astra 主代理用量。Claude Code 计入主代理和内置 web-fetch 子代理。缓存输入计一次。评测使用 Moli 1.1.36，实时网页可能变化。
