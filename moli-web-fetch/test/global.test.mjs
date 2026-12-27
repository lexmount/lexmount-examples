import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'new user '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, SHELL: '/bin/zsh', PATH: home + ':' + process.env.PATH };
  for (const name of ['codex', 'claude', 'moli'])
    writeFileSync(join(home, name), '#!/bin/sh\nprintf "%0500d" 1\n', { mode: 0o755 });
  const vs = join(home, process.platform === 'darwin' ? 'Library/Application Support' : '.config', 'Code/User');
  mkdirSync(vs, { recursive: true });
  const run = (...args) =>
    spawnSync(process.execPath, [fileURLToPath(new URL('../setup.mjs', import.meta.url)), ...args], {
      env,
      cwd: home,
      encoding: 'utf8',
    });
  return { home, run, settings: join(vs, 'settings.json'), config: join(home, '.codex/config.toml') };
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
  assert.match(run('logs').stdout, /Moli Web Fetch  OK  open  12 ms/);
  assert.notEqual(run('verify', 'codex').status, 0);
});
