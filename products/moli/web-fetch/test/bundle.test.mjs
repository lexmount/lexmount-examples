import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('a downloaded installer works without the repo, leaves independent receipts and rolls back', t => {
  const home = mkdtempSync(join(tmpdir(), 'example home '));
  t.after(() => rmSync(home, {recursive:true,force:true}));
  const bin = join(home,'bin'), dir = join(home,'.moli-web');
  mkdirSync(bin);
  const env = {...process.env, HOME:home, CODEX_HOME:join(home,'.codex'), SHELL:'/bin/zsh',
    PATH:bin+':'+process.env.PATH, MOLI_BINARY:join(bin,'moli')};
  const run = (cmd,args,input) => {
    const p = spawnSync(cmd,args,{cwd:home,input,env,encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);
    return p.stdout;
  };
  for (const name of ['claude','codex','moli'])
    writeFileSync(join(bin,name),'#!/bin/sh\nprintf "%0500d" 1\n',{mode:0o755});
  const file = join(home,'install-moli.sh');
  writeFileSync(file, run(process.execPath,[fileURLToPath(new URL('../bundle.mjs',import.meta.url))]));
  assert.match(run('sh',[file]), /Moli Web Fetch/);
  rmSync(file);
  const config = JSON.parse(readFileSync(join(dir,'claude-mcp.json'))).mcpServers.moli;
  const codex = readFileSync(join(env.CODEX_HOME,'config.toml'),'utf8');
  const ccPath = config.env.MOLI_WEB_STATUS;
  const cxPath = JSON.parse(codex.match(/MOLI_WEB_STATUS = (".*?")/)[1]);
  assert.notEqual(ccPath,cxPath);
  for (const [path,tools] of [[ccPath,'fetch'],[cxPath,'web']]) {
    const list = JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n';
    const {result} = JSON.parse(run(process.execPath,[join(dir,'server.mjs'),'--tools',tools],list));
    assert.equal(result.tools[0].name, tools === 'web' ? 'web' : 'web_fetch');
    assert.equal(result.tools[0].title, 'Moli Web Fetch');
    env.MOLI_WEB_STATUS=path;
    run(process.execPath,[join(dir,'server.mjs'),'--tools',tools],
      JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tools==='web'?'web':'web_fetch',arguments:{...(tools==='web'?{action:'open'}:{}),url:'https://example.org'}}})+'\n');
  }
  const manage = join(dir,'setup.mjs');
  const status = run(process.execPath,[manage,'status']);
  for (const name of ['Claude Code','Codex']) assert.match(status,new RegExp(name+'.*Moli Web Fetch  OK'));
  assert.match(run(process.execPath,[manage,'uninstall']), /Moli Web Fetch/);
  assert.ok(!existsSync(join(home,'.zshrc')));
  assert.ok(!existsSync(join(env.CODEX_HOME,'config.toml')));
});
