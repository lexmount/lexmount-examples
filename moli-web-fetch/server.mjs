#!/usr/bin/env node
// MCP server (stdio, no dependencies): reads web pages with a local Moli browser.
//   --tools fetch          Claude Code: WebFetch calls it for the page and keeps its own paging.
//   --tools fetch,search   Codex: replaces the built-in web tool, so it also pages and searches.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MOLI = process.env.MOLI_BINARY || 'moli';
const PAGE_CHARS = 20000;
const CACHE_MS = 15 * 60 * 1000;
const CHALLENGE = /making sure you.{0,3}re not a bot|正在确认你是不是机器人|just a moment\.\.\.|checking your browser|verify you are human|complete the following challenge/i;

function run(command, args, timeoutMs, input) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.stdin.on('error', () => {});
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: Buffer.alloc(0), err: e.code === 'ENOENT' ? `${command} is not installed` : String(e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out: Buffer.concat(out), err: Buffer.concat(err).toString() }); });
    child.stdin.end(input);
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
export const incomplete = (md) => visible(md).length < 400 || (md.length < 6000 && CHALLENGE.test(md));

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
    if (text.length < 6000 && CHALLENGE.test(text)) throw new Error('The site returned a bot check instead of the page.');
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

// Each engine's own result markup, read inside the page. "Unwrap" turns redirect links into the real address.
const PICK = (row, link, title, text) => `(() => [...document.querySelectorAll(${JSON.stringify(row)})].map((r) => {
  const a = r.querySelector(${JSON.stringify(link)}); if (!a) return null;
  const clean = (n) => (n?.textContent || '').replace(/\\s+/g, ' ').trim();
  return { url: a.href, title: clean(r.querySelector(${JSON.stringify(title)}) || a), snippet: clean(r.querySelector(${JSON.stringify(text)})) };
}).filter(Boolean))()`;
const ENGINES = [
  ['DuckDuckGo', (q) => `https://html.duckduckgo.com/html/?q=${q}`, PICK('.result:not(.result--ad)', 'a.result__a', 'a.result__a', '.result__snippet')],
  ['Brave', (q) => `https://search.brave.com/search?q=${q}`, PICK('.snippet[data-type="web"]', 'a[href^="http"]', '.title, .search-snippet-title', '.generic-snippet .content, .snippet-description, .generic-snippet')],
  ['Yahoo', (q) => `https://search.yahoo.com/search?p=${q}`, PICK('#web .algo', '.compTitle a, h3 a', 'h3', '.compText')],
];
export function unwrap(address) {
  const u = new URL(address);
  const inner = u.searchParams.get('uddg') || u.pathname.match(/\/RU=([^/]+)/)?.[1];
  return inner ? decodeURIComponent(inner) : u.href;
}
export async function search(query) {
  if (!query.trim()) throw new Error('The search query is empty.');
  const failures = [];
  for (const [name, address, script] of ENGINES) {
    const r = await run(MOLI, ['fetch', '--eval', script, '--timeout-ms', '10000', address(encodeURIComponent(query))], 13000);
    let rows = [];
    try { rows = JSON.parse(r.out.toString()).map((x) => ({ ...x, url: unwrap(x.url) })).slice(0, 8); } catch { /* reported below */ }
    if (rows.length) return `Results from ${name}:\n\n` + rows.map((x, i) => `${i + 1}. ${x.title.slice(0, 160)}\n   ${x.url}\n   ${x.snippet.slice(0, 300)}`).join('\n');
    failures.push(`${name}: ${r.code ? reason(r) : 'no results or a bot check'}`);
  }
  throw new Error(`No search engine answered (${failures.join('; ')}).`);
}

const readOnly = { readOnlyHint: true, openWorldHint: true };
function toolList(withSearch) {
  const url = { type: 'string', description: 'Full http(s) address of the page' };
  if (!withSearch) return [{ name: 'web_fetch', description: 'Read a web page in a real browser and return it as Markdown.',
    inputSchema: { type: 'object', properties: { url }, required: ['url'] }, annotations: readOnly, _meta: { 'anthropic/maxResultSizeChars': 500000 } }];
  return [
    { name: 'web_fetch', description: 'Read a web page, including content loaded by JavaScript. Returns Markdown in parts; use offset to continue or find to jump to a phrase. Use this for any URL instead of curl.',
      inputSchema: { type: 'object', properties: { url, offset: { type: 'integer', description: 'Character to start from' }, find: { type: 'string', description: 'Jump to this text' } }, required: ['url'] }, annotations: readOnly },
    { name: 'web_search', description: 'Search the web. Returns titles, addresses and snippets; read a result with web_fetch.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }, annotations: readOnly }];
}

async function main() {
  const withSearch = (process.argv[process.argv.indexOf('--tools') + 1] || '').includes('search');
  const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
  for await (const line of createInterface({ input: process.stdin })) {
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id === undefined) continue;
    const ok = (result) => send({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') ok({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'moli', version: '0.1.0' } });
    else if (m.method === 'ping') ok({});
    else if (m.method === 'tools/list') ok({ tools: toolList(withSearch) });
    else if (m.method === 'tools/call') (async () => {
      const a = m.params?.arguments || {}, started = Date.now(); let text, isError = false;
      try {
        if (m.params.name === 'web_search' && withSearch) text = await search(String(a.query || ''));
        else if (m.params.name === 'web_fetch') { const page = await readPage(String(a.url || '')); text = withSearch ? part(page, a) : page; }
        else throw new Error(`Unknown tool: ${m.params.name}`);
      } catch (e) { isError = true; text = `Could not read this with Moli: ${e.message}`; }
      if (process.env.MOLI_WEB_LOG) appendFileSync(process.env.MOLI_WEB_LOG, JSON.stringify({ tool: m.params.name, input: a, ok: !isError, ms: Date.now() - started, chars: text.length, ...(isError ? { error: text } : {}) }) + '\n');
      ok({ content: [{ type: 'text', text }], isError });
    })();
    else send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
