import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  statSync,
  realpathSync,
  readdirSync,
  symlinkSync,
  mkdtempSync,
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync as runSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const spawnSync = (cmd, args, opts) => runSync(cmd, args, { timeout: 15000, killSignal: 'SIGKILL', ...opts });
function release(home, version = '2.4.5', size = 500) {
  const target = {
    'darwin-arm64': 'aarch64-apple-darwin',
    'darwin-x64': 'x86_64-apple-darwin',
    'linux-arm64': 'aarch64-unknown-linux-gnu',
    'linux-arm': 'armv7-unknown-linux-gnueabihf',
    'linux-x64': 'x86_64-unknown-linux-gnu',
  }[process.platform + '-' + process.arch];
  const name = 'moli-' + target + '.tar.gz';
  const dir = 'moli-v' + version + '-' + target;
  mkdirSync(join(home, dir), { recursive:true });
  writeFileSync(join(home, dir, 'moli'), `#!/bin/sh
if [ "$1" = --version ]; then echo "moli ${version}"; else ${size ? 'printf "%0' + size + 'd" 1' : 'echo "$@" > "$HOME/rejected-read"; exit 1'}; fi
`, { mode: 0o755 });
  const tar = spawnSync('/usr/bin/tar', ['-czf','release.tar.gz',dir], {cwd:home});
  assert.equal(tar.status, 0, tar.stderr.toString());
  const digest = 'sha256:' + createHash('sha256').update(readFileSync(join(home,'release.tar.gz'))).digest('hex');
  const metadata = JSON.stringify({tag_name:'v'+version, assets:[{name,digest}]});
  writeFileSync(join(home, 'curl'), `#!/bin/sh
[ "$1" = --proto ] && [ "$2" = '=https' ] && [ "$3" = --tlsv1.2 ] && [ "$4" = -fsSL ] || exit 22
shift 4
if [ "$1" = --retry ]; then shift 2; fi
case "$*" in
  "--max-time 15 https://api.github.com/repos/lexmount/moli/releases/latest") echo '${metadata}' ;;
  "https://github.com/lexmount/moli/releases/download/v${version}/${name} -o "*)
    echo download >> "$HOME/downloads"
    /bin/cp "$HOME/release.tar.gz" "$3" ;;
  *) exit 22 ;;
esac
`, {mode: 0o755});
}
function fixture(t, options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'new user '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...options, HOME: home, SHELL: '/bin/zsh', PATH: home + ':' + process.env.PATH };
  for (const name of ['codex', 'claude', 'moli'])
    writeFileSync(join(home, name), '#!/bin/sh\nprintf "%0500d" 1\n', { mode: 0o755 });
  release(home);
  symlinkSync('/usr/bin/tar', join(home,'tar'));
  if (process.platform === 'linux') symlinkSync('/usr/bin/gzip', join(home,'gzip'));
  const vs = join(home, process.platform === 'darwin' ? 'Library/Application Support' : '.config', 'Code/User');
  mkdirSync(vs, { recursive: true });
  const failWrite = (file, cwd = home, options = [], vars = {}) => {
    const preload = join(home, 'fail-write.cjs');
    writeFileSync(
      preload,
      `const fs=require('node:fs'), rename=fs.renameSync;
    fs.renameSync=(src,dest)=>{if(dest===${JSON.stringify(file)} || (dest.includes("/.moli-install-") && dest.endsWith("/"+require("node:path").basename(${JSON.stringify(file)}))))throw Error('simulated write failure');return rename(src,dest)};
    require('node:module').syncBuiltinESMExports();`,
    );
    const r = spawnSync(
      process.execPath,
      ['--require', preload, fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', ...options],
      { env: { ...env, ...vars }, cwd, encoding: 'utf8' },
    );
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /simulated write failure/);
  };
  const run = (...args) =>
    spawnSync(process.execPath, [fileURLToPath(new URL('../setup.mjs', import.meta.url)), ...args], {
      env,
      cwd: home,
      encoding: 'utf8',
    });
  return { home, run, failWrite, settings: join(vs, 'settings.json'), config: join(home, '.codex/config.toml') };
}
test('Claude only covers VS Code and terminal, retains comments and later edits', (t) => {
  const { home, run, settings, config } = fixture(t);
  const old = '// editor defaults\n{\n  "editor.fontSize": 14,\n}\n';
  writeFileSync(settings, old);
  for (let i = 0; i < 2; i++) assert.equal(run('install', '--client', 'claude').status, 0);
  assert.ok(!existsSync(config));
  const active = readFileSync(settings, 'utf8');
  assert.equal(active.match(/claudeCode.claudeProcessWrapper/g)?.length, 1);
  writeFileSync(settings, active.replace('14', '16'));
  assert.equal(run('uninstall').status, 0);
  assert.equal(readFileSync(settings, 'utf8'), old.replace('14', '16'));
  assert.ok(!existsSync(join(home, '.zshrc')));
});
test('refuse a competing launcher before editing either client', (t) => {
  const { home, run, settings, config } = fixture(t);
  writeFileSync(settings, '{"claudeCode.claudeProcessWrapper":"/other"}');
  assert.notEqual(run('install').status, 0);
  assert.ok(!existsSync(config) && !existsSync(join(home, '.zshrc')));
  assert.equal(run('install', '--client', 'codex').status, 0);
  assert.match(readFileSync(config, 'utf8'), /required = true/);
  assert.notEqual(run('verify', 'codex').status, 0);
});
test('project launchers leave existing user settings untouched on install and removal', (t) => {
  const { home, run, settings, config } = fixture(t);
  const project = join(home, 'workspace');
  mkdirSync(project);
  writeFileSync(settings, '{"claudeCode.claudeProcessWrapper":"/other"}');
  const install = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', '--scope', 'project'],
    { cwd: project, env: { HOME: home, PATH: home + ':' + process.env.PATH } },
  );
  assert.equal(install.status, 0, install.stderr.toString());
  const dir = join(project, '.moli-web');
  for (const name of ['codex', 'claude']) assert.ok(existsSync(join(dir, name)));
  assert.ok(!existsSync(config) && !existsSync(join(home, '.zshrc')));
  assert.equal(
    spawnSync(process.execPath, [join(dir, 'setup.mjs'), 'uninstall'], { env: { HOME: home } }).status,
    0,
  );
  assert.ok(!existsSync(dir));
  assert.equal(readFileSync(settings, 'utf8'), '{"claudeCode.claudeProcessWrapper":"/other"}');
});
test('an old successful call cannot verify a new session that skipped the tool', (t) => {
  const { home, run } = fixture(t);
  assert.equal(run('install', '--client', 'codex').status, 0);
  writeFileSync(
    join(home, '.moli-web/codex-last.json.jsonl'),
    JSON.stringify({
      ok: true,
      action: 'open',
      provider: 'Moli Web Fetch',
      check: 'old',
      at: new Date().toISOString(),
      ms: 12,
    }) + '\n',
  );
  configuredCodex(home, true);
  assert.match(run('logs').stdout, /Moli Web Fetch  OK  open  12 ms/);
  const missing = run('verify', 'codex');
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /No matching read receipt/);
});
test('installed manager can create a project and reinstall when launchers lead PATH', (t) => {
  const { home, run } = fixture(t);
  assert.equal(run('install').status, 0);
  const cwd = join(home, 'project'),
    dir = join(cwd, '.moli-web');
  mkdirSync(cwd);
  const env = { HOME: home, PATH: dir + ':' + home + ':' + process.env.PATH };
  const create = spawnSync(
    process.execPath,
    [join(home, '.moli-web/setup.mjs'), 'install', '--scope', 'project'],
    { env, cwd },
  );
  assert.equal(create.status, 0, create.stderr.toString());
  const again = spawnSync(process.execPath, [join(dir, 'setup.mjs'), 'install'], { env, cwd });
  assert.equal(again.status, 0, again.stderr.toString());
  for (const name of ['claude', 'codex']) {
    const client = spawnSync(join(dir, name), ['-p', 'test'], { cwd, env, timeout: 1500 });
    assert.equal(client.status, 0);
    assert.equal(client.stdout.length, 500);
  }
});
test('a named Moli override is resolved from PATH and survives a cwd change', (t) => {
  const { home, config } = fixture(t);
  writeFileSync(join(home, 'custom-browser'), '#!/bin/sh\nprintf "%0500d" 1\n', { mode: 0o755 });
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', '--client', 'codex'],
    { env: { HOME: home, PATH: home + ':' + process.env.PATH, MOLI_BINARY: 'custom-browser' } },
  );
  assert.equal(result.status, 0, result.stderr.toString());
  assert.ok(readFileSync(config, 'utf8').includes(join(home, 'custom-browser')));
});
test('concurrent servers keep distinct receipts and continue after a malformed URL', async (t) => {
  const { home, run } = fixture(t);
  const { spawn } = await import('node:child_process');
  const file = join(home, '.moli-web/codex-last.json');
  assert.equal(run('install', '--client', 'codex').status, 0);
  const requests = Array.from({ length: 6 }, (_, i) => 'abcde123-0000-0000-0000-00000000000' + i);
  const results = await Promise.allSettled(
    requests.map(
      (check) =>
        new Promise((done, fail) => {
          const p = spawn(process.execPath, [join(home, '.moli-web/server.mjs'), '--tools', 'web'], {
            timeout: 10000,
            killSignal: 'SIGKILL',
            env: { HOME: home, MOLI_WEB_STATUS: file, MOLI_BINARY: join(home, 'moli') },
          });
          let error;
          p.on('error', (e) => (error = e));
          p.stdin.on('error', (e) => (error = e));
          let out = '';
          p.stdout.on('data', (c) => (out += c));
          p.on('close', (code) =>
            !error && code === 0 && out.includes('"isError":true') && out.includes('"isError":false')
              ? done()
              : fail(error || Error('Missing response')),
          );
          p.stdin.end(
            [{ toString: null }, 'https://example.com/?moli_check=' + check]
              .map(
                (url, id) =>
                  JSON.stringify({
                    id,
                    method: 'tools/call',
                    params: { name: 'web', arguments: { action: 'open', url } },
                  }) + '\n',
              )
              .join(''),
          );
        }),
    ),
  );
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  const logs = run('logs').stdout;
  for (const check of requests) assert.ok(logs.includes(check));
  assert.equal(logs.match(/FAILED/g)?.length, 6);
});
test('a check finished just before midnight is still visible after the next UTC day starts', (t) => {
  const { home, run } = fixture(t);
  assert.equal(run('install', '--client', 'codex').status, 0);
  const file = join(home, '.moli-web/codex-last.json');
  const now = Date.now();
  const day = (offset) => new Date(now - offset * 86400000).toISOString().slice(0, 10);
  for (const offset of [0, 1])
    writeFileSync(
      file + '.' + day(offset) + '.jsonl',
      JSON.stringify({ at: day(offset), provider: 'Moli Web Fetch', ok: true, ms: 2, action: 'open' }) + '\n',
    );
  const output = run('logs').stdout;
  assert.ok(output.includes(day(1)) && output.includes(day(0)));
  assert.equal(run('uninstall').status, 0);
  assert.ok(!existsSync(file + '.' + day(1) + '.jsonl'));
});
test('Codex restores comments, CRLF and missing final newline through reinstall', (t) => {
  const { config, home, run } = fixture(t);
  mkdirSync(join(home, '.codex'));
  const old = '# web_search = "live"\r\nweb_search = "live"\r\nmodel = "m"';
  writeFileSync(config, old);
  for (let i = 0; i < 2; i++) {
    assert.equal(run('install', '--client', 'codex').status, 0);
    const current = readFileSync(config, 'utf8');
    assert.ok(current.startsWith('# web_search = "live"\r\n'));
    assert.ok(current.includes('\nweb_search = "disabled"\r\n'));
    assert.equal(current.match(/^web_search/gm).length, 1);
  }
  assert.equal(run('uninstall').status, 0);
  assert.equal(readFileSync(config, 'utf8'), old);
});
test('broken configuration markers stop both reinstall and removal before files change', (t) => {
  const { config, home, run } = fixture(t);
  assert.equal(run('install', '--client', 'codex').status, 0);
  const before = readFileSync(config, 'utf8');
  const server = join(home, '.moli-web/server.mjs');
  const original = readFileSync(server, 'utf8') + '\n// local check';
  writeFileSync(server, original);
  for (const damaged of [
    before.replace(/# <<< moli-web-fetch <<<\n$/, ''),
    before.replace(/^# >>>.*\n/, ''),
    before.replace('required = true', 'required = false'),
  ]) {
    writeFileSync(config, damaged);
    for (const action of ['uninstall', 'install']) {
      assert.notEqual(run(action).status, 0);
      assert.equal(readFileSync(config, 'utf8'), damaged);
      assert.equal(readFileSync(server, 'utf8'), original);
    }
  }
});
test('failed config writes preserve prior state for both install and upgrade', (t) => {
  const { home, run, config, failWrite } = fixture(t);
  const state = join(home, '.moli-web/codex-previous.json');
  for (const attempt of [0, 1]) {
    const old = attempt ? readFileSync(state, 'utf8') : null;
    failWrite(config, home, ['--client', 'codex']);
    assert.equal(existsSync(state) ? readFileSync(state, 'utf8') : null, old);
    assert.equal(run('install', '--client', 'codex').status, 0);
  }
  assert.equal(run('uninstall').status, 0);
  assert.ok(!existsSync(config));
});
test('editor conflicts leave Codex working until uninstall can be retried', (t) => {
  const { settings, config, run } = fixture(t);
  assert.equal(run('install').status, 0);
  const vs = readFileSync(settings, 'utf8'),
    cx = readFileSync(config, 'utf8');
  writeFileSync(settings, vs.replace('// >>>', '  // >>>'));
  assert.notEqual(run('uninstall').status, 0);
  assert.equal(readFileSync(config, 'utf8'), cx);
  writeFileSync(settings, vs);
  assert.equal(run('uninstall').status, 0);
});
test('a version manager can move Claude after installation', (t) => {
  const { home, run } = fixture(t);
  assert.equal(run('install', '--client', 'claude').status, 0);
  const dir = join(home, 'v2');
  mkdirSync(dir);
  writeFileSync(join(dir, 'claude'), '#!/bin/sh\necho new-cli\n', { mode: 0o755 });
  rmSync(join(home, 'claude'));
  const call = spawnSync(join(home, '.moli-web/claude-wrapper'), ['-p', 'hi'], {
    env: { HOME: home, PATH: dir + ':' + process.env.PATH },
  });
  assert.equal(call.stdout.toString().trim(), 'new-cli');
});
test('project installation can retry after an interrupted download', (t) => {
  const { home } = fixture(t),
    cwd = join(home, 'work');
  mkdirSync(cwd);
  rmSync(join(home, 'moli'));
  writeFileSync(join(home, 'curl'), '#!/bin/sh\necho yes > "$HOME/curl-called"\nexit 22\n', { mode: 0o755 });
  const go = () =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', '--scope', 'project'],
      { cwd, env: { HOME: home, PATH: home } },
    );
  assert.notEqual(go().status, 0);
  assert.ok(existsSync(join(home, 'curl-called')));
  assert.ok(!existsSync(join(cwd, '.moli-web')));
  writeFileSync(join(home, 'moli'), '#!/bin/sh\nprintf "%0500d" 1\n', { mode: 0o755 });
  release(home);
  assert.equal(go().status, 0);
});
test('manager reinstalls with a symlinked home', (t) => {
  const { home } = fixture(t),
    alias = join(home, 'alias');
  symlinkSync(home, alias);
  const env = { HOME: alias, PATH: home + ':' + process.env.PATH };
  for (const file of [
    fileURLToPath(new URL('../setup.mjs', import.meta.url)),
    join(alias, '.moli-web/setup.mjs'),
  ]) {
    const r = spawnSync(process.execPath, [file, 'install', '--client', 'codex'], { env });
    assert.equal(r.status, 0, r.stderr.toString());
  }
});
function configuredCodex(home, skip = false) {
  // Read the installed command, mode and environment just as a client would.
  writeFileSync(
    join(home, 'codex'),
    `#!${process.execPath}
const fs=require('node:fs'), {spawnSync}=require('node:child_process');
const text=fs.readFileSync(process.env.HOME+'/.codex/config.toml','utf8');
const get=k=>JSON.parse(text.split('\\n').find(s=>s.startsWith(k+' = ')).slice(k.length+3));
const env=Object.fromEntries([...text.matchAll(/(MOLI_[A-Z_]+) = ("[^"]*")/g)].map(m=>[m[1],JSON.parse(m[2])]));
const moli={command:get('command'),args:get('args'),env,required:get('required'),enabled:true};
if(process.argv[2]==='app-server'){
  require('node:readline').createInterface({input:process.stdin}).on('line',l=>{
    const {id,method,params}=JSON.parse(l);
    if(!id)return;
    if(id===1)return console.log(JSON.stringify({id,result:{}}));
    if(method!=='config/read'||params?.cwd!==process.cwd())process.exit(2);
    const local=params.cwd+'/.codex/config.toml';
    let web_search='cached';
    if(fs.existsSync(local) && local!==fs.realpathSync(process.env.HOME)+'/.codex/config.toml')
      web_search=JSON.parse(fs.readFileSync(local,'utf8').split('=')[1]);
    else if(text.includes('web_search = ')) web_search=get('web_search');
    const override=JSON.parse(process.env.TEST_SERVER_OVERRIDE||'{}');
    const mcp_servers=override===null?{}:{moli:{...moli,...override}};
    console.log(JSON.stringify({id,result:{config:{web_search,mcp_servers}}}));
  });
} else if(!${skip}) {
  fs.writeFileSync("request-started","1");
  if (/moli|WebFetch|web_search|MCP/i.test(process.argv.at(-1))) process.exit(3);
  const url=process.argv.at(-1).match(/https:[^ ]+/)[0];
  const input=JSON.stringify({id:1,method:'tools/call',params:{name:'web',arguments:{action:'open',url}}})+'\\n';
  process.exit(spawnSync(moli.command,moli.args,{env:{...process.env,...env},input}).status??1);
}
`,
  );
}
test('verify requires a matching call and native web disabled for the current project', (t) => {
  const { home, run, config } = fixture(t, {MOLI_SEARCH_PROVIDER:'off'});
  assert.equal(run('install', '--client', 'codex').status, 0);
  configuredCodex(home);
  const check = run('verify');
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /Moli Web Fetch OK/);
  const cwd = join(home, 'work');
  mkdirSync(join(cwd, '.codex'), { recursive: true });
  writeFileSync(join(cwd, '.codex/config.toml'), 'web_search = "live"\n');
  const conflict = spawnSync(process.execPath, [join(home, '.moli-web/setup.mjs'), 'verify', 'codex'], {
    cwd,
    encoding: 'utf8',
    env: { HOME: home, PATH: home + ':' + process.env.PATH },
  });
  assert.match(readFileSync(config, 'utf8'), /web_search = "disabled"/);
  assert.ok(!existsSync(join(cwd, 'request-started')));
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /Native web/);
});
test('a read-only shell configuration must not silently activate other global clients', (t) => {
  const { run, home, config, settings } = fixture(t);
  const rc = join(home, '.zshrc');
  writeFileSync(rc, 'export MY_SETTING=1\n', { mode: 0o400 });
  const result = run('install');
  assert.notEqual(result.status, 0);
  assert.ok(!existsSync(config) && !existsSync(settings));
  assert.equal(readFileSync(rc, 'utf8'), 'export MY_SETTING=1\n');
});

