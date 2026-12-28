# Changelog · 版本记录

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
