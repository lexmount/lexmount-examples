# Releasing Lexmount Examples · 仓库发版

Each GitHub release covers the entire repository. Use the root `VERSION` for the tag `vX.Y.Z`, the title `Lexmount Examples vX.Y.Z` and the source archive. One example or shared feature can trigger a release. List the affected products and examples in the notes. Products, MCP servers and benchmark datasets have their own versions.

每次发布都覆盖整个仓库。标签 `vX.Y.Z`、标题 `Lexmount Examples vX.Y.Z` 和源码包统一使用根目录的 `VERSION`。单个案例或一项公共功能的变化就可以触发发版。在发布说明里按产品和案例列出变化。产品、MCP 服务和评测数据集各自维护版本。

## Prepare · 准备

Update `VERSION` and the dated [changelog](CHANGELOG.md) in a reviewed PR. Increment the patch number for fixes and the minor number for new examples or features. After 1.0, increment the major number for incompatible changes.

通过 PR 同步更新 `VERSION` 和带日期的[版本记录](CHANGELOG.md)。修复问题递增补丁号，新增案例或功能递增次版本号。1.0 之后，不兼容改动递增主版本号。

## Build and verify · 构建与验证

Start from the reviewed, clean main commit after CI passes. Verify distribution rights. The archive includes tracked source, examples and guides. It excludes external binaries, credentials and local results.

从审查和 CI 均已通过的 main 提交构建，确认工作区干净、文件可对外分发。源码包包含仓库跟踪的代码、案例和指南，不含外部程序、密钥或本地评测输出。

```sh
make check
make dist
(cd dist && shasum -a 256 -c SHA256SUMS)
```

## Publish · 发布

An authorized maintainer creates the release at the tested commit. Keep every file linked via `releases/latest/download/` available, even if the change affects another product. Test each affected example and verify the downloaded checksums. Never move a published tag.

由获准发布的维护者在已验证的提交上创建版本。即使更新的是其他产品，也要保留所有通过 `releases/latest/download/` 提供的文件。验证受影响的案例，下载并复核校验值。不要移动已发布的标签。

Prepare `release-notes.md` in English and Chinese. For Moli Web Fetch, open the archived `products/moli/web-fetch/cases.html` and test the installer in a scratch project. Installation may download Moli.

发布前准备中英文 `release-notes.md`。验证 Moli Web Fetch 时，打开压缩包内的 `products/moli/web-fetch/cases.html`，在临时项目中测试安装脚本。安装时可能会下载 Moli。

```sh
tag="v$(cat VERSION)"
gh release create "$tag" --target "$(git rev-parse HEAD)" \
  --title "Lexmount Examples $tag" --notes-file release-notes.md \
  "dist/lexmount-examples-${tag#v}.zip" dist/SHA256SUMS dist/moli-web-fetch.sh \
  products/moli/web-fetch/moli-web-fetch-codex.webp \
  products/moli/web-fetch/moli-web-fetch-claude.webp
```
