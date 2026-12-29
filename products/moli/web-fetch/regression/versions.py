"""Manual upgrade exercise with trusted local releases. No model account required."""
import argparse
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import tomllib


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def exercise(args, home):
    config = home / '.codex/config.toml'
    config.parent.mkdir()
    original = b'web_search = "live" # user preference\n'
    config.write_bytes(original)
    app = home / '.moli-web'
    env = dict(HOME=str(home), CODEX_HOME=str(config.parent),
               PATH=str(home) + os.pathsep + os.environ['PATH'], MOLI_BINARY=str(home / 'moli'))

    def run(*cmd, stdin=None, extra=None):
        return subprocess.run(cmd, cwd=home, env={**env, **(extra or {})}, check=True,
                              input=stdin, text=True, stdout=subprocess.PIPE, timeout=120).stdout

    def switch(name, path):
        link = home / name
        link.unlink(missing_ok=True)
        link.symlink_to(path.resolve(strict=True))
        version = run(link, '--version').strip()
        print(name, version, flush=True)
        return version

    def verify(provider):
        data = tomllib.loads(config.read_text())
        check(data['web_search'] == 'disabled', 'Native web still active')
        spec = json.loads(run('codex', 'mcp', 'get', 'moli', '--json'))['transport']
        check(spec['env']['MOLI_SEARCH_PROVIDER'] == provider, 'Search preference changed')
        request = dict(jsonrpc='2.0', id=1, method='tools/call',
                       params=dict(name='web', arguments=dict(action='open', url='https://kubernetes.io/docs/concepts/configuration/configmap/')))
        reply = json.loads(run(spec['command'], *spec['args'], extra=spec['env'],
                               stdin=json.dumps(request) + '\n'))['result']
        check(not reply['isError'] and '1 MiB' in reply['content'][0]['text'], 'Expected the ConfigMap size limit')

    def remove():
        run('node', app / 'setup.mjs', 'uninstall')
        check(config.read_bytes() == original, 'User configuration changed')
        check(not (app / 'server.mjs').exists(), 'MCP runtime left behind')
        check(all(x['name'] != 'moli' for x in json.loads(run('codex', 'mcp', 'list', '--json'))),
              'Codex still sees Moli')

    current = home / 'current.sh'
    current.write_text(run('node', Path(__file__).resolve().parents[1] / 'bundle.mjs'))
    check(args.previous.read_bytes() != current.read_bytes(), 'Need two different installers')
    old = {name: switch(name, paths[0]) for name, paths in [('codex', args.codex), ('moli', args.moli)]}
    run('sh', args.previous.resolve(), 'install', '--client', 'codex', extra={'MOLI_SEARCH_PROVIDER':'moli'})
    verify('moli')
    for name, paths in [('codex', args.codex), ('moli', args.moli)]:
        check(old[name] != switch(name, paths[1]), 'Supply distinct ' + name + ' versions')
        verify('moli')
    run('sh', current)
    verify('moli')
    check((app / 'server.mjs').read_text().strip() ==
          (Path(__file__).resolve().parents[1] / 'server.mjs').read_text().strip(), 'Stale MCP server')
    remove()
    run('sh', current, 'install', '--client', 'codex')
    verify('codex')
    run('sh', current)
    verify('codex')
    remove()
    print('Upgrade, clean reinstall, repeat update and both removals passed.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previous', type=Path, required=True)
    for name in ('codex', 'moli'):
        parser.add_argument('--' + name, type=Path, nargs=2, metavar=('OLD', 'NEW'), required=True)
    with TemporaryDirectory() as directory:
        exercise(parser.parse_args(), Path(directory).resolve())
