<div align="center">

<img src="docs/assets/lexmount.png" width="86" alt="Lexmount">

# Lexmount Examples

**English** · [简体中文](README.zh-CN.md)

[![CI](https://github.com/lexmount/lexmount-examples/actions/workflows/ci.yml/badge.svg)](https://github.com/lexmount/lexmount-examples/actions/workflows/ci.yml)
[![Lexmount Examples](https://img.shields.io/github/v/release/lexmount/lexmount-examples?color=23366e)](https://github.com/lexmount/lexmount-examples/releases/latest)
[![Apache 2.0](https://img.shields.io/badge/license-Apache_2.0-365b52)](LICENSE)

[Product docs](https://docs.browser.lexmount.com/) · [Suggest an example](https://github.com/lexmount/lexmount-examples/issues/new?template=example.md) · [Contribute](CONTRIBUTING.md) · [Repository releases](CHANGELOG.md)

</div>

Run examples for [Lexmount](https://browser.lexmount.com/) products, from open-source tools to hosted APIs. Each example shows what to run, how to check the result and how to clean up.

## Browse by product

| Product | Deployment | Use case |
| --- | --- | --- |
| [Moli](products/moli/) | Open source · local | [Use Moli Web Fetch in place of the built-in reader in Codex or Claude Code](products/moli/web-fetch/) · [Compare eight types of pages](products/moli/web-fetch/#eight-worked-examples) |
| [Cloud Browser](products/cloud-browser/) | Hosted browser sessions | [Contribute the first example](products/cloud-browser/) |
| [Web Fetch API](products/web-fetch/) | Hosted page retrieval | [Contribute the first example](products/web-fetch/) |

With Moli Web Fetch, Codex subagents went from **44.5% to 73.7%** passing on 811 supplied-URL questions with **23.9% fewer tokens** per question. Claude Code went from **48.6% to 73.9%** with **13.3% fewer tokens**. Mean time rose by 3.63 s and 3.06 s per question, respectively.

## Share an example

Create `products/<product>/<task>/` and link it from the product index and both home pages. [See the contribution guide](CONTRIBUTING.md) or [suggest a task](https://github.com/lexmount/lexmount-examples/issues/new?template=example.md).
