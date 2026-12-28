import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

test('one Codex tool, no secondary model or implicit search, including failed reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-'));
  const binary = join(dir, 'moli');
  writeFileSync(binary, `#!/bin/sh
if [ -n "$MOLI_OPENAI_API_KEY$OPENAI_API_KEY" ]; then exit 1; fi
echo "$@" >> "$LOG"
case "$*" in
  *duckduckgo*) echo '## [Example](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2F&amp;rut=x)'
    echo '[Snippet](https://duckduckgo.com/l/?uddg=example)'
    echo '## [Unsafe](javascript:bad)' ;;
  *missing*) exit 22 ;;
  *) printf "word %0600d" 1 ;;
esac`, {mode:0o755});
  writeFileSync(join(dir, 'codex'), '#!/bin/sh\necho secondary >> "$LOG"\n', {mode:0o755});
  const url = 'https://example.org/';
  const requests = [null, {action:'open',url}, {action:'find',url,find:'word'}, {action:'open',url:url+'missing'},
    {action:'search',query:'a & b'}, {action:'open',query:'oops'}, {action:'find',url}, {action:'search',query:' '}];
  const input = requests.map((args,id)=>JSON.stringify({jsonrpc:'2.0',id,method:id?'tools/call':'tools/list',params:{name:'web',arguments:args}})).join('\n')+'\n';
  const LOG = join(dir,'calls');
  const child = spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)),'--tools','web'],
    { input, env:{MOLI_SEARCH_PROVIDER:"moli",MOLI_BINARY:binary,PATH:dir,LOG,
      OPENAI_API_KEY:'unrelated'} });
  assert.equal(child.status,0,child.stderr.toString());
  const rows = child.stdout.toString().trim().split('\n').map(JSON.parse).sort((a,b)=>a.id-b.id).map(r=>r.result);
  assert.deepEqual(rows[0].tools.map(t=>t.name),['web']);
  assert.deepEqual(rows.slice(1).map(r=>r.isError),[false,false,true,false,true,true,true]);
  assert.match(rows[4].content[0].text,/Example.*https:\/\/example.org\//s);
  assert.doesNotMatch(rows[4].content[0].text,/Unsafe/);
  const calls=readFileSync(LOG,'utf8');
  assert.equal(calls.match(/duckduckgo/g)?.length,1);
  assert.match(calls,/a%20%26%20b/);
  assert.doesNotMatch(calls,/secondary/);
});

test('the optional OpenAI search sends only the query to the Codex search endpoint', async t => {
  const { searchOpenAI } = await import('../server.mjs');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ output: 'Example (https://example.org/)\n\uE200cite\uE202turn0search0\uE201', encrypted_output: 'opaque' }));
  });
  const query = 'example & test';
  const text = await searchOpenAI(query, 'sk-proj-example');
  assert.equal(text, 'Example (https://example.org/)');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/alpha/search');
  const options = calls[0].options;
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Authorization, 'Bearer sk-proj-example');
  const body = JSON.parse(options.body);
  assert.deepEqual(body.commands, { search_query: [{ q: query }] });
  assert.equal(body.input, undefined);
  assert.doesNotMatch(options.body, /sk-proj/);
});

test('search fails closed without a key or with an unknown provider', () => {
  for (const provider of ['openai', 'unexpected']) {
    const args = { action:'search', query:'example' };
    const input = JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name:'web',arguments:args}})+'\n';
    const child = spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)), '--tools','web'],
      {input,env:{MOLI_SEARCH_PROVIDER:provider, PATH:''}});
    const result = JSON.parse(child.stdout).result;
    assert.equal(result.isError, true);
    assert.match(result.content[0].text,provider !== 'openai' ? /MOLI_SEARCH_PROVIDER/ : /API_KEY/);
  }
});

test('a project key alone never enables reader search', () => {
  const input = [ {method:'tools/list',id:1}, {method:'tools/call',id:2,params:{name:'web',arguments:{action:'search',query:'example'}}} ].map(x=>JSON.stringify(x)).join('\n')+'\n';
  const r = spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)),'--tools','web'],
    {input,encoding:'utf8',env:{MOLI_OPENAI_API_KEY:'unused'}});
  const [list,call]=r.stdout.trim().split('\n').map(JSON.parse).sort((a,b)=>a.id-b.id);
  const schema=list.result.tools[0].inputSchema.properties;
  assert.deepEqual(schema.action.enum,['open','find']);
  assert.ok(!schema.query);
  assert.equal(call.result.isError,true);
  assert.match(call.result.content[0].text,/not provided/);
});
