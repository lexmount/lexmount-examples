# Lexmount Examples

**English** · [简体中文](README.zh-CN.md)　|　[Examples](#examples) · [Contribute](CONTRIBUTING.md) · [Changes](CHANGELOG.md) · [v0.1.0](https://github.com/lexmount/lexmount-examples/releases/tag/v0.1.0) · [Apache-2.0](LICENSE)

Runnable examples for [Lexmount](https://browser.lexmount.com) products. Each guide includes a working setup, an observable result, and a way to undo the change.

**Install for your user** with Node.js 18+ and curl. Download the [standalone installer](https://github.com/lexmount/lexmount-examples/releases/download/v0.1.0/moli-web-fetch.sh), run `sh moli-web-fetch.sh`, reopen the terminal and run `node ~/.moli-web/setup.mjs verify`. By default, Moli searches DuckDuckGo without an extra API key. For a trial, use project mode below.

## Examples

| Task | Requirements | Try it |
| --- | --- | --- |
| Read a JavaScript page in Claude Code or Codex with [Moli](https://github.com/lexmount/moli) | macOS or Linux, Node.js 18+, curl, a signed-in CLI | [Setup and rollback](moli-web-fetch/) · [54-second demo](moli-web-fetch/demo.mp4) |
| Compare the default reader with Moli | A browser, no credentials | [Eight examples](moli-web-fetch/README.md#eight-worked-examples) · [Interactive HTML](moli-web-fetch/cases.html) |
| Reproduce the 811-question Web Extract comparison | Python 3.11+, uv, client access and model quota for live runs | [Benchmark guide](moli-web-fetch/benchmark/) |

## Try one page

Start in a scratch directory. This example creates launchers in `.moli-web/` there and leaves your global settings alone. It uses an installed Moli or downloads the official release. Verification makes a short model request for each detected client.

```sh
git clone https://github.com/lexmount/lexmount-examples.git
cd lexmount-examples
./moli-web-fetch/install.sh install --scope project
node .moli-web/setup.mjs verify
```

Start `./.moli-web/claude` or `./.moli-web/codex` and ask:

> Read https://quotes.toscrape.com/js/ using the web tool. Who wrote the first quote? Use only that page.

Look for **Albert Einstein** and a fresh **Moli Web Fetch OK** entry. Exit the client before removing the launchers.

```sh
node .moli-web/setup.mjs logs
node .moli-web/setup.mjs uninstall
```

For all projects, follow the [user-wide setup](moli-web-fetch/README.md#choose-where-it-runs). Running the installer without a scope changes user settings. Opening a URL needs no search key.

## When is it worth switching?

In a recorded [Webstone](https://github.com/lexmount/webstone) Web Extract run, a Codex process opened a reviews page and looked for `review`. It returned no first review. Moli rendered the list and supplied the text. Across all 116 dynamic questions, passes rose from **7 to 73**, with mean time up **2.0%**.

![Question 227, original and Moli tool calls, answers, elapsed seconds and tokens](moli-web-fetch/cases/227.png)

The trade-off depends on the page. Both readers answered the [static reference question](moli-web-fetch/cases/522.png). The [PDF example](moli-web-fetch/cases/456.png) failed with Moli because the machine lacked Poppler. See the [six-method results](moli-web-fetch/README.md#what-changed-in-web-extract) before choosing a reader.

## For developers

Run `make check` for offline tests and `make dist` to build the installer, an offline example pack and SHA-256 checksums. See [contributing](CONTRIBUTING.md), [security](SECURITY.md), [community guidelines](CODE_OF_CONDUCT.md) and [release instructions](RELEASING.md).
