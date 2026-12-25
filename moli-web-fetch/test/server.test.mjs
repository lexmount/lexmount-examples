import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compact, incomplete, part, unwrap } from '../server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('compact keeps links and drops image addresses', () => {
  assert.equal(compact('![Logo](https://a.com/l.png)\n[Docs](https://a.com/docs?a=1&amp;b=2) [Other](https://b.com/x)', 'https://a.com/'), 'Logo\n[Docs](/docs?a=1&b=2) [Other](https://b.com/x)');
});
test('short pages and waiting pages are retried', () => {
  assert.ok(incomplete('')); assert.ok(incomplete('Making sure you\'re not a bot! ' + 'x '.repeat(500))); assert.ok(!incomplete('word '.repeat(200)));
});
test('long pages continue by offset and jump by text', () => {
  const page = 'a'.repeat(25000) + 'NEEDLE' + 'b'.repeat(10000);
  assert.match(part(page, {}), /offset 20000/); assert.match(part(page, { find: 'needle' }), /NEEDLE/); assert.match(part(page, { find: 'absent' }), /does not appear/);
});
test('search redirects resolve to the real address', () => {
  assert.equal(unwrap('https://duckduckgo.com/l/?uddg=https%3A%2F%2Fa.com%2Fx'), 'https://a.com/x');
});
test('install is repeatable and uninstall restores both clients', () => {
  const home = mkdtempSync(join(tmpdir(), 'moli-setup-')), bin = join(home, 'bin'); mkdirSync(bin); mkdirSync(join(home, '.codex'));
  for (const [name, body] of [['claude', ''], ['codex', ''], ['moli', 'printf "%0500d" 1']]) { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); }
  const rc = 'export A=1\n', config = 'web_search = "live"\nmodel = "m"\n\n[features]\nx = true\n';
  writeFileSync(join(home, '.zshrc'), rc); writeFileSync(join(home, '.codex/config.toml'), config);
  const env = { ...process.env, HOME: home, CODEX_HOME: join(home, '.codex'), SHELL: '/bin/zsh', MOLI_BINARY: join(bin, 'moli'), PATH: `${bin}:${process.env.PATH}` };
  const go = (a) => { const r = spawnSync(process.execPath, [join(root, 'setup.mjs'), a], { env }); assert.equal(r.status, 0, r.stderr.toString()); };
  go('install'); const once = readFileSync(join(home, '.codex/config.toml'), 'utf8'); go('install');
  assert.equal(readFileSync(join(home, '.codex/config.toml'), 'utf8'), once); assert.equal(once.match(/^web_search/gm).length, 1);
  assert.equal(readFileSync(join(home, '.zshrc'), 'utf8').match(/function claude/g).length, 1);
  go('uninstall');
  assert.equal(readFileSync(join(home, '.zshrc'), 'utf8'), rc); assert.equal(readFileSync(join(home, '.codex/config.toml'), 'utf8'), config);
});
