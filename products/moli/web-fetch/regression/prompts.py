"""Opt-in end-to-end check of the public README, using live clients and model accounts."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory, mkdtemp
from uuid import uuid4

from diagnostics import summarize, require_steps
from lifecycle import read_native, run, ROOT


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def exercise(client, language, home, record, redownload, cache):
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
        download = ('curl -fsSL --retry 3 --connect-timeout 20 --max-time 120 '
                    'https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh '
                    '-o moli-web-fetch.sh')
        record(phase=phase, event='start')
        execute = 'env -u MOLI_BINARY sh moli-web-fetch.sh'
        check(download in install.splitlines() and execute in install.splitlines(),
              'Review the README commands before granting permissions')
        if cache and phase in ('install', 'reinstall'):
            prompt = prompt.replace(execute, execute + ' install --cache')
            execute += ' install --cache'
        if phase == 'update' and redownload:
            prompt = prompt.replace(execute, execute + ' install --redownload')
            execute += ' install --redownload'
        if client == 'codex':
            cmd = ['codex', 'exec', '--ephemeral', '--skip-git-repo-check', '--json',
                   '-s', 'workspace-write', '--add-dir', str(home),
                   '-c', 'sandbox_workspace_write.network_access=true', prompt]
        else:
            cmd = ['/bin/bash', '-ic', 'claude "$@"', 'test', '-p', prompt, '--no-session-persistence',
                   '--verbose', '--output-format', 'stream-json', '--allowedTools',
                   f'Bash({download})', f'Bash({execute})', 'Bash(node ~/.moli-web/setup.mjs verify)',
                   'Bash(node ~/.moli-web/setup.mjs uninstall)', 'Bash(node -v)', 'Bash(node --version)',
                   'Bash(curl --version)', 'Bash(which:*)', 'WebFetch']
        try:
            result = subprocess.run(cmd, cwd=cwd, env=dict(env, TMPDIR=str(cwd) + '/'),
                                    text=True, capture_output=True, timeout=1800)
        except subprocess.TimeoutExpired as error:
            for row in summarize(client, (error.stdout or b'').decode(errors='replace')):
                record(phase=phase, **row)
            record(phase=phase, event='timeout')
            raise RuntimeError(f'{phase}: client timed out') from None
        rows = list(summarize(client, result.stdout))
        for row in rows:
            record(phase=phase, **row)
        record(phase=phase, event='client', exit=result.returncode)
        check(result.returncode == 0, f'{phase}: {client} exited {result.returncode}')
        verification = require_steps(phase, rows)
        if verification:
            proof = call('node', app / 'setup.mjs', 'proof', verification)
            at = datetime.fromisoformat(proof.split()[4].replace('Z', '+00:00'))
            check(at.timestamp() >= (app / 'setup.mjs').stat().st_mtime_ns / 1e9,
                  'Verification receipt predates this installation')
            record(phase=phase, event='verification', id=verification)
        if phase == 'reinstall':
            check(any(row.get('cache_hit') and row['result'] == 'ok' for row in rows), 'No verified cache hit')

    record(event='native_before')
    read_native(call, client, record)
    phases = ['install', 'update']
    if cache:
        phases.append('reinstall')
    for phase in phases:
        if phase == 'reinstall':
            agent('restore-cache', remove)
            check(not app.exists() and snapshot() == original, 'Failed to restore before cached install')
        manager = app / 'setup.mjs'
        before = manager.stat().st_mtime_ns if manager.exists() else 0
        old = binary.stat().st_ino if binary.exists() else None
        try:
            agent(phase, install)
        finally:
            record(phase=phase, event='files', changed=manager.exists() and manager.stat().st_mtime_ns > before,
                   browser_present=binary.is_file(), replaced=binary.exists() and binary.stat().st_ino != old)
        if phase == 'update' and redownload:
            check(binary.is_file() and binary.stat().st_ino != old, 'Expected browser replacement')
        check(manager.exists() and manager.stat().st_mtime_ns > before, f'{phase}: installer did not run')
        check(binary.is_file() and binary.resolve() == binary, 'Missing private browser')
        check(not (home / '.local/bin/moli').exists(), 'Wrote outside the private install')
        if client == 'codex':
            check(json.dumps(str(binary)) in config.read_text(), 'Codex uses another browser')
        else:
            server = json.loads((app / 'claude-mcp.json').read_text())['mcpServers']['moli']
            check(server['env']['MOLI_BINARY'] == str(binary), 'Claude uses another browser')
        version = call(binary, '--version').strip()
        record(phase=phase, event='read', version=version if re.fullmatch(r'moli [0-9.]+', version) else 'unknown')
        print(version, flush=True)
        url = 'https://example.com/?check=' + str(uuid4())
        question = f'Open {url} and tell me what the page is for.'
        if client == 'codex':
            answer = call('codex', 'exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', question)
        else:
            answer = call('/bin/bash', '-ic', 'claude "$@"', 'test', '-p', question,
                          '--allowedTools', 'WebFetch', '--no-session-persistence')
        check(re.search(r'documentation|illustrative|示例|文档', answer, re.I), 'Unexpected page answer')
        receipt = call('node', manager, 'proof', url.split('=')[1]).strip()
        record(phase=phase, event='receipt', id=url.split('=')[1])
        print(receipt, flush=True)
    agent('restore', remove)
    check(not app.exists() and snapshot() == original, 'Uninstall did not restore the original settings')
    record(event='native_after')
    read_native(call, client, record)
    print(client, 'restored', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('client', choices=['codex', 'claude'])
    parser.add_argument('--lang', choices=['en', 'zh'], default='en')
    parser.add_argument('--rounds', type=int, default=1)
    parser.add_argument('--redownload', action='store_true', help='Force browser download on update')
    parser.add_argument('--cache', action='store_true', help='Reinstall from a verified archive after removal')
    parser.add_argument('--log-dir', type=Path)
    if not __debug__:
        raise SystemExit('Enable assertions for this regression.')
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error('--rounds must be positive')
    logs = Path(mkdtemp(prefix='moli-prompts-', dir=args.log_dir)).resolve()
    print('Diagnostics', logs, flush=True)
    failures = 0
    for number in range(1, args.rounds + 1):
        with (logs / f'{args.client}-{number}.jsonl').open('x') as log:
            def record(**fields):
                print(json.dumps(dict(at=datetime.now(timezone.utc).isoformat(), **fields)), file=log, flush=True)

            record(event='start', client=args.client, language=args.lang, redownload=args.redownload, cache=args.cache)
            try:
                with TemporaryDirectory() as directory:
                    exercise(args.client, args.lang, Path(directory).resolve(), record, args.redownload, args.cache)
            except Exception as error:
                failures += 1
                record(event='failed', kind=type(error).__name__)
                print(f'Round {number} failed: {error}', flush=True)
            else:
                record(event='restored')
    if failures:
        raise SystemExit(f'{failures}/{args.rounds} rounds failed')
