# 在 Claude Code 和 Codex 里用 Moli 读网页

[English](README.md) · **简体中文**

**安装**　把这句话发给 Claude Code 或 Codex。

> 请用附件 moli-web-fetch.sh 或 https://github.com/lexmount/lexmount-examples 仓库的 moli-web-fetch 安装器，补齐 Node.js 18+、curl 和 Moli，为本机当前用户已安装的 Claude Code 和 Codex CLI 全局接入 Moli Web Fetch，在项目的新终端里运行 node ~/.moli-web/setup.mjs verify，给我看本次回执并列出未覆盖的启动方式。

**恢复**

> 请执行 node ~/.moli-web/setup.mjs uninstall，恢复之前的设置，保留我另做的修改，检查 Moli 启动配置已移除，并告诉我要重启哪些客户端。

[54 秒视频](demo.mp4) · [八类网页实测](#八类网页实测) · [六组结果](#六组结果) · [复现评测](benchmark/README.zh-CN.md)

## 选择安装范围

在 macOS 或 Linux 上登录要使用的客户端。安装器优先使用 PATH 中的 Moli，找不到就下载[官方发行版](https://github.com/lexmount/moli/releases)。也可将 `MOLI_BINARY` 设为可执行文件的绝对路径。

| 范围 | 在本目录执行 | 用独立脚本 |
| --- | --- | --- |
| 当前用户的所有项目 | `./install.sh` | `sh ~/Downloads/moli-web-fetch.sh` |
| 只装一个客户端 | `./install.sh install --client codex` | `sh ~/Downloads/moli-web-fetch.sh install --client claude` |
| 仅当前项目 | 在目标目录用安装器绝对路径加 `install --scope project` | `sh ~/Downloads/moli-web-fetch.sh install --scope project` |

项目模式只通过 `./.moli-web/claude` 或 `./.moli-web/codex` 启动。验证和恢复时也要把命令中的 `~/.moli-web/` 换成 `./.moli-web/`。

## 确认这次读网页用了 Moli

重启客户端，重新加载 VS Code，在实际项目的新终端执行下面两条命令。每个客户端会用唯一标识读取一次 example.com，消耗少量模型额度。旧回执无法通过验证。

```sh
node ~/.moli-web/setup.mjs verify
node ~/.moli-web/setup.mjs logs
```

只检查一个客户端时，在 `verify` 后加 `codex` 或 `claude`。核对 **Moli Web Fetch OK**、客户端、动作和时间。日志每个客户端最多显示最近 20 次回执，包括失败、耗时和返回长度。日常回执不含网址、搜索词和正文。

单设环境变量无法保证全局生效。改过项目配置或启动方式后，在对应目录和客户端重新检查。

| 入口 | 生效条件和排查方法 |
| --- | --- |
| Codex | 安装器在当前 `CODEX_HOME` 中关闭原生 `web_search`，将 Moli MCP 设为必需。验证会读取当前目录的实际配置。若原生工具仍开启，检查项目的 `.codex/config.toml`、配置档和启动参数。 |
| Claude Code | 安装器把通用启动器放到 Bash 和 Zsh 的 PATH 前面。它同时传入 `CLAUDE_CODE_WEBFETCH_MCP_TOOL` 和 `--mcp-config`。用 `command -v claude` 检查，路径应为 `~/.moli-web/shims/claude`。此变量未公开承诺兼容，升级后请复验。 |
| VS Code 中的 Claude Code | 安装器会为已有的默认用户目录配置启动器。其他配置档需将 `claudeCode.claudeProcessWrapper` 指向 `~/.moli-web/claude-vscode` 的绝对路径，重新加载窗口，在扩展里实际读一页并核对日志。 |

Claude Code 继续用自身的 WebFetch 处理 Markdown，WebSearch 保持原样。Codex 的同一个 `web` 工具提供 `open`、`find`、`search`。前两项直接用 Moli，无需搜索密钥。页面内查找不发起网络搜索。

**无需安装 Skill 或插件。** 从新终端启动的脚本和其他程序，只要通过继承的 PATH 查找 `claude`，就能使用同一入口。若宿主自带 Claude 二进制或直接指定了路径，请将它的 Claude 可执行文件设为 `~/.moli-web/shims/claude` 的绝对路径。无法修改启动方式的宿主不在覆盖范围内。VS Code 扩展有自己的二进制，所以安装器单独处理它。接入后，模型仍会自行决定是否需要读网页。

默认搜索由 Moli 读取 DuckDuckGo，无需额外密钥，可能受到限流。安装器不会读取 Codex 登录令牌。要改用 OpenAI 独立搜索接口，可在启动前指定有权限的项目密钥。该接口仍在试用阶段，可能另收费。

```sh
MOLI_OPENAI_API_KEY="$OPENAI_API_KEY" codex
```

已配置专用密钥时会沿用 OpenAI。显式设置 `MOLI_SEARCH_PROVIDER=moli` 或 `openai` 优先。搜索失败时不自动切换服务。集成本身不额外启动模型，当前模型仍要处理工具返回的内容。

## 八类网页实测

下载[交互图](cases.html)，用浏览器打开并切换到中文，可在三对客户端间切换。下面选的是答案或开销差异明显的题，各类平均表现见图中汇总。

![动态网站第 227 题的回答与执行路径](cases/227.zh-CN.png)

| 类别与逐步对照 | 任务 |
| --- | --- |
| [静态网站 #522](cases/522.zh-CN.png) | 查 Kubernetes ConfigMap 限制。双方都答对，Moli 少用 token，耗时更长。 |
| [动态网站 #227](cases/227.zh-CN.png) | 找商品首条评论。原版在页内查找后仍返回空值，Moli 一次读到。 |
| [热门网站 #460](cases/460.zh-CN.png) | 提取钉钉首页的四项客户数据。 |
| [风控网站 #415](cases/415.zh-CN.png) | 原版读到 13 行验证页，Moli 读到 23 项赛事。 |
| [文章 #709](cases/709.zh-CN.png) | 对照技术文章里浏览器恢复时间的变化。 |
| [文档正文 #456](cases/456.zh-CN.png) | 从 PDF 查 BERT 参数。评测机缺少 Poppler，Moli 失败。 |
| [网页内嵌媒体 #582](cases/582.zh-CN.png) | 从下载目录读取 Blender 文件大小。 |
| [直接媒体文件 #261](cases/261.zh-CN.png) | 读取 WebM 音轨属性。Claude Code 原版答对，Moli 未答对。 |

## 六组结果

每组 811 题，答案和指定页面的读取证据都合格才算通过。六组均未触发搜索或执行终端命令。下表的用量和时间均为每题统计，包含失败题。

| 客户端 | 读取方式 | 通过 | token 均值 / P50 / P95 | 秒数均值 / P50 / P95 |
| --- | --- | ---: | ---: | ---: |
| Codex 进程 | 原版 | 364 / 811 (44.9%) | 40,181 / 38,244 / 62,998 | 19.59 / 17.85 / 30.50 |
| Codex 进程 | Moli | 589 / 811 (72.6%) | 28,460 / 24,800 / 48,885 | 21.43 / 21.10 / 35.81 |
| Codex 子代理 | 原版 | 361 / 811 (44.5%) | 36,197 / 29,219 / 60,948 | 12.33 / 9.62 / 23.08 |
| Codex 子代理 | Moli | 598 / 811 (73.7%) | 27,543 / 24,609 / 48,171 | 15.96 / 14.30 / 30.37 |
| Claude Code | 原版 | 394 / 811 (48.6%) | 23,149 / 16,132 / 48,791 | 8.99 / 7.93 / 16.41 |
| Claude Code | Moli | 599 / 811 (73.9%) | 20,077 / 15,928 / 46,262 | 12.05 / 10.47 / 23.66 |

按表中三对的顺序，替换后平均耗时增加 9.4%、29.5%、33.9%，平均 token 减少 29.2%、23.9%、13.3%。动态网站的通过率提高 56.0 至 56.9 个百分点，风控网站提高 50.3 至 65.9 个百分点，静态网站提高 6.0 至 7.1 个百分点。常读 PDF 的用户请先安装 Poppler，确认能运行 `pdftotext`。

建议在同一对内比较。答题模型均为 GPT-6 Luna。Codex 进程计入启动时间，子代理单列 GPT-6.3 Astra 主代理用量。Claude Code 计入主代理和内置 web-fetch 子代理。缓存输入计一次。评测使用 Moli 1.1.36，实时网页可能变化。