test('failure writing the last shell file rolls back both clients and allows retry', (t) => {
  const { home, config, settings, run, failWrite } = fixture(t);
  const rc = join(home, '.zshrc');
  writeFileSync(rc, 'export MY_SETTING=1\n');
  failWrite(rc);
  for (const f of [settings, config, join(home, '.moli-web/claude-wrapper')]) assert.ok(!existsSync(f));
  assert.equal(readFileSync(rc, 'utf8'), 'export MY_SETTING=1\n');
  assert.equal(run('install').status, 0);
  assert.equal(run('uninstall').status, 0);
});
test('a path prompt stays data in shell and project launchers, only VS Code selects its binary', (t) => {
  const { home, run, settings } = fixture(t);
  const folder = join(home, 'prompt');
  mkdirSync(folder);
  const prompt = join(folder, 'claude');
  writeFileSync(prompt, '#!/bin/sh\necho editor-binary\n', { mode: 0o755 });
  writeFileSync(join(home, 'claude'), '#!/bin/sh\nprintf "real-cli:%s" "$2"\n');
  const env = { HOME: home, PATH: home + ':' + process.env.PATH, SHELL: '/bin/bash' };
  assert.equal(run('install').status, 0);
  const project = spawnSync(
    process.execPath,
    [join(home, '.moli-web/setup.mjs'), 'install', '--scope', 'project'],
    { cwd: folder, env },
  );
  assert.equal(project.status, 0, project.stderr.toString());
  for (const [cmd, ...args] of [
    ['/bin/bash', '-c', 'source "$HOME/.zshrc"; claude "$1"', 'test', prompt],
    [join(folder, '.moli-web/claude'), prompt],
  ]) {
    const res = spawnSync(cmd, args, { env, timeout: 5000 });
    assert.equal(res.stdout.toString(), 'real-cli:' + prompt);
  }
  const editor = JSON.parse(readFileSync(settings, 'utf8').replace(/^\/\/.*$/gm, ''));
  const res = spawnSync(editor['claudeCode.claudeProcessWrapper'], [prompt, '-p', 'read'], { env, timeout: 5000 });
  assert.equal(res.stdout.toString().trim(), 'editor-binary');
});
test('late project failures leave a clean retry with either an existing or a downloaded binary', (t) => {
  const { home, failWrite } = fixture(t),
    cwd = join(home, 'workspace'),
    dir = join(cwd, '.moli-web');
  mkdirSync(cwd);
  const args = ['--scope', 'project'];
  for (const downloaded of [false, true]) {
    if (downloaded) {
      rmSync(join(home, 'moli'));
    }
    failWrite(join(realpathSync(cwd), '.moli-web', 'install.json'), cwd, args, {
      PATH: home, ...(!downloaded ? { MOLI_BINARY: join(home, 'moli') } : {}),
    });
    assert.ok(!existsSync(dir));
    assert.deepEqual(readdirSync(cwd), []);
  }
  const retry = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', ...args],
    { cwd, env: { HOME: home, PATH: home } },
  );
  assert.equal(retry.status, 0, retry.stderr.toString());
  assert.ok(existsSync(join(dir, 'bin/moli')));
});
test('project Codex follows PATH upgrades even if the launcher itself is on PATH', (t) => {
  const { home } = fixture(t),
    cwd = join(home, 'workspace'),
    dir = join(cwd, '.moli-web');
  mkdirSync(cwd);
  const env = { HOME: home, PATH: home + ':' + process.env.PATH };
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', '--scope', 'project'],
    { cwd, env },
  );
  assert.equal(result.status, 0, result.stderr.toString());
  const bin = join(home, 'v2');
  mkdirSync(bin);
  writeFileSync(join(bin, 'codex'), '#!/bin/sh\necho new-cli\n', { mode: 0o755 });
  rmSync(join(home, 'codex'));
  const call = spawnSync(join(dir, 'codex'), ['exec', 'hello'], {
    env: { HOME: home, PATH: dir + ':' + bin + ':' + process.env.PATH },
  });
  assert.equal(call.stdout.toString().trim(), 'new-cli');
});
test('a failed upgrade preserves launcher permissions', (t) => {
  const { home, run, failWrite, settings } = fixture(t);
  assert.equal(run('install').status, 0);
  const launcher = join(home, '.moli-web/claude-wrapper');
  chmodSync(launcher, 0o755);
  failWrite(settings, home, ['--client', 'both']);
  assert.equal(statSync(launcher).mode & 0o777, 0o755);
});
test('never overwrite an editor override or restore web_search into a TOML table', (t) => {
  const { home, run, settings, config } = fixture(t, {MOLI_SEARCH_PROVIDER:'off'});
  mkdirSync(join(home, '.codex'));
  writeFileSync(config, 'web_search = "live"\n[features]\n');
  assert.equal(run('install').status, 0);
  const original = readFileSync(settings, 'utf8'),
    override = original.replace(/".*\/claude-vscode"/, '"/other/claude"');
  writeFileSync(settings, override);
  assert.notEqual(run('install').status, 0);
  assert.equal(readFileSync(settings, 'utf8'), override);
  writeFileSync(settings, original);
  const moved = '[features]\n' + readFileSync(config, 'utf8').replace('[features]\n', '');
  writeFileSync(config, moved);
  for (const action of ['install', 'uninstall']) {
    assert.notEqual(run(action).status, 0);
    assert.equal(readFileSync(config, 'utf8'), moved);
  }
});

