#!/usr/bin/env node
// MCP server (stdio, no dependencies): reads web pages with a local Moli browser.
//   --tools fetch          Claude Code: WebFetch calls it for the page and keeps its own paging.
//   --tools fetch,search   Codex: replaces the built-in web tool, so it also pages and searches.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, realpathSync, appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MOLI = process.env.MOLI_BINARY || 'moli';
const PAGE_CHARS = 20000;
const CACHE_MS = 15 * 60 * 1000;
const CHALLENGE = /making sure you.{0,3}re not a bot|正在确认你是不是机器人|verifying visitor request|just a moment\.\.\.|checking your browser|verify you are human|complete the following challenge/i;

function run(command, args, timeoutMs, input, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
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

// Read the native search events, never the model's summary.
export function searchResults(events) {
  const last = events.at(-1);
  if (last?.type !== 'turn.completed' || !last.usage) throw new Error('Codex search did not complete.');
  const calls = events.filter(e => e.type === 'item.completed' && e.item.type === 'web_search');
  if (calls.length !== 1 || calls[0].item.action?.type !== 'search')
    throw new Error('Expected one native search without opening pages.');
  const hits = (calls[0].item.results || []).filter(r => /^https?:\/\//i.test(r.url)).slice(0, 8);
  if (!hits.length) throw new Error('No web links returned by Codex search.');
  const tokens = last.usage.input_tokens + last.usage.output_tokens;
  const text = hits.map((r, i) => `${i + 1}. ${r.title || r.domain}\n   ${r.url}\n   ${r.snippet || ''}`).join('\n');
  return { tokens, text };
}

export async function search(query) {
  if (!query.trim()) throw new Error('The search query is empty.');
  const dir = mkdtempSync(join(tmpdir(), 'moli-search-'));
  try {
    const prompt = 'Run exactly one web search for the literal query in the JSON string below. Do not open or follow any result or URL. Reply only OK. Query: ' + JSON.stringify(query);
    const r = await run('codex', ['exec', '--ignore-user-config', '--json', '--ephemeral', '--skip-git-repo-check',
      '-s', 'read-only', '--disable', 'shell_tool', '-c', 'web_search="live"', '-c', 'model_reasoning_effort="low"', '-'], 45000, prompt, dir);
    if (r.code !== 0) throw new Error('Native search failed. Check codex login status and account limits.');
    const events = r.out.toString().trim().split('\n').map(line => JSON.parse(line));
    try { return searchResults(events); }
    catch (error) {
      const usage = events.at(-1)?.usage;
      if (usage) error.tokens = usage.input_tokens + usage.output_tokens;
      throw error;
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const readOnly = { readOnlyHint: true, openWorldHint: true };
function toolList(withSearch) {
  const url = { type: 'string', description: 'Full http(s) address of the page' };
  if (!withSearch) return [{ name: 'web_fetch', title: 'Moli Web Fetch', description: 'Read a web page in a real browser and return it as Markdown.',
    inputSchema: { type: 'object', properties: { url }, required: ['url'] }, annotations: readOnly, _meta: { 'anthropic/maxResultSizeChars': 500000 } }];
  return [
    { name: 'web_fetch', title: 'Moli Web Fetch', description: 'Read a web page, including content loaded by JavaScript. Returns Markdown in parts; use offset to continue or find to jump to a phrase. Use this for any URL instead of curl.',
      inputSchema: { type: 'object', properties: { url, offset: { type: 'integer', description: 'Character to start from' }, find: { type: 'string', description: 'Jump to this text' } }, required: ['url'] }, annotations: readOnly },
    { name: 'web_search', title: 'OpenAI Search via Codex', description: 'Search the web. Returns titles, addresses and snippets; read a result with web_fetch.',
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
      const a = m.params?.arguments || {}, started = Date.now(); let text, tokens, isError = false;
      try {
        if (m.params.name === 'web_search' && withSearch) ({ text, tokens } = await search(String(a.query || '')));
        else if (m.params.name === 'web_fetch') { const page = await readPage(String(a.url || '')); text = withSearch ? part(page, a) : page; }
        else throw new Error(`Unknown tool: ${m.params.name}`);
      } catch (e) { isError = true; tokens = e.tokens; text = `${m.params.name === 'web_search' ? 'Codex search' : 'Moli fetch'} failed: ${e.message}`; }
      const provider = m.params.name === 'web_search' ? 'OpenAI Search via Codex' : 'Moli Web Fetch';
      const status = { provider, ok: !isError, ms: Date.now() - started, tokens };
      if (process.env.MOLI_WEB_STATUS) {
        try { writeFileSync(process.env.MOLI_WEB_STATUS, JSON.stringify({ ...status, at: new Date().toISOString() }) + '\n', { mode: 0o600 }); }
        catch { /* status is optional */ }
      }
      if (process.env.MOLI_WEB_LOG) appendFileSync(process.env.MOLI_WEB_LOG, JSON.stringify({ tool: m.params.name, tokens, input: a, ok: !isError, ms: Date.now() - started, chars: text.length, ...(isError ? { error: text } : {}) }) + '\n');
      ok({ content: [{ type: 'text', text }], isError, _meta: status });
    })();
    else send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  }
}
if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
