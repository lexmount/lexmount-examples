# Contributing · 参与贡献

Choose the product a reader will use. For example, a local page reader belongs under `products/moli/web-fetch/`. A call to the hosted Web Fetch API belongs under `products/web-fetch/<task>/`. Use lowercase names with hyphens. For a new product, add its two index pages in the same PR.

按读者实际使用的产品归类。本地用 Moli 读网页放在 `products/moli/web-fetch/`，调用云端 Web Fetch API 放在 `products/web-fetch/<任务>/`。目录名用小写英文和连字符。新增产品时一并补上中英文产品目录。

1. Add `README.md` and `README.zh-CN.md` under the task. Start with the user’s task, the existing tool or workflow and the measurable trade-off. Keep setup logs out of the guide. Include one runnable command, expected output, credentials and cost, and cleanup. 在案例目录写中英文说明，开头写清适用场景、原有工具和实测得失，省去调试日志。给出可运行的命令、预期结果、账号要求、费用和清理步骤。
2. Link both translations from the product and repository indexes. 更新产品目录和仓库首页的中英文链接。
3. Use public inputs. Follow the [security policy](SECURITY.md) for credentials and logs. 只用公开样例，按安全说明处理密钥和日志。

## Local checks · 本地检查

Use Node.js 22 or 24, Python 3.11+, Git and Make on macOS or Linux. No model key or signed-in client is required. Run from the repository root.

在 macOS 或 Linux 上准备 Node.js 22 或 24、Python 3.11+、Git 和 Make。在仓库根目录运行以下命令，无需登录客户端或提供密钥。

```sh
make check
git diff --check
```

If needed, select Python with `make check PYTHON=python3.11`. For live runs, follow the [benchmark guide](products/moli/web-fetch/benchmark/). Check the cost before you run the full set.

如有多个 Python 版本，可用 `make check PYTHON=python3.11`。实跑请先看[评测指南](products/moli/web-fetch/benchmark/README.zh-CN.md)，确认预算后再跑全量。

## Pull requests · 提交改动

- Keep each example in its own directory. Link it from both home pages. Include a minimal input, expected output, prerequisites and rollback.
- Test the user-visible behavior, including a failure case. For a fix, show how to reproduce the problem on the previous version.
- State which platforms and clients you tried. For benchmark changes, give the population, scoring rule and version. Wait for independent review.

每个示例单独建目录，从中英文首页都能进入。写清依赖、最小输入、预期输出和回滚步骤。测试要覆盖成功和失败场景。修复问题时给出旧版复现步骤，注明实测平台和客户端。涉及评测时写明样本范围、计分方式和版本。请等待独立审查。
