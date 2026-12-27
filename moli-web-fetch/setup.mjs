#!/usr/bin/env node
// Adds or removes Moli web reading for Claude Code and Codex. Claude Code needs a launch-time environment variable.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = homedir(), DIR = join(HOME, '.moli-web'), HERE = dirname(fileURLToPath(import.meta.url));
const CODEX = join(process.env.CODEX_HOME || join(HOME, '.codex'), 'config.toml'), STATE = join(DIR, 'codex-previous.json');
const STATUS = join(DIR, 'last-call.json'); // Previous shared status, for upgrades.
const CX = join(DIR, 'codex-last.json'), CC = join(DIR, 'claude-last.json');
const BEGIN = '# >>> moli-web-fetch >>>', END = '# <<< moli-web-fetch <<<';
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const strip = (s) => s.replace(new RegExp(`\\n?${BEGIN}[\\s\\S]*?${END}\\n?`, 'g'), '\n').replace(/^\n+/, '');
const has = (c) => { try { return execFileSync('/bin/sh', ['-c', `command -v ${c}`]).toString().trim(); } catch { return ''; } };
// The PATH entry survives Node upgrades; process.execPath can be a versioned directory.
const NODE = has('node') || process.execPath;
function save(file, text) { mkdirSync(dirname(file), { recursive: true }); const t = `${file}.moli-tmp`; writeFileSync(t, text, { mode: 0o600 }); renameSync(t, file); }
const rcFiles = () => ['.zshrc', '.bashrc'].map((f) => join(HOME, f)).filter((f) => existsSync(f) || f.endsWith((process.env.SHELL || 'zsh').split('/').pop() + 'rc'));

function claudeOn(moli) {
  writeFileSync(join(DIR, 'claude-mcp.json'), JSON.stringify({ mcpServers: { moli: { command: NODE, args: [join(DIR, 'server.mjs'), '--tools', 'fetch'], env: { MOLI_BINARY: moli, MOLI_WEB_STATUS: CC } } } }, null, 2));
  // Claude Code accepts a replacement page reader only from its launch environment, together with --mcp-config.
  const block = `${BEGIN}
function claude {
  case "\${1:-}" in
    mcp|plugin|plugins|update|upgrade|install|doctor|auth|login|logout|setup-token|agents|help|--help|-h|--version|-v) command claude "$@" ;;
    *) CLAUDE_CODE_WEBFETCH_MCP_TOOL='{"server":"moli","tool":"web_fetch"}' command claude "--mcp-config=$HOME/.moli-web/claude-mcp.json" "$@" ;;
  esac
}
${END}
`;
  for (const f of rcFiles()) { const old = strip(read(f)); writeFileSync(f, old + (old && !old.endsWith('\n') ? '\n' : '') + block); }
}
const claudeOff = () => { for (const f of rcFiles()) if (read(f).includes(BEGIN)) writeFileSync(f, strip(read(f))); };

function codexOff() {
  let text = read(CODEX);
  if (!text.includes(BEGIN)) return;
  text = strip(text);
  const before = existsSync(STATE) ? JSON.parse(read(STATE)).web_search : null;
  save(CODEX, before ? `${before}\n${text}` : text);
}
function codexOn(moli) {
  codexOff();
  const text = read(CODEX);
  if (/^\s*\[mcp_servers\.moli\]/m.test(text)) throw new Error(`${CODEX} already defines mcp_servers.moli; rename it first.`);
  const at = text.search(/^\s*\[/m), top = at < 0 ? text : text.slice(0, at), rest = at < 0 ? '' : text.slice(at);
  const line = top.match(/^[ \t]*web_search\s*=.*$/m)?.[0] || null;
  writeFileSync(STATE, JSON.stringify({ web_search: line }));
  const kept = line ? top.replace(line + '\n', '').replace(line, '') : top;
  const q = JSON.stringify;
  save(CODEX, `${BEGIN}\nweb_search = "disabled"\n${END}\n${kept}${rest}${(kept + rest).endsWith('\n') || !(kept + rest) ? '' : '\n'}${BEGIN}
[mcp_servers.moli]
command = ${q(NODE)}
args = [${q(join(DIR, 'server.mjs'))}, "--tools", "web"]
env = { MOLI_BINARY = ${q(moli)}, MOLI_WEB_STATUS = ${q(CX)} }
env_vars = ["MOLI_SEARCH_PROVIDER", "MOLI_OPENAI_API_KEY"]
omit_tools_from = ["deferred"]
${END}\n`);
}

const action = process.argv[2] || 'install';
if (action === 'status') {
  const clients = [['Codex', CX], ['Claude Code', CC]];
  if (!clients.some(([, file]) => existsSync(file))) clients.push(['Legacy', STATUS]);
  let found = false;
  for (const [name, file] of clients) {
    const last = read(file);
    if (!last) continue;
    const r = JSON.parse(last);
    console.log(`${name}  ${r.at}  ${r.provider}  ${r.ok ? 'OK' : 'FAILED'}  ${r.ms} ms` + (r.tokens ? `  ${r.tokens} tokens` : ''));
    found = true;
  }
  if (!found) console.log('No tool calls recorded yet.');
} else if (action === 'uninstall') {
  claudeOff(); codexOff();
  for (const file of [STATE, STATUS, CX, CC, join(DIR, 'setup.mjs'), join(DIR, 'claude-mcp.json'), join(DIR, 'server.mjs')]) {
    rmSync(file, { force: true });
  }
  console.log('Removed. Open a new terminal to use the built-in tools again.');
} else if (action === 'install') {
  const local = join(HOME, '.local/bin/moli'), moli = process.env.MOLI_BINARY || has('moli') || (existsSync(local) ? local : '');
  if (!moli) { console.error('Moli was not found.'); process.exit(1); }
  if (!has('codex') && !has('claude')) throw new Error('Neither Claude Code nor Codex was found.');
  if (has('codex') && /^\s*\[mcp_servers\.moli\]/m.test(strip(read(CODEX))))
    throw new Error(`${CODEX} already defines mcp_servers.moli; rename it first.`);
  process.env.MOLI_BINARY = moli;
  const { readPage } = await import('./server.mjs');
  try { await readPage('https://example.com/'); } catch (e) { console.error(`Moli could not read a test page: ${e.message}`); process.exit(1); }
  mkdirSync(DIR, { recursive: true });
  if (HERE !== DIR) for (const file of ['server.mjs','setup.mjs']) copyFileSync(join(HERE,file),join(DIR,file));
  const done = [];
  if (has('codex')) { codexOn(moli); done.push('Codex'); }
  if (has('claude')) { claudeOn(moli); done.push('Claude Code'); }
  if (has('codex') && !process.env.MOLI_OPENAI_API_KEY && process.env.MOLI_SEARCH_PROVIDER !== 'moli')
    console.log('Codex search needs MOLI_OPENAI_API_KEY or MOLI_SEARCH_PROVIDER=moli. Reading URLs needs neither.');
  console.log(`Moli Web Fetch enabled for ${done.join(' and ')}. Open a new terminal. Run node ~/.moli-web/setup.mjs status after a request.`);
} else throw new Error('Usage: ./install.sh [install|status|uninstall]');
