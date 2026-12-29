import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, symlinkSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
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

test('retired and unknown search providers never send a query', () => {
  for (const provider of ['native', 'unexpected']) {
    const args = { action:'search', query:'example' };
    const input = JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name:'web',arguments:args}})+'\n';
    const child = spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)), '--tools','web'],
      {input,env:{MOLI_SEARCH_PROVIDER:provider, PATH:''}});
    const result = JSON.parse(child.stdout).result;
    assert.equal(result.isError, true);
    assert.match(result.content[0].text,/MOLI_SEARCH_PROVIDER/);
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

test('a search challenge is reported without falling back to a host or a second model', t => {
  const dir = mkdtempSync(join(tmpdir(), 'web-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const binary = join(dir,'moli');
  writeFileSync(binary, '#!/bin/sh\necho "Please complete the following challenge to confirm this search was made by a human."\n', {mode:0o755});
  const params = {name:'web', arguments:{action:'search', query:'example'}};
  const result = spawnSync(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url)),'--tools','web'], {
    input:JSON.stringify({id:1,method:'tools/call',params})+'\n', encoding:'utf8',
    env:{PATH:'',MOLI_SEARCH_PROVIDER:'moli',MOLI_BINARY:binary}
  });
  const {result:reply}=JSON.parse(result.stdout);
  assert.equal(reply.isError,true);
  assert.match(reply.content[0].text,/DuckDuckGo.*verification/);
});

test('OpenAI pairs each endpoint with its key and sends just the keyword search command', t => {
  const dir = mkdtempSync(join(tmpdir(), 'official-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const fake = join(dir,'check.cjs');
  writeFileSync(fake, `
    const assert = require('node:assert/strict');
    global.fetch = async (url,opts) => {
      assert.equal(url,process.env.EXPECTED || 'https://api.openai.com/v1/alpha/search');
      assert.equal(opts.redirect,'error');
      assert.equal(opts.headers.Authorization,'Bearer test-project');
      const body = JSON.parse(opts.body);
      const q = body.commands.search_query[0].q;
      assert.deepEqual(body.commands,{search_query:[{q}]});
      assert.ok(!body.input && !body.messages);
      if (q === 'denied') return new Response('test-project', {status:403});
      return Response.json({output: 'Kubernetes (https://kubernetes.io/)\\n\\uE200cite\\uE202turn0search0\\uE201'});
    };
  `);
  const input = ['docs','denied'].map((query,id)=>JSON.stringify({id,method:'tools/call',params:{
    name:'web',arguments:{action:'search',query}
  }})).join('\n')+'\n';
  function call(vars) {
    const r = spawnSync(process.execPath,['--require',fake,fileURLToPath(new URL('../server.mjs',import.meta.url)), '--tools','web'],
      {input,encoding:'utf8',env:{MOLI_SEARCH_PROVIDER:'openai',PATH:'',...vars}});
    assert.equal(r.status,0,r.stderr);
    assert.doesNotMatch(r.stdout+r.stderr,/test-project|Bearer /);
    return r.stdout.trim().split('\n').map(JSON.parse).sort((a,b)=>a.id-b.id).map(r=>r.result);
  }
  assert.match(call({})[0].content[0].text,/MOLI_OPENAI_API_KEY/);
  const EXPECTED='https://relay.example/prefix/v1/alpha/search';
  for(const vars of [
    {OPENAI_API_KEY:'test-project'},
    {OPENAI_API_KEY:'test-project',OPENAI_BASE_URL:'https://relay.example/prefix/v1/',EXPECTED},
    {openai_api_key:'test-project',openai_base_url:'https://relay.example/prefix/v1',EXPECTED},
    {MOLI_OPENAI_API_KEY:'test-project',MOLI_OPENAI_BASE_URL:'https://relay.example/prefix/v1',EXPECTED},
  ]) assert.equal(call(vars)[0].isError,false);
  assert.match(call({OPENAI_API_KEY:'test-project',openai_base_url:'https://unrelated.example'})[0].content[0].text,/casing/);
  assert.match(call({OPENAI_API_KEY:'test-project',MOLI_OPENAI_BASE_URL:'https://unrelated.example'})[0].content[0].text,/MOLI_OPENAI_API_KEY/);
  for(const base of ['http://relay.example','https://user:secret@relay.example','https://relay.example/?secret','not a url'])
    assert.match(call({OPENAI_API_KEY:'test-project',OPENAI_BASE_URL:base})[0].content[0].text,/HTTPS/);
  const [ok,denied]=call({MOLI_OPENAI_API_KEY:'test-project',OPENAI_API_KEY:'other',OPENAI_BASE_URL:'https://unrelated.example'});
  assert.equal(ok.isError,false,ok.content[0].text);
  assert.match(ok.content[0].text,/https:\/\/kubernetes.io/);
  assert.doesNotMatch(ok.content[0].text,/turn0search0/);
  assert.equal(denied.isError,true);
  assert.match(denied.content[0].text,/OpenAI.*403/);
});

test('Codex login beta uses only the local ChatGPT account and never falls back', t => {
  const home = mkdtempSync(join(tmpdir(),'login-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const fake=join(home,'check.cjs');
  writeFileSync(fake,`
    global.fetch = async (url,opts) => {
      const assert = require('node:assert/strict');
      assert.equal(url,'https://chatgpt.com/backend-api/codex/alpha/search');
      assert.equal(opts.redirect,'error');
      assert.equal(opts.headers.Authorization,'Bearer test-token');
      assert.equal(opts.headers['ChatGPT-Account-Id'],'workspace');
      assert.deepEqual(JSON.parse(opts.body).commands,{search_query:[{q:'example'}]});
      assert(!opts.body.includes('test-token'));
      return new Response(JSON.stringify({output:'example.org'}),{status:+process.env.STATUS});
    };
  `);
  const input = JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',
    params:{name:'web',arguments:{action:'search',query:'example'}}})+'\n';
  function call(status=200){
    const child=spawnSync(process.execPath,['--require',fake,fileURLToPath(new URL('../server.mjs',import.meta.url)),'--tools','web'],
      {input,encoding:'utf8',env:{HOME:home,PATH:'',MOLI_CODEX_HOME:home,MOLI_SEARCH_PROVIDER:'codex',
        STATUS:String(status),OPENAI_BASE_URL:'https://relay.example',MOLI_OPENAI_API_KEY:'other'}});
    assert.doesNotMatch(child.stdout+child.stderr,/test-token|workspace/);
    return JSON.parse(child.stdout).result.content[0].text;
  }
  assert.match(call(),/Codex login/);
  const file=join(home,'auth.json');
  writeFileSync(file,JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:'test-token',account_id:'workspace'}}),{mode:0o600});
  assert.match(call(),/example.org/);
  assert.match(call(401),/401/);
  assert.match(call(302),/302/);
  chmodSync(file,0o644);
  assert.match(call(),/private auth.json/);
  rmSync(file);
  symlinkSync(fake,file);
  assert.match(call(),/private auth.json/);
});