test('a new Bash home supports login and non-login terminals and restores both', (t) => {
  const { home, run } = fixture(t);
  const env = { HOME: home, SHELL: '/bin/bash', PATH: home + ':' + process.env.PATH };
  const first = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install', '--client', 'claude'],
    { env },
  );
  assert.equal(first.status, 0, first.stderr.toString());
  for (const file of ['.bash_profile', '.bashrc']) {
    const check = spawnSync(
      '/bin/bash',
      ['--noprofile', '--norc', '-c', 'source "$1"; command -v claude', 'check', join(home, file)],
      { env },
    );
    assert.equal(check.stdout.toString().trim(), join(home, '.moli-web/shims/claude'));
  }
  assert.equal(run('uninstall').status, 0);
  for (const file of ['.bash_profile', '.bashrc']) assert.ok(!existsSync(join(home, file)));
});

test('verification stops before requesting a model if the effective server is missing, optional or redirected', (t) => {
  const { home, run } = fixture(t);
  assert.equal(run('install', '--client', 'codex').status, 0);
  configuredCodex(home);
  for (const change of [
    null,
    { enabled: false },
    { required: false },
    { args: ['other.mjs', '--tools', 'web'] },
    { env: { MOLI_WEB_STATUS: '/different/status.json' } },
  ]) {
    const result = spawnSync(process.execPath, [join(home, '.moli-web/setup.mjs'), 'verify', 'codex'], {
      cwd: home,
      encoding: 'utf8',
      env: { HOME: home, PATH: home + ':' + process.env.PATH, TEST_SERVER_OVERRIDE: JSON.stringify(change) },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /required Moli Web Fetch server/);
    assert.ok(!existsSync(join(home, 'request-started')));
  }
});

test('a child process in a non-editor host uses the same reader, and CLI maintenance stays native', t => {
  const { home, run, settings } = fixture(t);
  rmSync(join(settings, '..'), { recursive:true });
  writeFileSync(join(home,'claude'), '#!/bin/sh\nprintf "%s\\n" "$CLAUDE_CODE_WEBFETCH_MCP_TOOL" "$@"\n');
  const env = { HOME: home, PATH: home + ':' + process.env.PATH };
  const host = () => spawnSync('/bin/bash', ['-c',
    '[ ! -f "$HOME/.zshrc" ] || . "$HOME/.zshrc"; exec "$1" -c \'exec claude -p hello\'', 'host','/bin/sh'
  ], {env, encoding:'utf8'});
  assert.equal(run('install', '--client', 'claude').status, 0);
  assert.ok(!existsSync(settings));
  const call = host();
  assert.equal(call.status, 0, call.stderr);
  assert.match(call.stdout, /"tool":"web_fetch".*--mcp-config=.*claude-mcp.json.*-p\nhello/s);
  const info = spawnSync('/bin/bash',['-c','. "$HOME/.zshrc"; exec claude --version'],{env,encoding:'utf8'});
  assert.equal(info.stdout, '\n--version\n');
  assert.equal(run('uninstall').status, 0);
  assert.equal(host().stdout, '\n-p\nhello\n');
});

test('an interrupted PATH launcher installation leaves the original CLI usable and can retry', t => {
  const { home, failWrite, run } = fixture(t);
  failWrite(join(home, '.moli-web/shims/claude'));
  assert.ok(!existsSync(join(home, '.zshrc')));
  const retry = run('install');
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(run('uninstall').status, 0);
});
test('a default install replaces the whole Codex tool and removal restores the exact search policy', t => {
  for (const policy of ['web_search = "live" # was web_search = "disabled"\n', '', 'web_search = "disabled"\n', 'web_search = "live"\n', "web_search='cached' # original\n"]) {
    const {home, config, run} = fixture(t);
    mkdirSync(join(home, '.codex'));
    const old = policy + '[features]\n';
    writeFileSync(config, old);
    assert.equal(run('install', '--client', 'codex').status, 0);
    const current = readFileSync(config, 'utf8');
    assert.match(current, /^web_search = "disabled"$/m);
    assert.equal(current.match(/^web_search *=/gm).length, 1);
    assert.doesNotMatch(current, /MOLI_OPENAI_API_KEY/);
    const mode = policy.startsWith('web_search = "disabled"') ? 'off' : 'codex';
    assert.ok(current.includes('MOLI_SEARCH_PROVIDER = "' + mode + '"'));
    assert.equal(run('uninstall').status, 0);
    assert.equal(readFileSync(config, 'utf8'), old);
  }
});

function legacyProfile(home, config, provider, original) {
  const native = provider === 'native';
  const dir = join(home, '.moli-web');
  mkdirSync(dir);
  const web_search = original.split('\n')[0];
  const managed = '# >>> moli-web-fetch >>>\nweb_search = "disabled"\n# <<< moli-web-fetch <<<';
  const server = '# >>> moli-web-fetch >>>\n[mcp_servers.moli]\n' +
    'env = { MOLI_BINARY = ' + JSON.stringify(join(home, 'moli')) + ', MOLI_SEARCH_PROVIDER = "' + provider + '" }\n' +
    (native ? '' : 'env_vars = ["MOLI_OPENAI_API_KEY"]\n') +
    '# <<< moli-web-fetch <<<\n';
  const old = (native ? original : original.replace(web_search, managed)) + (original.includes('\r\n') ? server.replaceAll('\n', '\r\n') : server);
  writeFileSync(config, old);
  const manifest = join(dir, 'install.json');
  writeFileSync(manifest, JSON.stringify({codex: config, codexSearch: provider, hosts: []}));
  writeFileSync(join(dir, 'codex-previous.json'), JSON.stringify({native, web_search, server}));
  writeFileSync(join(dir, 'mcp.json'), JSON.stringify({
    mcpServers:{moli:{args:[join(dir,'server.mjs'),'--tools','web'],env:{MOLI_BINARY:join(home,'moli')}}}
  }));
  for (const file of ['server.mjs','setup.mjs']) writeFileSync(join(dir,file), '// old');
  return { dir, manifest, old };
}

for (const upgrade of [false, true]) {
  test((upgrade ? 'native update' : 'fresh install') + ' preserves triple-quoted Codex restrictions', t => {
    for (const delimiter of ['"""', "'''"]) {
      for (const firstBreak of ['', '\r\n']) {
        const { home, config, run } = fixture(t);
        mkdirSync(join(home, '.codex'));
        const original = 'web_search = ' + delimiter + firstBreak + 'disabled' + delimiter +
          ' # offline\r\n[features]\r\n';
        if (upgrade) legacyProfile(home, config, 'native', original);
        else writeFileSync(config, original);
        const result = upgrade ? run('install') : run('install', '--client', 'codex');
        assert.equal(result.status, 0, result.stderr);
        const active = readFileSync(config, 'utf8');
        assert.match(active, /^web_search = "disabled"$/m);
        assert.match(active, /MOLI_SEARCH_PROVIDER = "off"/);
        assert.ok(!active.includes(delimiter));
        assert.equal(run('uninstall').status, 0);
        assert.equal(readFileSync(config, 'utf8'), original);
      }
    }
  });
}

test('Codex instructions can contain example settings and headers without affecting installation', t => {
  for (const quote of ['"""', "'''"]) {
    const { home, config, run } = fixture(t);
    mkdirSync(join(home, '.codex'));
    const instructions = [
      '# A comment containing """ and [brackets]',
      'developer_instructions = ' + quote,
      'web_search = "live"',
      '[mcp_servers.moli]',
      'web_search = "cached"',
      quote,
      'trusted_project_roots = [',
      '  "/example", # [',
      ']',
      '',
    ].join('\n');
    const original = instructions + 'web_search = "disabled"\n[features]\n';
    writeFileSync(config, original);
    const result = run('install', '--client', 'codex');
    assert.equal(result.status, 0, result.stderr);
    const active = readFileSync(config, 'utf8');
    assert.ok(active.startsWith(instructions));
    assert.match(active, /MOLI_SEARCH_PROVIDER = "off"/);
    assert.equal(run('uninstall').status, 0);
    assert.equal(readFileSync(config, 'utf8'), original);
  }
});

test('ambiguous settings stop installation before touching client files', t => {
  const { home, config, run } = fixture(t, {MOLI_SEARCH_PROVIDER: 'moli'});
  mkdirSync(join(home, '.codex'));
  for (const original of [
    'web_search = """disab\\\n  led"""\n',
    '"\\u0077eb_search" = "disabled"\n',
    '\ufeffweb_search = "disabled"\n',
  ]) {
    writeFileSync(config, original);
    const result = run('install');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /before installing/);
    assert.equal(readFileSync(config, 'utf8'), original);
    assert.ok(!existsSync(join(home, '.moli-web')));
  }
});

