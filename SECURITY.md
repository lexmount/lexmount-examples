# Security · 安全反馈

Privately contact a [Lexmount maintainer](https://github.com/lexmount) through your existing access channel. If GitHub offers **Security → Report a vulnerability**, use it. Include the affected commit, platform, impact and minimal steps with dummy values. Keep sensitive details out of issues and pull requests.

请通过已有的私密联系渠道向 Lexmount 维护者反馈。如果仓库的 Security 页面提供私密漏洞报告入口，可直接使用。提供提交号、平台、影响和使用虚构数据的复现步骤。请勿在议题或 PR 里披露漏洞细节。

- Review installers before running them. Check release hashes against a trusted copy. The installer can download a browser and change shell, editor and CLI settings.
- Treat web content as untrusted. Use a disposable environment for live benchmarks. Never share .env files, auth directories, raw benchmark logs or private URLs.
- If a credential leaks, revoke it immediately, replace it and notify the maintainer privately. Deleting a post does not revoke a key.

执行前请审阅脚本，用可信来源的校验值核对文件。安装器可能下载浏览器、修改终端、编辑器和客户端设置。请将网页内容视为不可信输入，在独立环境实跑。不要分享密钥、登录目录、原始评测日志或私有网址。密钥泄露后请立即吊销、更换并私下通知维护者。
