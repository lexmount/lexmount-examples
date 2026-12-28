# Lexmount 示例库

[English](README.md) · **简体中文**　|　[示例目录](#示例目录) · [参与贡献](CONTRIBUTING.md) · [版本记录](CHANGELOG.md) · [v0.1.0](https://github.com/lexmount/lexmount-examples/releases/tag/v0.1.0) · [Apache-2.0](LICENSE)

这里收录 [Lexmount](https://browser.lexmount.com) 产品的可运行示例。每个示例都说明如何接入、如何确认生效，以及如何恢复原状。

**全局安装**　已有 Node.js 18+ 和 curl？下载[独立脚本](https://github.com/lexmount/lexmount-examples/releases/download/v0.1.0/moli-web-fetch.sh)，运行 `sh moli-web-fetch.sh`，重开终端后运行 `node ~/.moli-web/setup.mjs verify`。默认搜索由 Moli 读取 DuckDuckGo，无需另配密钥。只想试用可选下方的项目模式。

## 示例目录

| 想做什么 | 需要什么 | 入口 |
| --- | --- | --- |
| 用 [Moli](https://github.com/lexmount/moli) 让 Claude Code 或 Codex 读取动态页面 | macOS 或 Linux、Node.js 18+、curl，已登录的客户端 | [安装与恢复](moli-web-fetch/README.zh-CN.md) · [54 秒演示](moli-web-fetch/demo.mp4) |
| 看原版和 Moli 的实际差异 | 浏览器，无需账号 | [八个实例](moli-web-fetch/README.zh-CN.md#八类网页实测) · [交互图](moli-web-fetch/cases.html) |
| 复现 811 题 Web Extract 评测 | Python 3.11+、uv，实跑还需要模型权限和额度 | [评测指南](moli-web-fetch/benchmark/README.zh-CN.md) |

## 先试一页

在空目录里执行下列命令。项目模式只在仓库下创建 `.moli-web/`，不改用户配置。如果找不到 Moli，安装器会从官方发行页下载。验证时，每个客户端会发出一次简短的模型请求。

```sh
git clone https://github.com/lexmount/lexmount-examples.git
cd lexmount-examples
./moli-web-fetch/install.sh install --scope project
node .moli-web/setup.mjs verify
```

运行 `./.moli-web/claude` 或 `./.moli-web/codex`，问它一句话。

> 请用网页工具读取 https://quotes.toscrape.com/js/ ，告诉我第一条引文的作者。只用这一页，不要搜索。

预期答案是 **Albert Einstein**。退出客户端后，先核对本次调用时间和 **Moli Web Fetch OK** 回执，再按需卸载。

```sh
node .moli-web/setup.mjs logs
node .moli-web/setup.mjs uninstall
```

希望每个项目都生效，请看[全局设置](moli-web-fetch/README.zh-CN.md#选择安装范围)。不指定安装范围时，安装器会修改当前用户的配置。读指定网址无需搜索密钥。

## 哪些页面值得换？

在 [Webstone](https://github.com/lexmount/webstone) Web Extract 的一次实测中，Codex 进程打开评论页，查找 `review` 后仍然没拿到首条评论。Moli 渲染列表后读到了正文。116 道动态网站题里，通过数从 **7 题增至 73 题**，平均耗时增加 **2.0%**。

![第 227 题的读取步骤、答案、耗时和 token](moli-web-fetch/cases/227.zh-CN.png)

[静态文档题](moli-web-fetch/cases/522.zh-CN.png)两边都答对了。[论文 PDF 题](moli-web-fetch/cases/456.zh-CN.png)里，评测机缺少 Poppler，只有原版答对。可先看[六组结果](moli-web-fetch/README.zh-CN.md#六组结果)，按常用的页面类型决定是否替换。

## 开发与维护

运行 `make check` 做离线检查，`make dist` 生成独立安装脚本、示例包和 SHA-256 校验文件。另见[贡献指南](CONTRIBUTING.md)、[安全反馈](SECURITY.md)、[社区约定](CODE_OF_CONDUCT.md)和[发布说明](RELEASING.md)。