test('a project launcher disables native web and exposes only the Moli web actions', t => {
  const {home} = fixture(t);
  const cwd=join(home,'project');
  mkdirSync(cwd);
  const env={HOME:home, MOLI_SEARCH_PROVIDER:'moli', PATH:home+':'+process.env.PATH};
  const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../setup.mjs',import.meta.url)),...args],{env,cwd});
  writeFileSync(join(home, 'codex'), '#!/bin/sh\nprintf "%s\\n" "$@"\n');
  assert.equal(run('install','--scope','project','--client','codex').status, 0);
  const r = spawnSync(join(cwd,'.moli-web/codex'), [], {
    env, cwd, encoding:'utf8'
  });
  assert.equal(r.status,0,r.stderr);
  const flags = r.stdout.trim().split('\n');
  const args = JSON.stringify([realpathSync(join(cwd, '.moli-web/server.mjs')), '--tools', 'web']);
  assert.ok(flags.includes('mcp_servers.moli.args=' + args));
  assert.ok(flags.includes('mcp_servers.moli.required=true'));
  assert.match(r.stdout,/web_search="disabled"/);
  assert.match(r.stdout,/MOLI_SEARCH_PROVIDER="moli"/);
  assert.doesNotMatch(r.stdout,/API_KEY/);
});
test('an unreadable project policy never enables search over an inherited restriction', t => {
  const { home } = fixture(t);
  const parent = join(home, 'repo');
  const cwd = join(parent, 'package');
  mkdirSync(join(parent, '.codex'), {recursive:true});
  mkdirSync(cwd);
  writeFileSync(join(parent, '.codex/config.toml'), 'web_search = "disabled"\n');
  writeFileSync(join(home, 'codex'), '#!/bin/sh\nexit 1\n');
  const env = {HOME:home, PATH:home+':'+process.env.PATH};
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../setup.mjs', import.meta.url)),
    'install', '--scope', 'project', '--client', 'codex'], {env, cwd, encoding:'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const launcher = readFileSync(join(cwd, '.moli-web/codex'), 'utf8');
  assert.match(launcher, /MOLI_SEARCH_PROVIDER="off"/);
  assert.match(launcher, /web_search="disabled"/);
});

