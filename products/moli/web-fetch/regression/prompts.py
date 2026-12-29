"""Opt-in end-to-end check of the public README, using live clients and model accounts."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from uuid import uuid4

from lifecycle import read_native, run, ROOT


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def exercise(client, language, home):
    guide = ROOT / ('README.md' if language == 'en' else 'README.zh-CN.md')
    install, remove = re.findall(r'^```text\n(.*?)\n```$', guide.read_text().split('\n## ')[0], re.M | re.S)
    app = home / '.moli-web'
    binary = app / 'bin/moli'
    tools = home / 'tools'
    tools.mkdir()
    env = dict(HOME=str(home), SHELL='/bin/bash', PATH=f'{tools}:/usr/bin:/bin:/usr/sbin',
               LANG='en_US.UTF-8', XDG_CONFIG_HOME=str(home / '.config'))
    for name in ['node', 'curl', client]:
        exe = shutil.which(name)
        if name == client and (not exe or '.moli-web' in Path(exe).resolve().parts):
            exe = subprocess.check_output(['node', ROOT / 'setup.mjs', 'resolve-' + name], text=True).strip()
        check(exe, f'Missing {name}')
        (tools / name).symlink_to(Path(exe).resolve())
    check(not shutil.which('moli', path=env['PATH']) and not app.exists(), 'Expected a clean machine')
    if client == 'codex':
        profile = home / 'profile'
        profile.mkdir(mode=0o700)
        env['CODEX_HOME'] = str(profile)
        source = Path(os.getenv('CODEX_HOME', Path.home() / '.codex'))
        shutil.copyfile(source / 'auth.json', profile / 'auth.json')
        (profile / 'auth.json').chmod(0o600)
        config = profile / 'config.toml'
        config.write_text('web_search = "live"\n')
    else:
        profile = home / '.claude'
        profile.mkdir(mode=0o700)
        env['CLAUDE_CONFIG_DIR'] = str(profile)
        source = Path(os.getenv('CLAUDE_CONFIG_DIR', Path.home() / '.claude'))
        settings = source / 'settings.json'
        data = json.loads(settings.read_text()) if settings.exists() else {}
        config = profile / 'settings.json'
        keys = ('model', 'modelSettings')
        model = {k: data[k] for k in keys if k in data}
        env.update({k: v for k, v in data.get('env', {}).items() if k.startswith('ANTHROPIC_')})
        env.update({k: v for k, v in os.environ.items() if k.startswith('ANTHROPIC_')})
        config.write_text(json.dumps(model))
        config.chmod(0o600)
    rc = home / '.bashrc'
    rc.write_text('# personal settings\n')
    tracked = (config, rc, home / '.bash_profile', home / '.profile')

    def snapshot():
        return {p: p.read_bytes() for p in tracked if p.exists()}

    original = snapshot()

    def call(*cmd):
        return run(env, home, *cmd)

    def agent(phase, prompt):
        cwd = home / phase
        cwd.mkdir()
        print(client, phase, flush=True)
        download = next(s for s in install.splitlines() if s.startswith('curl '))
        if client == 'codex':
            cmd = ['codex', 'exec', '--ephemeral', '--skip-git-repo-check', '--json',
                   '-s', 'workspace-write', '--add-dir', str(home),
                   '-c', 'sandbox_workspace_write.network_access=true', prompt]
        else:
            cmd = ['/bin/bash', '-ic', 'claude "$@"', 'test', '-p', prompt, '--no-session-persistence',
                   '--verbose', '--output-format', 'stream-json', '--allowedTools',
                   f'Bash({download})', 'Bash(sh moli-web-fetch.sh)', 'Bash(node ~/.moli-web/setup.mjs verify)',
                   'Bash(node ~/.moli-web/setup.mjs uninstall)', 'Bash(node -v)', 'Bash(node --version)',
                   'Bash(curl --version)', 'Bash(which:*)', 'WebFetch']
        result = subprocess.run(cmd, cwd=cwd, env=dict(env, TMPDIR=str(cwd) + '/'),
                                text=True, capture_output=True, timeout=1800)
        check(result.returncode == 0, f'{phase}: {client} exited {result.returncode}')
        if phase != 'restore':
            url = next(word for word in download.split() if word.startswith('https://'))
            events = [json.loads(line) for line in result.stdout.splitlines() if line.startswith('{')]
            if client == 'codex':
                commands = [e['item'].get('command', '') for e in events
                            if e.get('type') == 'item.completed' and e['item'].get('exit_code') == 0]
            else:
                commands = [b['input'].get('command', '') for e in events if e.get('type') == 'assistant'
                            for b in e['message']['content'] if b.get('name') == 'Bash']
            check(any(url in c for c in commands), f'{phase}: no public download by {client}')

    read_native(call, client)
    for phase in ('install', 'update'):
        manager = app / 'setup.mjs'
        before = manager.stat().st_mtime_ns if manager.exists() else 0
        agent(phase, install)
        check(manager.exists() and manager.stat().st_mtime_ns > before, f'{phase}: installer did not run')
        check(binary.is_file() and binary.resolve() == binary, 'Missing private browser')
        check(not (home / '.local/bin/moli').exists(), 'Wrote outside the private install')
        if client == 'codex':
            check(json.dumps(str(binary)) in config.read_text(), 'Codex uses another browser')
        else:
            server = json.loads((app / 'claude-mcp.json').read_text())['mcpServers']['moli']
            check(server['env']['MOLI_BINARY'] == str(binary), 'Claude uses another browser')
        print(call(binary, '--version').strip(), flush=True)
        url = 'https://example.com/?check=' + str(uuid4())
        question = f'Open {url} and tell me what the page is for.'
        if client == 'codex':
            answer = call('codex', 'exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', question)
        else:
            answer = call('/bin/bash', '-ic', 'claude "$@"', 'test', '-p', question,
                          '--allowedTools', 'WebFetch', '--no-session-persistence')
        check(re.search(r'documentation|illustrative|示例|文档', answer, re.I), 'Unexpected page answer')
        print(call('node', manager, 'proof', url.split('=')[1]).strip(), flush=True)
    agent('restore', remove)
    check(not app.exists() and snapshot() == original, 'Uninstall did not restore the original settings')
    read_native(call, client)
    print(client, 'restored', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('client', choices=['codex', 'claude'])
    parser.add_argument('--lang', choices=['en', 'zh'], default='en')
    if not __debug__:
        raise SystemExit('Enable assertions for this regression.')
    args = parser.parse_args()
    with TemporaryDirectory() as directory:
        exercise(args.client, args.lang, Path(directory).resolve())
