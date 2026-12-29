import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compact, incomplete, part } from '../server.mjs';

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
test('install is repeatable and uninstall restores both clients', () => {
  const home = mkdtempSync(join(tmpdir(), 'moli-setup-')), bin = join(home, 'bin'); mkdirSync(bin); mkdirSync(join(home, '.codex'));
  for (const [name, body] of [['claude', ''], ['codex', ''], ['moli', 'printf "%0500d" 1']]) { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); }
  const rc = 'export A=1\n', config = 'web_search = "live"\nmodel = "m"\n\n[features]\nx = true\n';
  writeFileSync(join(home, '.zshrc'), rc); writeFileSync(join(home, '.codex/config.toml'), config);
  const env = { ...process.env, HOME: home, CODEX_HOME: join(home, '.codex'), SHELL: '/bin/zsh', MOLI_BINARY: join(bin, 'moli'), PATH: `${bin}:${process.env.PATH}` };
  const go = (a) => { const r = spawnSync(process.execPath, [join(root, 'setup.mjs'), a], { env }); assert.equal(r.status, 0, r.stderr.toString()); };
  go('install'); const once = readFileSync(join(home, '.codex/config.toml'), 'utf8'); go('install');
  assert.equal(readFileSync(join(home, '.codex/config.toml'), 'utf8'), once); assert.equal(once.match(/^web_search/gm).length, 1);
  const active = spawnSync('/bin/bash', ['-c', '. "$HOME/.zshrc"; . "$HOME/.zshrc"; printf %s "$PATH"'], {env});
  const route = join(home, '.moli-web/shims');
  assert.equal(active.stdout.toString(), route + ':' + env.PATH);
  const extra = join(home, '.moli-web', 'notes');
  writeFileSync(extra, 'keep');
  go('uninstall');
  assert.equal(readFileSync(extra, 'utf8'), 'keep');
  assert.equal(readFileSync(join(home, '.zshrc'), 'utf8'), rc); assert.equal(readFileSync(join(home, '.codex/config.toml'), 'utf8'), config);
});

test('tool status identifies the reader without disclosing URLs or page content', () => {
  const home = mkdtempSync(join(tmpdir(), 'moli-status-'));
  const binary = join(home, 'moli');
  writeFileSync(binary, '#!/bin/sh\nprintf "sample-body%0500d" 0\n', { mode: 0o755 });
  const dir = join(home, '.moli-web');
  mkdirSync(dir);
  const status = join(dir, 'last-call.json');
  const env = { ...process.env, HOME: home, MOLI_WEB_STATUS: status, MOLI_BINARY: binary };
  for (const tools of ['fetch', 'web']) {
    const id = '66d166d8-e44e-4e16-a3a7-c091b60d4bbc';
    for (const [url, check] of [
      ['https://example.org/?private=query'], ['file:///private'],
      ['https://example.com/?check=' + id + '&', id],
      ['https://example.com?check=' + id, id],
      ['https://example.com/?check=' + id + '#', id],
      ['https://example.com/?check=' + id + '&#', id],
      ['https://example.com/?check=' + id + '&check=' + id],
      ['https://example.com/?check=' + id + '#Environment', id],
      ['https://example.com/?moli_check=' + id + '#private?x=1', id],
      ['https://example.com/#?check=' + id],
      ['https://example.com/?check=' + id + '&extra=1#private'],
      ['https://example.com/other?check=' + id],
      ['https://example.org/?check=' + id],
      ['https://example.com/?check=' + id + '&private=value'],
    ]) {
      const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tools === 'web' ? 'web' : 'web_fetch', arguments: tools === 'web' ? { action:'open', url } : { url } } };
      const child = spawnSync(process.execPath, [join(root, 'server.mjs'), '--tools', tools], { input: JSON.stringify(request) + '\n', env });
      assert.equal(child.status, 0, child.stderr.toString());
      const result = JSON.parse(child.stdout).result;
      const success = url.startsWith('https:');
      assert.equal(result.isError, !success);
      assert.equal(result._meta.provider, 'Moli Web Fetch');
      const line = spawnSync(join(root, 'install.sh'), ['status'], { env }).stdout.toString();
      assert.match(line, success ? /Moli Web Fetch  OK/ : /Moli Web Fetch  FAILED/);
      assert.equal(JSON.parse(readFileSync(status)).check, check);
      assert.doesNotMatch(readFileSync(status, 'utf8'), /private|Environment|sample-body|example.org/);
      if (success && tools === 'fetch') assert.match(result.content[0].text, /^sample-body/);
    }
  }
});

test('verification screens are not readable article content', () => {
  for (const title of ['Verifying visitor request...', '正在确认你是不是机器人！']) {
    assert.equal(incomplete('# ' + title + '\n' + 'Please wait. '.repeat(40)), true);
  }
});

test('a large embedded image cannot turn a bot check into a successful fetch', () => {
  const binary = join(mkdtempSync(join(tmpdir(), 'moli-check-')), 'moli');
  writeFileSync(binary, '#!/bin/sh\nprintf "# 正在确认你是不是机器人！\\n![challenge](data:image/png;base64,%07000d)" 0\n', { mode: 0o755 });
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'web_fetch', arguments: { url: 'https://example.org' } } };
  const child = spawnSync(process.execPath, [join(root, 'server.mjs'), '--tools', 'fetch'], {
    input: JSON.stringify(request) + '\n', env: { ...process.env, MOLI_BINARY: binary },
  });
  assert.equal(JSON.parse(child.stdout).result.isError, true);
});
