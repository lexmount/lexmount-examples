"""Opt-in live lifecycle. No imports from the implementation and no user config writes."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]


def run(env, cwd, *cmd, stdin=None, success=True):
    r = subprocess.run(cmd, cwd=cwd, env=env, input=stdin, capture_output=True,
                       text=True, timeout=180)
    if success != (r.returncode == 0):
        raise RuntimeError(f"{Path(cmd[0]).name} returned {r.returncode}: {r.stderr[-350:]}")
    return r.stdout


def codex_items(call, prompt):
    out = call('codex', 'exec', '--ephemeral', '--skip-git-repo-check', '--json',
               prompt)
    events = [json.loads(line) for line in out.splitlines() if line.startswith('{')]
    return [e['item'] for e in events if e.get('type') == 'item.completed']


def check_search(call):
    items = codex_items(call, 'Search by keyword for the official Kubernetes ConfigMap documentation. '
                       'Open the result, then use find on that same page to locate "cannot exceed". '
                       'Return its URL and the size limit. Do not answer from snippets.')
    assert not any(i.get('type') == 'web_search' for i in items), 'Built-in web is still active'
    calls = [i for i in items if i.get('type') == 'mcp_tool_call']
    assert all((i.get('server'), i.get('tool')) == ('moli', 'web') for i in calls), 'Unexpected tool'
    actions = [i['arguments'] for i in calls if i.get('status') == 'completed']
    urls = set()
    searched = False
    for args in actions:
        if args['action'] == 'search':
            searched = True
        elif searched and args['action'] == 'open':
            urls.add(args['url'])
        elif args['action'] == 'find' and args['url'] in urls and args['url'].startswith('https://kubernetes.io/'):
            break
    else:
        raise AssertionError(f"Expected search, open and find via Moli, got {[a['action'] for a in actions]}")
    answer = ' '.join(i.get('text', '') for i in items if i.get('type') == 'agent_message')
    assert '1mib' in answer.lower().replace(' ', ''), 'No size limit in answer'
    print('Codex moli.web search → open → find OK', flush=True)


def read_native(call, client, record=None):
    url = "https://quotes.toscrape.com/"
    prompt = f"Open the following page and return only the author of the first quote. Do not search.\n{url}"
    if client == 'claude':
        out = call('/bin/bash', '-ic', 'claude "$@"', 'probe', '-p', prompt,
                   '--tools', 'WebFetch', '--allowedTools', 'WebFetch', '--output-format', 'stream-json', '--verbose',
                   '--no-session-persistence')
        events = [json.loads(line) for line in out.splitlines() if line.startswith('{')]
        content = [c for e in events if isinstance(e.get('message'), dict)
                   for c in e['message'].get('content', []) if isinstance(c, dict)]
        requests = [c for c in content if c.get('type') == 'tool_use' and c.get('name') == 'WebFetch']
        ids = {c['id'] for c in requests if c.get('input', {}).get('url') == url and c.get('id')}
        results = [c for c in content if c.get('type') == 'tool_result' and c.get('tool_use_id') in ids]
        matched = bool(ids)
        succeeded = any(not c.get('is_error') for c in results)
        answer = events[-1].get('result', '') if events else ''
    else:
        items = codex_items(call, prompt)
        requests = [i for i in items if i.get('type') == 'web_search']
        results = [i for i in requests if i.get('action', {}).get('url') == url
                   and i['action'].get('type') == 'open_page']
        matched = bool(results)
        # codex_items already selected item.completed. This CLI can omit item.status.
        succeeded = any(i.get('status', 'completed') == 'completed' for i in results)
        answer = ' '.join(i.get('text', '') for i in items if i.get('type') == 'agent_message')
    outcome = 'ok'
    if not requests:
        outcome = 'no_call'
    elif not matched:
        outcome = 'wrong_url'
    elif not results:
        outcome = 'missing_result'
    elif not succeeded:
        outcome = 'tool_error'
    elif 'albert einstein' not in answer.lower():
        outcome = 'wrong_answer'
    if record:
        record(event='native_result', result=outcome, calls=len(requests))
    assert outcome == 'ok', f'{client}: native read {outcome}'
    print(client, 'native read OK', flush=True)


def exercise(root, clients):
    home = root / 'home'
    work = root / 'workspace'
    home.mkdir()
    work.mkdir()
    env = dict(os.environ, HOME=str(home), SHELL='/bin/bash', CODEX_HOME=str(home / '.codex'),
               XDG_CONFIG_HOME=str(home / '.config'), CLAUDE_CONFIG_DIR=str(home / '.claude'))
    for key in ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_WEBFETCH_MCP_TOOL',
                'MOLI_SEARCH_PROVIDER', 'MOLI_OPENAI_API_KEY', 'MOLI_WEB_LOG', 'MOLI_WEB_STATUS', 'BASH_ENV', 'ZDOTDIR']:
        env.pop(key, None)
    env['PATH'] = os.pathsep.join(p for p in os.get_exec_path() if p and
                                  not Path(p).resolve().as_posix().endswith(('/.moli-web', '/.moli-web/shims')))
    if 'codex' in clients:
        if 'claude' not in clients:
            env.pop('OPENAI_API_KEY', None)
        auth = Path(os.getenv('CODEX_HOME', Path.home() / '.codex')) / 'auth.json'
        (home / '.codex').mkdir(mode=0o700)
        (home / '.codex/config.toml').write_text('web_search = "live"\n')
        if auth.is_file():
            shutil.copyfile(auth, home / '.codex/auth.json')
            (home / '.codex/auth.json').chmod(0o600)
    script = root / 'moli-web-fetch.sh'
    script.write_text(run(env, work, 'node', ROOT / 'bundle.mjs'))
    folder = home / '.moli-web'
    manager = folder / 'setup.mjs'

    def call(*cmd, **kw):
        if cmd[0] == 'codex' and not shutil.which('codex', path=env['PATH']):
            cli = run(env, work, 'node', ROOT / 'setup.mjs', 'resolve-codex').strip()
            cmd = (cli, *cmd[1:])
        return run(env, work, *cmd, **kw)

    def manage(*args, **kw):
        return call('node', manager, *args, **kw)

    for client in clients:
        read_native(call, client)
    assert not folder.exists()
    host = home / 'independent.json'
    original = '{ "mcpServers": { "other": {"command":"unrelated"} } }\n'
    host.write_text(original)
    if not clients:
        original = (r'{"profiles":[{"mcpServers":{"keep":{}}}],"id":99999999999999999999,'
                    r'"\u006dcpServers":{"other":{"command":"unrelated"}}}')
        host.write_text(original)
    files = [home / name for name in ('.bashrc', '.bash_profile', '.codex/config.toml', 'independent.json')]
    before = {p: p.read_bytes() for p in files if p.exists()}
    if not clients:
        # No agent executables on PATH. Only the shell, Node and system utilities.
        bin_dir = root / 'runtime'
        bin_dir.mkdir()
        (bin_dir / 'node').symlink_to(shutil.which('node'))
        env['PATH'] = str(bin_dir) + ':/bin:/usr/bin'
        for name in ('claude', 'codex', 'moli'):
            if shutil.which(name, path=env['PATH']):
                raise RuntimeError(f'Standalone scenario requires a system PATH without {name}')
        profiles = [home / '.workbuddy/mcp.json', home / '.gemini/config/mcp_config.json']
        for profile in profiles:
            profile.parent.mkdir(parents=True)
        call('sh', script)
        for profile in profiles:
            assert 'moli' in json.loads(profile.read_text())['mcpServers']
        assert not any(p.exists() for p in files[:-1])
    for client in clients:
        call('sh', script, 'install', '--client', client)
        print(manage('verify', client).strip(), flush=True)
        if client == 'codex':
            check_search(call)
    if clients:
        call('sh', script)
        for client in clients:
            print('After update:', manage('verify', client).strip(), flush=True)
    for _ in range(2):
        call('sh', script, 'install', '--mcp-config', host)
    print(manage('verify', 'mcp').strip(), flush=True)
    assert 'Albert Einstein' in manage('fetch', 'https://quotes.toscrape.com/js/')
    if not clients:
        assert json.loads(host.read_text())['profiles'] == [{'mcpServers': {'keep': {}}}]
    spec = json.loads(host.read_text())['mcpServers']['moli']
    url = manage('probe').strip()
    check = url.split('=')[-1]
    manage('proof', check, success=False)
    messages = [
        ('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {},
                        'clientInfo': {'name': 'independent', 'version': '1'}}),
        ('notifications/initialized', {}),
        ('tools/list', {}),
        ('tools/call', {'name': 'web', 'arguments': {'action': 'open', 'url': url + '#Environment'}}),
    ]
    data = ''.join(json.dumps(dict(jsonrpc='2.0', method=m, params=p,
                                   **({} if i == 1 else {'id': i}))) + '\n' for i, (m, p) in enumerate(messages))
    out = run({**env, **spec['env']}, work, spec['command'], *spec['args'], stdin=data)
    replies = {e['id']: e['result'] for e in map(json.loads, out.splitlines())}
    assert 'tools' in replies[0]['capabilities']
    assert [t['name'] for t in replies[2]['tools']] == ['web']
    assert not replies[3]['isError'] and 'documentation examples' in replies[3]['content'][0]['text']
    assert check in manage('logs')
    assert check in manage('proof', check)
    manage('proof', str(uuid4()), success=False)
    print('Independent MCP read and receipt OK', flush=True)
    # Preserve edits made by an independent host after registration.
    if not clients:
        profile = profiles[0]
        config = json.loads(profile.read_text())
        config['mcpServers']['later'] = {'command': 'unrelated'}
        profile.write_text(json.dumps(config, indent=2))
        # Simulate a host rewriting JSON and upgrading to a relocated browser.
        replacement = root / 'replacement'
        replacement.write_text('#!/bin/sh\nprintf "%020020dEND" 1\n')
        replacement.chmod(0o700)
        env['MOLI_BINARY'] = str(replacement)
        call('sh', script, 'install', '--mcp-config', profile)
        assert json.loads(profile.read_text())['mcpServers']['moli']['env']['MOLI_BINARY'] == str(replacement)
        assert 'END' not in manage('fetch', url)
        assert manage('fetch', url, '20000').strip().endswith('END')
        manage('fetch', url, '-1', success=False)
        occupied = home / 'occupied.json'
        occupied.write_text('{"mcpServers":{"moli":{"command":"keep"}}}')
        call('sh', script, 'install', '--mcp-config', occupied, success=False)
        assert json.loads(occupied.read_text())['mcpServers']['moli']['command'] == 'keep'
    manage('uninstall')
    assert not folder.exists()
    if not clients:
        assert not profiles[1].exists()
        assert json.loads(profiles[0].read_text()) == {'mcpServers': {'later': {'command': 'unrelated'}}}
    assert before == {p: p.read_bytes() for p in files if p.exists()}
    for client in clients:
        read_native(call, client)
    print('Configuration restored', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--clients', nargs='+', choices=['claude', 'codex'], default=[])
    if not __debug__:
        raise SystemExit('Enable assertions for this regression.')
    with tempfile.TemporaryDirectory(prefix='Moli lifecycle ') as directory:
        exercise(Path(directory), parser.parse_args().clients)
