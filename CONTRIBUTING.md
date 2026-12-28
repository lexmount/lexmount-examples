# Contributing · 参与贡献

Start with a task someone can repeat. For a new example, open an issue with the input, expected result, dependencies, cost and cleanup steps. Check the [security policy](SECURITY.md) before sharing logs.

新增示例前，请先在议题里说明谁会用、输入什么、预期结果、依赖和费用，以及如何恢复原状。分享日志前请阅读[安全说明](SECURITY.md)。

## Local checks · 本地检查

Use Node.js 22 or 24, Python 3.11+, Git and Make on macOS or Linux. No model key or signed-in client is required. Run from the repository root.

在 macOS 或 Linux 上准备 Node.js 22 或 24、Python 3.11+、Git 和 Make。在仓库根目录运行以下命令，无需登录客户端或提供密钥。

```sh
make check
git diff --check
```

If needed, select Python with `make check PYTHON=python3.11`. For live runs, follow the [benchmark guide](moli-web-fetch/benchmark/). Check the cost before you run the full set.

如有多个 Python 版本，可用 `make check PYTHON=python3.11`。实跑请先看[评测指南](moli-web-fetch/benchmark/README.zh-CN.md)，确认预算后再跑全量。

## Pull requests · 提交改动

- Keep each example in its own directory. Link it from both home pages. Include a minimal input, expected output, prerequisites and rollback.
- Test the user-visible behavior, including a failure case. For a fix, show how to reproduce the problem on the previous version.
- State which platforms and clients you tried. For benchmark changes, give the population, scoring rule and version. Wait for independent review.

每个示例单独建目录，从中英文首页都能进入。写清依赖、最小输入、预期输出和回滚步骤。测试要覆盖成功和失败场景。修复问题时给出旧版复现步骤，注明实测平台和客户端。涉及评测时写明样本范围、计分方式和版本。请等待独立审查。