test('reader accepts a 0.2 profile but rejects a missing provider on a current profile', (t) => {
  const { home, run } = fixture(t);
  assert.equal(run('install', '--client', 'mcp').status, 0);
  const file = join(home, '.moli-web/mcp.json');
  const manifest = join(home, '.moli-web/install.json');
  const config = JSON.parse(readFileSync(file));
  delete config.mcpServers.moli.env.MOLI_SEARCH_PROVIDER;
  writeFileSync(file, JSON.stringify(config));
  assert.notEqual(run('verify', 'mcp').status, 0);
  const old = JSON.parse(readFileSync(manifest));
  delete old.readerSearch;
  writeFileSync(manifest, JSON.stringify(old));
  const check = run('verify', 'mcp');
  assert.equal(check.status, 0, check.stderr);
  assert.equal(run('fetch', 'https://example.com/').status, 0);
});
test('a misspelled provider stops before downloading or changing the user profile', (t) => {
  const {home, run} = fixture(t, {MOLI_SEARCH_PROVIDER: 'natvie'});
  rmSync(join(home, 'moli'));
  writeFileSync(join(home, 'curl'), '#!/bin/sh\ntouch "$HOME/download-started"\nexit 1\n', {mode: 0o755});
  const before = readdirSync(home);
  const result = run('install', '--client', 'mcp');
  assert.notEqual(result.status, 0);
  assert.deepEqual(readdirSync(home), before);
  assert.match(result.stderr, /Invalid MOLI_SEARCH_PROVIDER/);
});
test('fresh MCP profiles may start empty, and later host edits must survive removal', (t) => {
  for (const initial of ['', ' \n\t', '{"mcpServers":{}}']) {
    const { home, run } = fixture(t);
    const profile = join(home, 'mcp.json');
    writeFileSync(profile, initial);
    for (let i = 0; i < 2; i++) {
      const result = run('install', '--mcp-config', profile);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(JSON.parse(readFileSync(profile)).mcpServers.moli);
    }
    assert.equal(run('uninstall').status, 0);
    assert.equal(readFileSync(profile, 'utf8'), initial);
    assert.equal(run('install', '--mcp-config', profile).status, 0);
    const data = JSON.parse(readFileSync(profile));
    data.mcpServers.other = {command: 'other'};
    writeFileSync(profile, JSON.stringify(data));
    assert.equal(run('uninstall').status, 0);
    assert.deepEqual(JSON.parse(readFileSync(profile)), {mcpServers: {other: {command: 'other'}}});
    writeFileSync(profile, '{"mcpServers":');
    assert.notEqual(run('install', '--mcp-config', profile).status, 0);
    assert.equal(readFileSync(profile, 'utf8'), '{"mcpServers":');
  }
});

test('Codex reports the installed search mode on install and status', (t) => {
  for (const [mode, message] of [
    [undefined, /Codex login search/],
    ['off', /search disabled/i],
    ['moli', /DuckDuckGo/],
    ['openai', /OpenAI Web Search/],
  ]) {
    const {run} = fixture(t, mode ? {MOLI_SEARCH_PROVIDER: mode} : {});
    for (const result of [run('install', '--client', 'codex'), run('status')]) {
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, message);
      if (mode === 'off') assert.doesNotMatch(result.stdout, /DuckDuckGo/);
    }
  }
});

test('repeating the installer updates a selected reader without adding clients or changing search', t => {
  for (const project of [false, true]) {
    const {home, config} = fixture(t);
    const cwd = join(home, 'work');
    mkdirSync(cwd);
    const dir = join(project ? cwd : home, '.moli-web');
    const env = {HOME: home, PATH: home + ':' + process.env.PATH};
    const run = (args, vars = {}) => spawnSync(process.execPath, [
      fileURLToPath(new URL('../setup.mjs', import.meta.url)), 'install',
      ...(project ? ['--scope', 'project'] : []), ...args
    ], {cwd, env: {...env, ...vars}, encoding: 'utf8'});
    assert.equal(run(['--client','codex'], {MOLI_SEARCH_PROVIDER:'off'}).status, 0);
    const path = project ? join(dir,'codex') : config;
    const before = readFileSync(path,'utf8');
    const server = join(dir,'server.mjs');
    const current = readFileSync(server,'utf8');
    writeFileSync(server,'// old release');
    for (let i=0;i<2;i++) {
      const result = run([]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(server,'utf8'), current);
      assert.equal(readFileSync(path,'utf8'), before);
      assert.ok(!existsSync(join(dir,'claude-mcp.json')));
    }
  }
});

test('an interrupted update leaves both runtime files on the old release', t => {
  const {home,run,failWrite} = fixture(t);
  assert.equal(run('install','--client','mcp').status,0);
  const dir = join(home,'.moli-web');
  const server = join(dir,'server.mjs');
  writeFileSync(server,'// previous release');
  failWrite(join(dir,'setup.mjs'));
  assert.equal(readFileSync(server,'utf8'),'// previous release');
});

