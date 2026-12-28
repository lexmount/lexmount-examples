# 用 Moli Web Fetch 替换 Codex 和 Claude Code 的网页读取工具

[English](README.md) · **简体中文**

给 Agent 一个商品链接，它却找不到页面上明明可见的评论？用 Moli Web Fetch 在本地加载网页，再让 Agent 从页面里找答案。

811 道指定网址的题目，换用 Moli Web Fetch 后，Codex 子代理通过率从 **44.5% 升至 73.7%**，平均每题少用 **23.9%** 的 token。Claude Code 从 **48.6% 升至 73.9%**，少用 **13.3%**。代价是平均每题分别多花 3.63 秒和 3.06 秒。

**适用场景**　让 Codex 通过一个工具搜索、打开网页和查找原文。Claude Code 只替换 WebFetch 的取页服务，WebSearch 保持原样。

**安装或更新**　把这句话交给你的 Agent。

> 请为当前用户全局安装 Moli Web Fetch，已安装就原地更新，保留已接入的客户端。在 Codex 中关闭原生网页工具，由 Moli 读取网页。默认通过 DuckDuckGo 搜索，保留已选的搜索来源或禁搜设置。请参照 https://github.com/lexmount/lexmount-examples/blob/main/products/moli/web-fetch/README.zh-CN.md 补齐依赖，重新下载最新版安装脚本并无参数运行，重启后运行 node ~/.moli-web/setup.mjs verify 检查配置和读页回执。

**恢复**

> 请卸载 Moli Web Fetch，运行 node ~/.moli-web/setup.mjs uninstall，恢复安装前的网页读取设置，清理本次接入时手动导入的连接器，保留其他修改，并告诉我需要重启哪些客户端。

[Codex 替换图](moli-web-fetch-codex.webp) · [Claude Code 替换图](moli-web-fetch-claude.webp) · [下载安装脚本](https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh) · [54 秒视频](demo.mp4) · [八类网页实测](#八类网页实测) · [六组结果](#六组结果) · [复现评测](benchmark/README.zh-CN.md)

## Moli Web Fetch 接手了哪一步？

### Codex

安装器将 `web_search` 设为 `"disabled"`，在 Codex 中注册一个必需的 MCP 工具 `moli.web`。给了网址就用 `open` 打开，用 `find` 查找原文。需要找网址时，默认由 `search` 通过 Moli 查询 DuckDuckGo。三个动作都在当前会话中调用。图下方的子代理数据来自 811 道指定网址的题目，搜索调用为零。

![Codex 子代理用 Moli Web Fetch 打开和查找，811 题通过率从 44.5% 升至 73.7%，平均每题少用 23.9% 的 token](moli-web-fetch-codex.webp)

### Claude Code

内置 web-fetch 子代理继续调用 WebFetch。启动器传入 `CLAUDE_CODE_WEBFETCH_MCP_TOOL='{"server":"moli","tool":"web_fetch"}'` 和 `--mcp-config`。Moli Web Fetch 负责加载网页并返回 Markdown，WebSearch 保持原样。

![Claude Code 通过启动变量接入 Moli Web Fetch](moli-web-fetch-claude.webp)

## 选择安装范围

macOS 和 Linux 用户需要 Node.js 18+ 和 curl。直接读网页无需模型账号。安装器优先使用 PATH 中的 Moli，找不到就下载[官方发行版](https://github.com/lexmount/moli/releases)。也可将 `MOLI_BINARY` 设为可执行文件的绝对路径。

| 范围 | 在本目录执行 | 用独立脚本 |
| --- | --- | --- |
| 当前用户的所有项目 | `./install.sh` | `sh ~/Downloads/moli-web-fetch.sh` |
| 只装一个客户端 | `./install.sh install --client codex` | `sh ~/Downloads/moli-web-fetch.sh install --client claude` |
| 仅当前项目 | 在目标目录用安装器绝对路径加 `install --scope project` | `sh ~/Downloads/moli-web-fetch.sh install --scope project` |

再次运行最新版脚本即可更新 Moli Web Fetch。全局更新不带参数，项目更新在原项目目录加 `install --scope project`。更新时不设置 `MOLI_SEARCH_PROVIDER`，也不传 `--client`。保留浏览器、客户端选择和卸载备份。旧版 Codex 的 `native` 模式会迁移到 Moli。之前明确选过 OpenAI 或关闭了搜索，更新时沿用原选择。重启客户端后再验证。

项目模式可直接使用 `./.moli-web/mcp.json`。若使用两个示例客户端，请通过 `./.moli-web/claude` 或 `./.moli-web/codex` 启动。验证和恢复时也要把命令中的 `~/.moli-web/` 换成 `./.moli-web/`。如果 Codex 读不到项目配置，启动器只启用 `open` 和 `find`。要在该项目中开启搜索，请运行 `MOLI_SEARCH_PROVIDER=moli sh moli-web-fetch.sh install --scope project`。

## Codex 搜索设置

**默认由 Moli 搜索。** 只有 `search` 会把关键词发给 DuckDuckGo。无需额外账号或 API 密钥，也不会为搜索再启动一个模型。搜索结果会占用当前会话的上下文。遇到验证码时工具会报错，不会切回 Codex 原生工具。你仍可直接提供网址。

**用 Codex 已登录的 ChatGPT 账号搜索（Beta）**　下载最新版安装脚本，运行 `MOLI_SEARCH_PROVIDER=codex sh moli-web-fetch.sh`，重启 Codex。切回默认搜索时把 `codex` 改为 `moli`。项目安装请在原目录追加 `install --scope project`。更新时不传变量，保留原选择。

macOS 和 Ubuntu 共用同一份 Node.js 代码，只有 Moli 浏览器需要匹配系统和架构。每次搜索时，本机 MCP 服务从 [Codex 登录文件](https://developers.openai.com/codex/auth/)（默认 `~/.codex/auth.json`，可由 `CODEX_HOME` 指定目录）读取访问令牌和账号 ID，把关键词发给 OpenAI 的 Codex 搜索接口。无需另配 API 密钥或再发起一轮模型对话，仍受账号额度限制。接口处于试验阶段，暂不支持只保存在系统钥匙串里的登录。登录过期时请在 Codex 重新登录。搜索失败不会切换服务，`open` 和 `find` 仍由 Moli 执行。

**可选的 OpenAI 搜索**　运行 `MOLI_SEARCH_PROVIDER=openai sh moli-web-fetch.sh install --client codex`。通过密钥管理器把 OpenAI 项目密钥设为启动 Codex 时的环境变量 `MOLI_OPENAI_API_KEY`，然后重启。请勿把密钥写进提示词或配置文件。

只有 `search` 会访问 [OpenAI 的独立搜索接口](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/codex-api/src/endpoint/search.rs)。项目需要有访问权限，可能单独计费。接口仍处于 alpha 阶段，调用失败会直接报错。`open` 和 `find` 仍由 Moli 在本机执行。切回默认搜索时将命令中的 `openai` 改成 `moli`。

**只读指定网址**　如果只需要 `open` 和 `find`，可运行 `MOLI_SEARCH_PROVIDER=off sh moli-web-fetch.sh install --client codex`。将 `off` 改为 `moli` 可重新开启关键词搜索。三种模式都会关闭原生网页工具。要恢复原来的官方搜索和读页，请卸载。

在实际项目里运行 `node ~/.moli-web/setup.mjs verify codex`。若项目设置重新开启了原生网页工具，验证会失败。运行 `node ~/.moli-web/setup.mjs logs` 可分别查看 `Moli Web Search`、`OpenAI Web Search` 和 `Moli Web Fetch` 的调用记录。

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
