#!/usr/bin/env node
// MCP server (stdio, no dependencies): reads web pages with a local Moli browser.
//   --tools fetch          Claude Code: WebFetch calls it for the page and keeps its own paging.
//   --tools web   Any stdio MCP host: open and find, with optional keyword search.
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { constants, openSync, closeSync, fstatSync, readFileSync, readdirSync, renameSync, existsSync, realpathSync, appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const MOLI = process.env.MOLI_BINARY || 'moli';
const openai = process.env.MOLI_SEARCH_PROVIDER === 'openai';
const login = process.env.MOLI_SEARCH_PROVIDER === 'codex';
const externalSearch = login || openai || process.env.MOLI_SEARCH_PROVIDER === 'moli';
function searchInfo() {
  if (login) return { label: 'Codex login search', hint: ' Search with the local Codex account only when needed.' };
  if (openai) return { label: 'OpenAI Web Search', hint: ' Search OpenAI by keyword only when needed.' };
  if (externalSearch) return { label: 'Moli Web Search', hint: ' Search DuckDuckGo by keyword only when needed.' };
  return { label: 'Web Search', hint: ' Keyword search is disabled.' };
}
const PAGE_CHARS = 20000;
const CACHE_MS = 15 * 60 * 1000;
const CHALLENGE = /making sure you.{0,3}re not a bot|正在确认你是不是机器人|verifying visitor request|just a moment\.\.\.|checking your browser|verify you are human|complete the following challenge/i;

function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.MOLI_CODEX_HOME;
    for (const name of Object.keys(env))
      if (/^(MOLI_)?OPENAI_(API_KEY|BASE_URL)$/i.test(name)) delete env[name];
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: Buffer.alloc(0), err: e.code === 'ENOENT' ? `${command} is not installed` : String(e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out: Buffer.concat(out), err: Buffer.concat(err).toString() }); });
  });
}

// Keep every link, but drop what costs tokens without helping a reader.
export function compact(markdown, url) {
  const origin = new URL(url).origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return markdown
    .replace(/!\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/\[\s*\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, '')
    .replace(new RegExp(`\\]\\(${origin}(?=/)`, 'g'), '](')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const visible = (md) => md.replace(/\]\([^)]*\)/g, ']').replace(/\s+/g, ' ').trim();
export const incomplete = (md) => visible(md).length < 400 || (visible(md).length < 6000 && CHALLENGE.test(md));

async function moliMarkdown(url, wait, timeoutMs) {
  return run(MOLI, ['fetch', '--dump', 'markdown', '--wait', wait, '--timeout-ms', String(timeoutMs),
    '--fail-with-body', ...(process.env.MOLI_ALLOW_PRIVATE === '1' ? [] : ['--block-private-networks']), url], timeoutMs + 5000);
}