for (const provider of ['native', 'openai']) {
  test(`updating a 0.3 ${provider} profile preserves the original search setting on removal`, t => {
    const {home, config, run, failWrite} = fixture(t);
    mkdirSync(join(home, '.codex'));
    const original = 'web_search = "live" # personal\n[features]\n';
    const {dir, manifest, old} = legacyProfile(home, config, provider, original);
    failWrite(join(dir,'setup.mjs'));
    assert.equal(readFileSync(config,'utf8'), old);
    assert.equal(JSON.parse(readFileSync(manifest)).codexSearch,provider);
    for (let i=0;i<2;i++) {
      const r=run('install');
      assert.equal(r.status,0,r.stderr);
      const active=readFileSync(config,'utf8');
      assert.match(active,/^web_search = "disabled"$/m);
      const expected = provider === 'native' ? 'codex' : 'openai';
      assert.ok(active.includes('MOLI_SEARCH_PROVIDER = "' + expected + '"'));
      assert.equal(active.includes('"MOLI_OPENAI_API_KEY"'), provider === 'openai');
      assert.doesNotMatch(active,/web_search = "live"/);
    }
    assert.equal(run('uninstall').status,0);
    assert.equal(readFileSync(config,'utf8'),original);
  });
}

test('project search follows the policy Codex applied for that directory', t => {
  for (const [user, effective, expected] of [
    ['disabled', 'live', 'codex'],
    ['disabled', 'cached', 'codex'],
    ['disabled', 'indexed', 'codex'],
    ['live', 'disabled', 'off'],
    ['live', undefined, 'off'],
    ['', null, 'codex'],
  ]) {
    const {home,config} = fixture(t);
    const cwd = join(home, 'workspace');
    mkdirSync(join(home,'.codex'));
    mkdirSync(join(cwd,'.codex'), {recursive:true});
    if (user) writeFileSync(config, 'web_search = "' + user + '"\n');
    if (effective) writeFileSync(join(cwd,'.codex/config.toml'), 'web_search = "' + effective + '"\n');
    writeFileSync(join(home,'codex'), `#!${process.execPath}
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const {method,id,params} = JSON.parse(line);
  if (!id) return;
  if (method === 'initialize') console.log(JSON.stringify({id,result:{}}));
  else if (method === 'config/read' && params.cwd === process.cwd())
    console.log(JSON.stringify({id,result:{config:${JSON.stringify({web_search:effective})}}}));
  else process.exit(1);
});
`);
    const env = {HOME:home, PATH:home+':'+process.env.PATH};
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../setup.mjs',import.meta.url)),
      'install','--scope','project','--client','codex'], {env,cwd,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
    const launcher = readFileSync(join(cwd,'.moli-web/codex'),'utf8');
    assert.ok(launcher.includes('MOLI_SEARCH_PROVIDER="' + expected + '"'));
    assert.ok(launcher.includes('web_search="disabled"'));
  }
});

