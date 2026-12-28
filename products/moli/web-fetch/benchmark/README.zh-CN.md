# 复现 Moli Web Fetch 的 Web Extract 评测

两个入口默认使用同一套离线对比报告。总览和分类可切换均值、P50、P95，点类别可查看逐题动作和答案。新报告复用 [comparison.py](comparison.py) 和相邻的 HTML、CSS、JS，结论和案例由本轮数据决定。

[English](README.md) · **简体中文** · [结果和八类案例](../README.zh-CN.md#六组结果)

[四组逐题数据](web-extract-811.csv)包含 811 道题的判分、耗时和 token 用量。只有答案正确且有指定网页的读取证据才算通过。`structured` 只表示返回了 JSON 对象。

在本目录运行。只想看案例可以直接在浏览器打开 [cases.html](../cases.html)。已有评测包时，下面的命令可重算结果，无需模型额度。首次使用 uv 时可能需要联网安装依赖。

```sh
uv run page_report.py --bundle ~/Downloads/pages.zip --out results/review
```

## 实跑一题

在 macOS 或 Linux 上安装 Python 3.11+、uv、Node.js 18+、Moli、Claude Code 和 Codex。参考环境使用 Node.js 24.2.0、Moli 1.1.36、Claude Code 2.1.357、Codex 0.172.0，未安装 Poppler。建议在独立测试环境中运行。

登录可用 GPT-6.3 Astra 和 GPT-6 Luna 的 Codex 账号。Claude Code 的适配器需要有 GPT-6 Luna 权限的官方 OpenAI 项目密钥，通过当前终端的 `OPENAI_API_KEY` 传入。该密钥只用于 Claude Code 的模型调用。811 题原始记录中，双方都能搜索，但六组的实际搜索次数均为零。清除冲突的服务地址。若 Moli 不在 PATH 中，请设置 `MOLI_BINARY`。脚本不会自动加载仓库里的 .env 文件。

```sh
./pages.sh 1 results/smoke
```

查看 `results/smoke/report.html` 的六组结果、逐题动作和回答。确认权限、工具回执和额度正常后再跑全量。全量共 4,866 次测量，可能超过一亿 token。默认每组并发为 1，可按额度设置 `CLAUDE_JOBS`、`CODEX_JOBS`、`CHILD_JOBS`。

```sh
./pages.sh 811 results/pages
```

中断后保持版本、目录和题数不变，重新执行同一条命令。若要从已有原始记录重建报告，运行 `OFFLINE=1 ./pages.sh 811 results/pages`。修改提示词或题量后换新目录。请勿公开原始会话。

## 计分和隔离

每题给定网址，只允许反复读取和页内查找。自动重定向可接受，另开网址、搜索、执行命令或未知动作均不计分。原版需先打开再查找，Moli Web Fetch 的查找本身会读取网址。新版复跑时 Moli Web Fetch 默认只提供打开和查找。若需要保留三个动作，可设置 `MOLI_SEARCH_PROVIDER=moli`。即使提供搜索工具，评分时仍会排除调用过搜索的答案。旧版自由检索实验见[英文说明](README.md#historical-comparison-with-unrestricted-research)，两种分数不能混用。

Codex 进程每题使用临时配置目录。子代理每题新建线程，主代理用量单列。Claude Code 每题由主代理调用一次内置 web-fetch 子代理，只允许 WebFetch。答案符合预期 JSON 才算 matched，通过还要求读取证据。原版检查返回行数并排除已知错误和验证页，Moli Web Fetch 检查非空正文及后端回执。失败题保留在分母内。单独运行各组的命令见[分组指南](README.md#run-only-the-codex-pair-you-need)。
