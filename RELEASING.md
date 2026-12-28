# Release guide · 版本发布

Use a patch version for fixes, a minor version for new examples or behavior, and a major version for incompatible changes after 1.0. Update VERSION and date the matching CHANGELOG entry in a reviewed PR. Verify distribution rights before sharing files outside the repository.

修复问题递增补丁号，新增示例或功能递增次版本号。1.0 之后，不兼容改动递增主版本号。通过 PR 同步修改 VERSION 和版本记录中的日期。对外分发前请确认授权范围。

Build from the clean, reviewed main commit with passing CI. The archive contains tracked source files, examples and documentation. It excludes external binaries, credentials and local benchmark outputs. Installation may still download Moli.

在通过 CI 的主分支提交上构建，保持工作区干净。压缩包包含仓库源码、示例和文档。外部程序需另装，安装脚本可能联网下载 Moli。

```sh
make check
make dist
(cd dist && shasum -a 256 -c SHA256SUMS)
```

Extract the archive, open products/moli/web-fetch/cases.html and test the standalone installer in a scratch project. Only a maintainer with release approval should create a tag and GitHub Release at that exact commit. Attach the three files listed below. Verify the downloaded checksums before announcing the release. Do not move published tags.

解压后打开案例页，在临时项目里测试独立脚本。获准发布的维护者在同一提交上创建标签和 GitHub Release，附上下列三个文件，下载复核后再公告。已发布的标签不得移动。

- `lexmount-examples-<version>.zip`
- `moli-web-fetch.sh`
- `SHA256SUMS`