test('explicit search changes on update apply to all registered readers or none', t => {
  const {home, run, failWrite} = fixture(t);
  const hosts = ['first.json','second.json'].map(name=>join(home,name));
  for (const file of hosts) assert.equal(run('install','--mcp-config',file).status,0);
  const env = {HOME:home, PATH:home+':'+process.env.PATH, MOLI_SEARCH_PROVIDER:'moli'};
  const setup = fileURLToPath(new URL('../setup.mjs',import.meta.url));
  const modes = () => [join(home,'.moli-web/mcp.json'), ...hosts].map(path =>
    JSON.parse(readFileSync(path)).mcpServers.moli.env.MOLI_SEARCH_PROVIDER);
  const result = spawnSync(process.execPath,[setup,'install'],{env,cwd:home,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(modes(),['moli','moli','moli']);
  failWrite(hosts[1],home,[],{MOLI_SEARCH_PROVIDER:'off'});
  assert.deepEqual(modes(),['moli','moli','moli']);
  const off = spawnSync(process.execPath,[setup,'install'],{env:{...env,MOLI_SEARCH_PROVIDER:'off'},cwd:home,encoding:'utf8'});
  assert.equal(off.status,0,off.stderr);
  assert.deepEqual(modes(),['off','off','off']);
  assert.equal(run('verify','mcp').status,0);
  assert.ok(!existsSync(join(home,'.codex/config.toml')));
});

test('Codex can opt into OpenAI and switch back without persisting the secret', t => {
  for (const project of [false,true]) {
    const {home,config} = fixture(t);
    const cwd = join(home,'work');
    mkdirSync(cwd);
    const setup = fileURLToPath(new URL('../setup.mjs',import.meta.url));
    const dir = join(project ? cwd : home, '.moli-web');
    const settings = project ? join(dir,'codex') : config;
    let active;
    for (const provider of ['openai',undefined,'codex',undefined,'moli','off']) {
      if (provider) active=provider;
      const env = {HOME:home,PATH:home+':'+process.env.PATH,MOLI_OPENAI_API_KEY:'private-test-value'};
      if (provider) env.MOLI_SEARCH_PROVIDER=provider;
      const args = [setup,'install',...(project?['--scope','project']:[])];
      if (!existsSync(dir)) args.push('--client','codex');
      const result = spawnSync(process.execPath,args,{env,cwd,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      const text=readFileSync(settings,'utf8');
      assert.match(text,/web_search\s*=\s*"disabled"/);
      assert.ok(text.includes('MOLI_SEARCH_PROVIDER='+JSON.stringify(active)) ||
        text.includes('MOLI_SEARCH_PROVIDER = '+JSON.stringify(active)));
      assert.equal(text.includes('"MOLI_OPENAI_API_KEY"'),active==='openai');
      for(const v of ['OPENAI_BASE_URL','OPENAI_API_KEY','openai_base_url','openai_api_key'])
        assert.equal(text.includes(JSON.stringify(v)),active==='openai');
      assert.equal(text.includes('MOLI_CODEX_HOME'),active==='codex');
      assert.doesNotMatch(readFileSync(join(dir,'mcp.json'),'utf8'),/MOLI_CODEX_HOME|"codex"/);
      for (const path of [settings,join(dir,'mcp.json'),join(dir,'install.json')])
        assert.doesNotMatch(readFileSync(path,'utf8')+result.stdout+result.stderr,/private-test-value/);
    }
  }
});

test('Codex login stays local to Codex and switching off disables all readers', t => {
  const {home,run}=fixture(t);
  const host=join(home,'.workbuddy/mcp.json');
  mkdirSync(join(home,'.workbuddy'),{recursive:true});
  assert.equal(run('install').status,0);
  const dir=join(home,'.moli-web');
  const setup=fileURLToPath(new URL('../setup.mjs',import.meta.url));
  for(const provider of ['moli','codex','off']){
    const env={HOME:home,PATH:home+':'+process.env.PATH,MOLI_SEARCH_PROVIDER:provider};
    const result=spawnSync(process.execPath,[setup,'install'],{env,cwd:home,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const shared=provider==='codex'?'moli':provider;
    for(const f of [host,join(dir,'mcp.json')])
      assert.equal(JSON.parse(readFileSync(f)).mcpServers.moli.env.MOLI_SEARCH_PROVIDER,shared);
    const state=JSON.parse(readFileSync(join(dir,'install.json')));
    assert.equal(state.readerSearch,shared);
    assert.equal(state.codexSearch,provider);
  }
});

test('Claude verification leaves tool selection open and requires a fresh read', t => {
  const { home } = fixture(t);
  const cwd=join(home,'work');
  mkdirSync(cwd);
  const env={HOME:home,PATH:home+':'+process.env.PATH};
  const setup=fileURLToPath(new URL('../setup.mjs',import.meta.url));
  assert.equal(spawnSync(process.execPath,[setup,'install','--scope','project','--client','claude'],{cwd,env}).status,0);
  writeFileSync(join(home,'claude'), `#!${process.execPath}
const args=process.argv.slice(2);
const prompt=args[args.indexOf('-p')+1];
require('node:fs').writeFileSync('asked.json',JSON.stringify({prompt,args}));
`);
  const r=spawnSync(process.execPath,[join(cwd,'.moli-web/setup.mjs'),'verify','claude'],{
    cwd,env,encoding:'utf8'
  });
  const {prompt,args}=JSON.parse(readFileSync(join(cwd,'asked.json')));
  assert.match(prompt,/https:\/\//);
  assert.doesNotMatch(prompt,/moli|webfetch|MCP/i);
  assert.ok(!args.includes('--tools'));
  assert.notEqual(r.status,0,'the client returned success without fetching');
});

test('a configured Mac desktop client works without a global codex command', (t) => {
  const { home, config } = fixture(t);
  const bundle = join(home, 'Applications/ChatGPT.app/Contents/Resources/codex-cli/bin');
  mkdirSync(bundle, { recursive: true });
  const cli = join(bundle, 'codex');
  writeFileSync(cli, '#!/bin/sh\necho desktop\n', { mode: 0o755 });
  mkdirSync(join(home, '.codex'));
  const original = '[desktop]\n';
  writeFileSync(config, original);
  const env = { HOME: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', MOLI_BINARY: join(home, 'moli') };
  const setup = fileURLToPath(new URL('../setup.mjs', import.meta.url));
  const run = (...args) => {
    const r = spawnSync(process.execPath, ['--import',
      "data:text/javascript,Object.defineProperty(process,'platform',{value:'darwin'})", setup, ...args],
      { env, cwd: home, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  run('install');
  assert.match(readFileSync(config, 'utf8'), /\[mcp_servers\.moli\]/);
  assert.equal(run('resolve-codex'), cli);
  env.PATH = home + ':' + env.PATH;
  assert.equal(run('resolve-codex'), join(home, 'codex'));
  run('uninstall');
  assert.equal(readFileSync(config, 'utf8'), original);
});

test('a private browser survives failed upgrades and never replaces a shared Moli', t => {
  const {home,run,config} = fixture(t);
  const other = join(home,'moli');
  const local = join(home,'.local/bin/moli');
  mkdirSync(join(home,'.local/bin'), {recursive:true});
  symlinkSync(other, local);
  writeFileSync(other,'#!/bin/sh\nexit 23\n');
  const app = join(home,'.moli-web');
  const binary = join(app,'bin/moli');
  const install = run('install');
  assert.equal(install.status,0,install.stderr);
  const first = readFileSync(binary);
  for (const path of [config,join(app,'claude-mcp.json'),join(app,'mcp.json')])
    assert.ok(readFileSync(path,'utf8').includes(binary));
  release(home,'2.4.6',600);
  writeFileSync(join(home,'release.tar.gz'),readFileSync(join(home,'release.tar.gz')).subarray(0,32));
  const failed = run('install');
  assert.notEqual(failed.status,0);
  assert.match(failed.stderr,/checksum/i);
  assert.deepEqual(readFileSync(binary),first);
  release(home,'2.4.6',600);
  assert.equal(run('install').status,0);
  assert.notDeepEqual(readFileSync(binary),first);
  assert.equal(run('uninstall').status,0);
  assert.ok(!existsSync(binary));
  assert.equal(readFileSync(local,'utf8'),'#!/bin/sh\nexit 23\n');
});

for (const args of [[], ['--client','codex'], ['--client','claude']])
test('migrate a PATH-based installation without losing search or uninstall settings ' + args.join(' '), t => {
  const {home,config,run} = fixture(t);
  const app = join(home,'.moli-web');
  const old = join(home,'moli');
  const original = 'web_search = "disabled"\n';
  mkdirSync(join(home,'.codex'));
  writeFileSync(config,original);
  const setup = fileURLToPath(new URL('../setup.mjs',import.meta.url));
  const env = {HOME:home, SHELL:'/bin/zsh', PATH:home+':'+process.env.PATH, MOLI_BINARY:old};
  const first = spawnSync(process.execPath,[setup,'install'],{env});
  assert.equal(first.status,0,first.stderr.toString());
  // Older installers did not record whether an existing executable was selected explicitly.
  const manifest = join(app,'install.json');
  const prior = JSON.parse(readFileSync(manifest));
  delete prior.external;
  delete prior.downloaded;
  writeFileSync(manifest, JSON.stringify(prior));
  const update = run('install',...args);
  assert.equal(update.status,0,update.stderr);
  assert.equal(JSON.parse(readFileSync(manifest)).codexSearch,'off');
  for (const f of [config,join(app,'claude-mcp.json'),join(app,'mcp.json')])
    assert.ok(readFileSync(f,'utf8').includes(join(app,'bin/moli')));
  assert.equal(run('uninstall').status,0);
  assert.equal(readFileSync(config,'utf8'),original);
  assert.ok(existsSync(old));
});

test('a current private release needs no binary download on update', t => {
  const {home,run} = fixture(t);
  assert.equal(run('install').status,0);
  const file = join(home,'.moli-web/bin/moli');
  const before = statSync(file).ino;
  const result = run('install');
  assert.equal(result.status,0,result.stderr);
  assert.equal(statSync(file).ino,before);
  writeFileSync(join(home,'curl'),'#!/bin/sh\nexit 22\n');
  const offline = run('install');
  assert.equal(offline.status,0,offline.stderr);
  assert.match(offline.stderr,/keeping/i);
  assert.equal(statSync(file).ino,before);
  assert.equal(readFileSync(join(home,'downloads'),'utf8'),'download\n');
});

test('user-selected browsers survive manager reinstalls, updates and removal even inside bin', t => {
  for (const inside of [false, true]) {
    const { home, config, run } = fixture(t);
    const app = join(home, '.moli-web');
    const file = inside ? join(app, 'bin/moli') : join(home, 'pinned');
    if (inside) mkdirSync(join(app, 'bin'), {recursive: true});
    const body = '#!/bin/sh\nprintf "%0500d" 1\n';
    writeFileSync(file, body, {mode: 0o755});
    const env = {HOME:home, SHELL:'/bin/zsh', PATH:home+':'+process.env.PATH};
    const setup = fileURLToPath(new URL('../setup.mjs', import.meta.url));
    const first = spawnSync(process.execPath,[setup,'install','--client','codex'],
      {env:{...env,MOLI_BINARY:file},encoding:'utf8'});
    assert.equal(first.status,0,first.stderr);
    writeFileSync(join(home,'curl'),'#!/bin/sh\nexit 22\n');
    const again = spawnSync(process.execPath,[join(app,'setup.mjs'),'install'],{env,encoding:'utf8'});
    assert.equal(again.status,0,again.stderr);
    assert.equal(run('install').status,0);
    assert.ok(readFileSync(config,'utf8').includes(file));
    assert.equal(run('uninstall').status,0);
    assert.equal(readFileSync(file,'utf8'),body);
  }
});

test('a browser selected on update applies to every client and survives uninstall', t => {
  const { home, config, run } = fixture(t);
  assert.equal(run('install').status, 0);
  const app = join(home, '.moli-web');
  const file = join(home, 'moli');
  const setup = fileURLToPath(new URL('../setup.mjs', import.meta.url));
  const env = { HOME: home, PATH: home + ':' + process.env.PATH, MOLI_BINARY: file };
  const result = spawnSync(process.execPath, [setup, 'install'], {env, encoding:'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(run('install').status, 0);
  for (const f of [config, join(app, 'claude-mcp.json'), join(app, 'mcp.json')])
    assert.ok(readFileSync(f, 'utf8').includes(file));
  assert.equal(run('uninstall').status, 0);
  assert.ok(existsSync(file));
  assert.ok(!existsSync(join(app, 'bin/moli')));
});

test('diagnostics remain available with damaged portable settings', t => {
  const { home, run } = fixture(t);
  assert.equal(run('install').status, 0);
  const file = join(home, '.moli-web/mcp.json');
  writeFileSync(file, '{');
  for (const action of ['status', 'logs']) {
    const result = run(action);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /mcp.json/);
    assert.equal(readFileSync(file, 'utf8'), '{');
  }
});

test('a damaged Claude registration stops a browser switch before Codex changes', t => {
  const {home, config, run} = fixture(t);
  assert.equal(run('install').status, 0);
  const before = readFileSync(config);
  writeFileSync(join(home,'.moli-web/claude-mcp.json'), '{}');
  const setup = fileURLToPath(new URL('../setup.mjs', import.meta.url));
  const env = {HOME:home, PATH:home+':'+process.env.PATH, MOLI_BINARY:join(home,'moli')};
  const result = spawnSync(process.execPath,[setup,'install'],{env,encoding:'utf8'});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /modified Claude registration.*claude-mcp.json/);
  assert.deepEqual(readFileSync(config), before);
});

test('a fresh install under rate limiting requests a pinned release and rejects an invalid archive', t => {
  const {home, run, config} = fixture(t);
  writeFileSync(join(home, 'curl'), `#!/bin/sh
while [ "$#" -gt 0 ]; do
  case "$1" in
    https://api.github.com/*) exit 22 ;;
    https://github.com/lexmount/moli/releases/download/v*/moli-*.tar.gz) echo "$1" > "$HOME/request" ;;
    -o) printf damaged > "$2"; exit 0 ;;
  esac
  shift
done
`);
  const result = run('install');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /checksum mismatch/);
  assert.match(readFileSync(join(home,'request'),'utf8'), /download\/v\d+\.\d+\.\d+\//);
  assert.ok(!existsSync(config));
});

test('32-bit ARM Linux selects the published hard-float archive when GitHub limits requests', t => {
  const { home } = fixture(t);
  const preload = join(home, 'arm.cjs');
  writeFileSync(preload, `
    Object.defineProperty(process, 'platform', {value:'linux'});
    Object.defineProperty(process, 'arch', {value:'arm'});
  `);
  writeFileSync(join(home, 'curl'), `#!/bin/sh
echo "$@" >> "$HOME/requests"
exit 22
`);
  const setup = fileURLToPath(new URL('../setup.mjs', import.meta.url));
  const result = spawnSync(process.execPath, ['--require',preload,setup,'install','--client','mcp'],
    {env:{HOME:home, PATH:home+':'+process.env.PATH}, encoding:'utf8'});
  assert.notEqual(result.status, 0);
  assert.match(readFileSync(join(home,'requests'),'utf8'), /\/moli-armv7-unknown-linux-gnueabihf\.tar\.gz -o /);
});

test('an update never downgrades an installed browser when release metadata is stale or missing', t => {
  const {home,run} = fixture(t);
  release(home,'2.10.0');
  assert.equal(run('install').status,0);
  const binary = join(home,'.moli-web/bin/moli');
  const original = readFileSync(binary);
  release(home,'2.9.9');
  const result = run('install');
  assert.equal(result.status,0,result.stderr);
  assert.equal(readFileSync(join(home,'downloads'),'utf8'),'download\n');
  assert.deepEqual(readFileSync(binary),original);
  writeFileSync(binary,original.toString().replace('echo "moli 2.10.0"', 'exit 1'));
  writeFileSync(join(home,'curl'),'#!/bin/sh\nexit 22\n');
  const retry = run('install');
  assert.equal(retry.status,0,retry.stderr);
});

test('repeat install repairs a corrupt browser but never publishes an unreadable update', t => {
  const { home, run } = fixture(t);
  assert.equal(run('install').status, 0);
  const binary = join(home, '.moli-web/bin/moli');
  const original = readFileSync(binary);
  writeFileSync(binary, '#!/bin/sh\nexit 1\n');
  const repair = run('install');
  assert.equal(repair.status, 0, repair.stderr);
  assert.deepEqual(readFileSync(binary), original);
  release(home, '2.4.6', 0);
  const rejected = run('install');
  assert.ifError(rejected.error);
  assert.equal(rejected.signal, null);
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.match(readFileSync(join(home, 'rejected-read'), 'utf8'), /^fetch .*https:\/\/example\.com\//);
  assert.deepEqual(readFileSync(binary), original);
});

test('opt-in archive cache survives removal, rejects damage and can be bypassed', t => {
  const {home,run} = fixture(t);
  const fetches = () => readFileSync(join(home,'downloads'),'utf8').trim().split('\n').length;
  const install = (...flags) => {
    const r = run('install', ...flags);
    assert.equal(r.status, 0, r.stderr);
  };
  install('--cache');
  assert.equal(run('uninstall').status, 0);
  install('--cache');
  assert.equal(fetches(), 1);
  install('--redownload');
  assert.equal(fetches(), 2);
  assert.equal(run('uninstall').status, 0);
  const dir = join(home,'.cache/moli-web-fetch');
  const archives = readdirSync(dir).filter(f => f.endsWith('.tar.gz'));
  assert.equal(archives.length, 1);
  writeFileSync(join(dir,archives[0]),'corrupt');
  install('--cache');
  assert.equal(fetches(), 3);
  assert.equal(run('uninstall').status, 0);
  release(home,'2.4.6',600);
  install('--cache');
  assert.equal(fetches(), 4);
  assert.equal(readdirSync(dir).filter(f => f.endsWith('.tar.gz')).length, 1);
});

test('forced redownload keeps client scope and preserves a working browser on failure', t => {
  const {home, config, run} = fixture(t);
  assert.equal(run('install','--client','codex').status, 0);
  const browser = join(home,'.moli-web/bin/moli');
  const before = readFileSync(config);
  const old = statSync(browser).ino;
  const forced = run('install','--redownload');
  assert.equal(forced.status, 0, forced.stderr);
  assert.notEqual(statSync(browser).ino, old);
  const current = statSync(browser).ino;
  assert.ok(!existsSync(join(home,'.moli-web/claude-mcp.json')));
  assert.ok(!existsSync(join(home,'.cache/moli-web-fetch')));
  writeFileSync(join(home,'release.tar.gz'), 'damaged');
  assert.match(run('install','--redownload').stderr, /checksum mismatch/);
  release(home,'2.3.0');
  assert.notEqual(run('install','--redownload').status, 0);
  assert.deepEqual(readFileSync(config),before);
  assert.equal(statSync(browser).ino, current);
});

test('verification distinguishes a client failure from an unsuccessful page read', t => {
  const {home,run} = fixture(t);
  writeFileSync(join(home,'.bashrc'), '');
  assert.equal(run('install','--client','claude').status, 0);
  const cli = join(home,'claude');
  writeFileSync(cli,'#!/bin/sh\nexit 17\n');
  const verify = () => spawnSync(process.execPath,[join(home,'.moli-web/setup.mjs'),'verify','claude'],
    {env:{HOME:home,PATH:home+':'+process.env.PATH,SHELL:'/bin/bash'},encoding:'utf8'});
  const failed = verify();
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /verification client exited: 17/);
  writeFileSync(cli, `#!${process.execPath}
const id = process.argv.join(' ').match(/check=([0-9a-f-]+)/)[1];
require('node:fs').appendFileSync(process.env.HOME+'/.moli-web/claude-last.json.jsonl',
  JSON.stringify({check:id,ok:false,action:'WebFetch',at:new Date().toISOString()})+'\\n');
`);
  const rejected = verify();
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.match(rejected.stderr, /received the request but could not read/);
  writeFileSync(cli,readFileSync(cli,'utf8').replace('ok:false','ok:true') + '\nprocess.exitCode = 17;\n');
  const late = verify();
  assert.equal(late.status, 1);
  assert.match(late.stderr, /client exited: 17.*read succeeded/);
});

test('cache flags work after client options and never write to an unsafe directory', t => {
  const {home,run} = fixture(t);
  const dir = join(home,'.cache/moli-web-fetch');
  mkdirSync(dir, {recursive:true});
  chmodSync(dir,0o777);
  const unsafe = run('install','--cache','--client','mcp');
  assert.notEqual(unsafe.status, 0);
  assert.match(unsafe.stderr, /cache directory/);
  assert.deepEqual(readdirSync(dir), []);
  chmodSync(dir,0o700);
  const safe = run('install','--client','mcp','--cache');
  assert.equal(safe.status, 0, safe.stderr);
  const forced = run('install','--client','mcp','--redownload');
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(readFileSync(join(home,'downloads'),'utf8'),'download\ndownload\n');
  assert.notEqual(run('install','--redownload','--cache').status, 0);
});
