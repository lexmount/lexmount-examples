<div align="center">

<img src="docs/assets/lexmount.png" width="86" alt="Lexmount">

# Lexmount Examples

[English](README.md) · **简体中文**

[![CI](https://github.com/lexmount/lexmount-examples/actions/workflows/ci.yml/badge.svg)](https://github.com/lexmount/lexmount-examples/actions/workflows/ci.yml)
[![Lexmount Examples](https://img.shields.io/github/v/release/lexmount/lexmount-examples?color=23366e)](https://github.com/lexmount/lexmount-examples/releases/latest)
[![Apache 2.0](https://img.shields.io/badge/license-Apache_2.0-365b52)](LICENSE)

[产品文档](https://docs.browser.lexmount.com/) · [提议案例](https://github.com/lexmount/lexmount-examples/issues/new?template=example.md) · [参与贡献](CONTRIBUTING.md) · [仓库版本记录](CHANGELOG.md)

</div>

这里收录 [Lexmount](https://browser.lexmount.com/) 开源工具和云服务的使用案例。每个案例都写明怎么运行、如何验证结果，以及用完后怎么清理。

## 按产品找案例

| 产品 | 运行方式 | 应用场景 |
| --- | --- | --- |
| [Moli](products/moli/README.zh-CN.md) | 开源，本地运行 | [用 Moli Web Fetch 替换 Codex 或 Claude Code 的网页读取工具](products/moli/web-fetch/README.zh-CN.md) · [八类网页实测](products/moli/web-fetch/README.zh-CN.md#八类网页实测) |
| [Cloud Browser](products/cloud-browser/README.zh-CN.md) | 云端浏览器会话 | [贡献首个案例](products/cloud-browser/README.zh-CN.md) |
| [Web Fetch API](products/web-fetch/README.zh-CN.md) | 云端网页读取接口 | [贡献首个案例](products/web-fetch/README.zh-CN.md) |

811 道指定网址的题目，换用 Moli Web Fetch 后，Codex 子代理通过率从 **44.5% 升至 73.7%**，平均每题少用 **23.9%** 的 token。Claude Code 从 **48.6% 升至 73.9%**，少用 **13.3%**。代价是平均每题分别多花 3.63 秒和 3.06 秒。

## 分享你的用法

在 `products/<产品>/<任务>/` 下添加案例，并更新产品目录和中英文首页。可以直接按[贡献指南](CONTRIBUTING.md)提交，也可以先[提个需求](https://github.com/lexmount/lexmount-examples/issues/new?template=example.md)。