// Files rather than pages: Moli returns the original bytes when no dump format is chosen.
async function rawFile(url) {
  const r = await run(MOLI, ['fetch', '--fail', '--timeout-ms', '20000', '--block-private-networks', url], 25000);
  if (r.code !== 0) throw new Error(reason(r));
  if (r.out.subarray(0, 5).toString() === '%PDF-') {
    const dir = mkdtempSync(join(tmpdir(), 'moli-pdf-'));
    try {
      writeFileSync(join(dir, 'a.pdf'), r.out);
      const text = await run('pdftotext', ['-layout', join(dir, 'a.pdf'), '-'], 20000);
      if (text.code !== 0) throw new Error('This is a PDF. Install pdftotext (poppler) to read PDFs.');
      return text.out.toString();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (r.out.includes(0)) throw new Error(`Binary file (${r.out.length} bytes); there is no text to read.`);
  return r.out.toString();
}

const reason = (r) => (r.err.match(/Reason: (.+)/)?.[1] || r.err.trim().split('\n').pop() || `Moli exited with code ${r.code}`).slice(0, 300);

const cache = new Map();
export async function readPage(url) {
  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http and https addresses can be read.');
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text;
  let r = await moliMarkdown(url, 'done', 20000);
  let text = r.out.toString();
  if (/raw download/.test(r.err)) text = await rawFile(url);
  else {
    // Fast path returned a shell or a waiting page: let the page settle once and keep the better result.
    if (!/not installed|private/.test(r.err) && incomplete(text)) {
      const settled = await moliMarkdown(url, 'domstable', 15000);
      const next = settled.out.toString();
      if (visible(next).length > visible(text).length || (CHALLENGE.test(text) && next && !CHALLENGE.test(next))) { r = settled; text = next; }
    }
    if (!visible(text)) throw new Error(r.code === 0 ? 'The page has no readable text.' : reason(r));
    if (visible(text).length < 6000 && CHALLENGE.test(text)) throw new Error('The site returned a bot check instead of the page.');
    if (r.code === 22) throw new Error(reason(r));
    text = compact(text, url);
  }
  cache.set(url, { at: Date.now(), text });
  return text;
}

export function part(text, { offset = 0, find }) {
  let start = Math.max(0, offset | 0);
  if (find) {
    const at = text.toLowerCase().indexOf(find.toLowerCase(), start);
    if (at < 0) return `"${find}" does not appear after character ${start}. The page has ${text.length} characters.`;
    start = Math.max(0, at - 500);
  }
  const body = text.slice(start, start + PAGE_CHARS), end = start + body.length;
  const more = end < text.length ? ` Continue with offset ${end}, or jump with find.` : '';
  return `[characters ${start}-${end} of ${text.length}.${more} Links starting with / belong to the page's site.]\n\n${body}`;
}

// Moli's keyword search recipe reads public result pages directly.
function results(markdown) {
  const hits = new Map();
  for (const block of markdown.split(/^## /m).slice(1)) {
    const match = block.match(/^\[(.+)\]\((https?:\/\/[^\s]+)\)/);
    if (!match) continue;
    try {
      const link = new URL(match[2].replaceAll('&amp;', '&'));
      const target = link.hostname === 'duckduckgo.com' ? new URL(link.searchParams.get('uddg')) : link;
      if (!/^https?:$/.test(target.protocol) || target.username || target.password) continue;
      const snippet = block.match(/^\[([^!\n].*?)\]\(https?:\/\//gm)?.at(-1)?.split('](')[0].slice(1, 501);
      hits.set(target.href, [match[1], target.href, snippet].filter(Boolean).join('\n'));
      if (hits.size === 8) break;
    } catch { /* Ignore malformed links. */ }
  }
  if (!hits.size && CHALLENGE.test(markdown)) throw new Error('DuckDuckGo requested human verification. Open and find still work with a supplied URL.');
  if (!hits.size) throw new Error('No readable DuckDuckGo results. The engine may be blocked or have no matches.');
  return [...hits.values()].join('\n\n');
}

// Same standalone search request as the Codex search client. Never send
// conversation history, page content or the host's ambient API key.
function loginHeaders() {
  let fd;
  try {
    fd = openSync(join(process.env.MOLI_CODEX_HOME, 'auth.json'),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== process.getuid() || (st.mode & 0o077) || st.size > 1048576)
      throw Error();
    const { auth_mode, tokens } = JSON.parse(readFileSync(fd, 'utf8'));
    if (auth_mode !== 'chatgpt' || !tokens?.access_token || !tokens.account_id) throw Error();
    return { Authorization: 'Bearer ' + tokens.access_token, 'ChatGPT-Account-Id': tokens.account_id };
  } catch {
    throw Error('Codex login search needs a private auth.json from a ChatGPT login. Check Codex login or switch to moli.');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function projectSearch() {
  // Never send a dedicated key to an unrelated ambient proxy, or vice versa.
  const env = process.env;
  const dedicated = env.MOLI_OPENAI_API_KEY || env.MOLI_OPENAI_BASE_URL;
  const upper = env.OPENAI_API_KEY || env.OPENAI_BASE_URL;
  const lower = env.openai_api_key || env.openai_base_url;
  if (!dedicated && upper && lower) throw Error('Choose one casing for the OpenAI key and base URL.');
  const key = (dedicated ? env.MOLI_OPENAI_API_KEY : env.OPENAI_API_KEY || env.openai_api_key)?.trim();
  if (!key) throw Error('Set OPENAI_API_KEY or MOLI_OPENAI_API_KEY before starting Codex.');
  const base = dedicated ? env.MOLI_OPENAI_BASE_URL : env.OPENAI_BASE_URL || env.openai_base_url;
  let url;
  try {
    url = new URL(base ?? 'https://api.openai.com/v1');
    if (url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(url.href)) throw Error();
  } catch {
    throw Error('Use an HTTPS OpenAI base URL without credentials, query or fragment.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/alpha/search';
  return { endpoint: url.href, auth: { Authorization: 'Bearer ' + key } };
}

async function searchOpenAI(query) {
  const { endpoint, auth } = login
    ? { endpoint: 'https://chatgpt.com/backend-api/codex/alpha/search', auth: loginHeaders() }
    : projectSearch();
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(), model: login ? 'gpt-6.3-astra' : 'gpt-6-luna', commands: { search_query: [{ q: query }] },
        settings: { external_web_access: true }, max_output_tokens: 1800,
      }),
    });
  } catch {
    throw Error('Could not reach OpenAI search.');
  }
  if (login && response.status === 401) throw Error('Codex login expired (HTTP 401). Sign in again in Codex.');
  if (!response.ok) throw Error('OpenAI search returned HTTP ' + response.status);
  const data = await response.json().catch(() => null);
  // Private citation handles do not resolve in an MCP session.
  const links = typeof data?.output === 'string'
    ? data.output.replace(/\uE200cite\uE202[^\uE201]*\uE201/g, '').trim() : '';
  if (!links) throw Error('OpenAI returned no search results.');
  return links;
}

const supplied = value => value !== undefined && value !== null;

async function web(a) {
  if (a.action === 'search') {
    if (!externalSearch) throw new Error('Search is not provided by this reader. Install with MOLI_SEARCH_PROVIDER=moli to enable search.');
    if (typeof a.query !== 'string' || !a.query.trim() || a.url || a.find || supplied(a.offset))
      throw new Error('Search requires a query only.');
    if (openai || login) return searchOpenAI(a.query.trim());
    const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(a.query.trim());
    const r = await moliMarkdown(url, 'done', 15000);
    if (r.code !== 0) throw new Error(reason(r));
    return results(r.out.toString());
  }
  if (!['open','find'].includes(a.action) || typeof a.url !== 'string' || supplied(a.query) ||
      (a.action === 'find' ? typeof a.find !== 'string' || !a.find.trim() : supplied(a.find)))
    throw new Error('Use open with a URL, or find with a URL and the text to locate.');
  return part(await readPage(a.url), a);
}

const readOnly = { readOnlyHint: true, openWorldHint: true };
function toolList(unified) {
  const url = { type: 'string', description: 'Full http(s) address of the page' };
  if (!unified) return [{ name: 'web_fetch', title: 'Moli Web Fetch', description: 'Read a web page in a real browser and return it as Markdown.',
    inputSchema: { type: 'object', properties: { url }, required: ['url'] }, annotations: readOnly, _meta: { 'anthropic/maxResultSizeChars': 500000 } }];
  return [{ name: 'web', title: 'Moli Web Fetch', description: 'Use this browser for every URL open and find, including JavaScript pages and URLs from search results. Use offset to continue a long page.' +
    searchInfo().hint,
    inputSchema: { type: 'object', properties: {
      action: { type: 'string', enum: externalSearch ? ['open', 'find', 'search'] : ['open', 'find'] }, url,
      find: { type: 'string', description: 'Text to locate on the page (find only)' },
      offset: { type: 'integer', minimum: 0, description: 'Character offset for open or find' },
      ...(externalSearch ? {query: { type: 'string', description: 'Keywords for search only' }} : {}),
    }, required: externalSearch ? ['action'] : ['action', 'url'], additionalProperties: false }, annotations: readOnly }];
}

async function main() {
  const unified = process.argv[process.argv.indexOf('--tools') + 1] === 'web';
  const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
  for await (const line of createInterface({ input: process.stdin })) {
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id === undefined) continue;
    const ok = (result) => send({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') ok({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} },
      ...(unified && !externalSearch ? { instructions: 'Use moli web for open and find. Keyword search is disabled.' } : {}),
      serverInfo: { name: 'moli', title: 'Moli Web Fetch', version: '0.5.0' } });
    else if (m.method === 'ping') ok({});
    else if (m.method === 'tools/list') ok({ tools: toolList(unified) });
    else if (m.method === 'tools/call') (async () => {
      const a = m.params?.arguments || {}, started = Date.now(); let text, isError = false;
      const provider = unified && a.action === 'search'
        ? searchInfo().label
        : 'Moli Web Fetch';
      try {
        if (unified && m.params.name === 'web') text = await web(a);
        else if (!unified && m.params.name === 'web_fetch') text = await readPage(String(a.url || ''));
        else throw new Error(`Unknown tool: ${m.params.name}`);
      } catch (e) { isError = true; text = `${provider} failed: ${e.message}`; }
      const status = { provider, ok: !isError, ms: Date.now() - started };
      if (process.env.MOLI_WEB_STATUS) {
        const file = process.env.MOLI_WEB_STATUS, at = new Date().toISOString();
        const log = file + '.' + at.slice(0,10) + '.jsonl';
        const action = !unified ? 'WebFetch' : ['open','find','search'].includes(a.action) ? a.action : 'invalid';
        // A fragment selects a position within the probe page. Never store it in a receipt.
        const page = typeof a.url === 'string' ? a.url.split('#', 1)[0] : '';
        const check = /^https:\/\/example\.com\/?\?&*(?:moli_)?check=([a-f0-9-]{36})&*$/.exec(page)?.[1];
        const line = JSON.stringify({ ...status, at, action, chars:text.length, check }) + '\n';
        try {
          // UTC day files let concurrent servers append without renaming a live journal.
          const firstWrite = !existsSync(log);
          appendFileSync(log, line, { mode:0o600 });
          const tmp = file + '.' + process.pid;
          writeFileSync(tmp, line, { mode:0o600 });
          renameSync(tmp, file);
          if (firstWrite) {
            const cutoff = new Date(Date.parse(at)-86400000).toISOString().slice(0,10);
            for (const name of readdirSync(dirname(file))) {
              if (!name.startsWith(basename(file)+'.')) continue;
              const suffix = name.slice(basename(file).length+1);
              if (/^\d{4}-\d\d-\d\d\.jsonl$/.test(suffix) && suffix < cutoff)
                rmSync(join(dirname(file),name),{force:true});
            }
          }
        } catch { console.error('Moli Web Fetch could not save the tool receipt.'); }
      }
      if (process.env.MOLI_WEB_LOG) appendFileSync(process.env.MOLI_WEB_LOG, JSON.stringify({ tool: m.params.name, input: a, ok: !isError, ms: Date.now() - started, chars: text.length, ...(isError ? { error: text } : {}) }) + '\n');
      ok({ content: [{ type: 'text', text }], isError, _meta: status });
    })();
    else send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  }
}
if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
