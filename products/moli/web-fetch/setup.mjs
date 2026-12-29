#!/usr/bin/env node
import {
  mkdtempSync,
  realpathSync,
  accessSync,
  constants,
  statSync,
  readdirSync,
  lstatSync,
  rmdirSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  chmodSync,
  copyFileSync,
} from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = homedir(),
  HERE = dirname(fileURLToPath(import.meta.url));
const [action = 'install', ...args] = process.argv.slice(2);
const modes = action === 'install' ? args.filter(arg => ['--cache','--redownload'].includes(arg)) : [];
if (modes.length > 1) throw Error('Choose either --cache or --redownload.');
const [mode] = modes;
if (mode) args.splice(args.indexOf(mode), 1);
const forceDownload = mode === '--redownload';
const scoped = args.indexOf('--scope');
const explicitProject = action === 'install' && scoped >= 0 && args[scoped + 1] === 'project';
if (explicitProject) args.splice(scoped, 2);
const globalDir = join(realpathSync(HOME), '.moli-web');
const existingProject = HERE.endsWith('/.moli-web') && HERE !== globalDir;
const project = explicitProject || existingProject;
let DIR = join(HOME, '.moli-web');
if (explicitProject) DIR = join(process.cwd(), '.moli-web');
else if (existingProject) DIR = HERE;
const refresh = action === 'install' && args.length === 0 &&
  HERE !== DIR && existsSync(join(DIR, 'install.json'));
if (refresh && !lstatSync(DIR).isDirectory()) throw Error('Expected an installation directory.');
if (project && (DIR === globalDir || (HERE !== DIR && existsSync(DIR) && !refresh)))
  throw Error('Choose a project without an existing .moli-web directory.');
const config = join(process.env.CODEX_HOME || join(HOME, '.codex'), 'config.toml');
const editor = join(
  process.platform === 'darwin'
    ? join(HOME, 'Library/Application Support')
    : process.env.XDG_CONFIG_HOME || join(HOME, '.config'),
  'Code/User/settings.json',
);
const launcher = join(DIR, 'codex'),
  shim = join(DIR, 'shims', 'claude'),
  editorWrapper = join(DIR, 'claude-vscode'),
  wrapper = join(DIR, project ? 'claude' : 'claude-wrapper'),
  mcp = join(DIR, 'claude-mcp.json');
const state = join(DIR, 'codex-previous.json'),
  managed = join(DIR, 'bin/moli');
const CX = join(DIR, 'codex-last.json'),
  CC = join(DIR, 'claude-last.json');
const begin = '# >>> moli-web-fetch >>>',
  end = '# <<< moli-web-fetch <<<';
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
function has(name) {
  const folders = (process.env.PATH || '').split(':').filter(Boolean);
  if (name === 'codex' && process.platform === 'darwin' &&
      (existsSync(config) || existsSync(join(dirname(config), 'auth.json')))) {
    for (const apps of [join(HOME, 'Applications'), '/Applications']) {
      folders.push(join(apps, 'ChatGPT.app/Contents/Resources/codex-cli/bin'),
                   join(apps, 'Codex.app/Contents/Resources'));
    }
  }
  for (const folder of folders) {
    const candidate = resolve(folder, name);
    try {
      accessSync(candidate, constants.X_OK);
      const real = realpathSync(candidate);
      if (/\/\.moli-web(?:\/shims)?$/.test(dirname(real)) || !statSync(real).isFile()) continue;
      return candidate;
    } catch {
      continue;
    }
  }
  return '';
}
const node = has('node') || process.execPath,
  q = JSON.stringify;
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
let writes;
function save(f, s) {
  const target = f;
  if (staging) f = outputPath(f);
  mkdirSync(dirname(f), { recursive: true });
  if (existsSync(f) && lstatSync(f).isSymbolicLink()) f = realpathSync(f);
  const tmp = f + '.moli-' + randomUUID();
  try {
    writeFileSync(tmp, s, { mode: existsSync(f) ? statSync(f).mode & 0o777 : 0o600 });
    renameSync(tmp, f);
    writes?.set(target, s);
  } finally {
    rmSync(tmp, { force: true });
  }
}
const rcs = project
  ? []
  : ['.zshrc', '.bashrc', '.bash_profile', '.bash_login', '.profile'].map((f) => join(HOME, f));
const strip = (s) => s.replace(/^# >>> moli-web-fetch >>>\n[\s\S]*?^# <<< moli-web-fetch <<<\n?/gm, '');
const cleanEditor = (s) => s.replace(/\n\/\/ >>> moli-web-fetch >>>\n.*\n\/\/ <<< moli-web-fetch <<<\n/, '');
const setting = 'claudeCode.claudeProcessWrapper';
function editorText() {
  const raw = read(editor);
  const text = cleanEditor(raw) || '{}';
  if (
    text !== (raw || '{}') &&
    ![wrapper, editorWrapper].some(
      (path) =>
        raw.includes('\n' + q(setting) + ': ' + q(path) + '\n// <<<') ||
        raw.includes('\n' + q(setting) + ': ' + q(path) + ',\n// <<<'),
    )
  )
    throw Error('Modified Claude launcher in ' + editor);
  if (text.includes(setting) || text.includes('CLAUDE_CODE_WEBFETCH_MCP_TOOL'))
    throw Error('Existing Claude launcher or WebFetch override in ' + editor);
  const start = text.match(/^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*\{/)?.[0];
  if (!start || !text.includes('}')) throw Error('Check JSON in ' + editor);
  const rest = text.slice(start.length);
  const comma = /^\s*}/.test(rest.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')) ? '' : ',';
  return (
    start +
    '\n// >>> moli-web-fetch >>>\n' +
    q(setting) +
    ': ' +
    q(editorWrapper) +
    comma +
    '\n// <<< moli-web-fetch <<<\n' +
    rest
  );
}
function shellFiles() {
  const files = rcs
    .slice(0, 2)
    .filter((f) => existsSync(f) || f.endsWith((process.env.SHELL || 'zsh').split('/').pop() + 'rc'));
  const login = rcs.slice(2).find(existsSync);
  if (!login && process.env.SHELL?.endsWith('/bash')) files.push(rcs[2]);
  if (login && (login !== rcs[4] || process.env.SHELL?.endsWith('/bash'))) files.push(login);
  return files;
}
function claudeOn(moli, settings) {
  save(
    mcp,
    q({
      mcpServers: {
        moli: {
          command: node,
          args: [join(DIR, 'server.mjs'), '--tools', 'fetch'],
          env: { MOLI_BINARY: moli, MOLI_WEB_STATUS: CC },
        },
      },
    }),
  );
  const resolveCli = `binary=$(${project ? 'node' : quote(node)} ${quote(join(DIR, 'setup.mjs'))} resolve-claude)`;
  function launcherFile(file, select) {
    save(
      file,
      `#!/bin/sh
set -eu
${select}
export CLAUDE_CODE_WEBFETCH_MCP_TOOL='{"server":"moli","tool":"web_fetch"}'
exec "$binary" ${quote('--mcp-config=' + mcp)} "$@"
`,
    );
    chmodSync(outputPath(file), 0o700);
  }
  // Terminal arguments are always user input. Only the extension supplies an executable.
  launcherFile(wrapper, resolveCli);
  if (project) return;
  if (settings)
    launcherFile(
      editorWrapper,
      `case "\${1:-}" in
  /*/claude) binary=$1; shift ;;
  *) ${resolveCli} ;;
esac`,
    );
  if (settings) save(editor, settings);
  // PATH is inherited by processes that do not import shell functions.
  save(
    shim,
    `#!/bin/sh
set -eu
case "\${1:-}" in
  mcp|plugin|plugins|update|upgrade|install|doctor|auth|login|logout|setup-token|agents|help|--help|-h|--version|-v)
    ${resolveCli}
    exec "$binary" "$@" ;;
  *) exec ${quote(wrapper)} "$@" ;;
esac
`,
  );
  chmodSync(shim, 0o700);
  const block = `${begin}
case "$PATH" in
  "$HOME/.moli-web/shims:"*) ;;
  *) export PATH="$HOME/.moli-web/shims:$PATH" ;;
esac
${end}
`;
  const files = shellFiles();
  for (const f of files) {
    const old = strip(read(f));
    save(f, old + (old && !old.endsWith('\n') ? '\n' : '') + block);
  }
}
const searchBlock = begin + '\nweb_search = "disabled"\n' + end + '\n';
const requested = process.env.MOLI_SEARCH_PROVIDER;
if (action === 'install' && requested && !['off', 'moli', 'openai', 'codex'].includes(requested))
  throw Error('Invalid MOLI_SEARCH_PROVIDER. Use moli, codex, openai or off.');
function originalConfig() {
  const raw = read(config);
  if (!raw.includes(begin) && !raw.includes(end) && !existsSync(state)) return raw;
  const text = raw.replaceAll('\r\n', '\n');
  const prev = JSON.parse(read(state) || '{}');
  const blocks = [...text.matchAll(/^# >>> moli-web-fetch >>>\n[\s\S]*?^# <<< moli-web-fetch <<<\n/gm)];
  const count = prev.native ? 1 : 2;
  const last = blocks[count - 1];
  const server = last?.[0];
  if (
    !existsSync(state) ||
    blocks.length !== count ||
    text.split(begin).length !== count + 1 ||
    text.split(end).length !== count + 1 ||
    (!prev.native && (blocks[0][0] !== searchBlock ||
    tomlEntries(text.slice(0, blocks[0].index)).some(entry => /^\s*\[/.test(entry.text)))) ||
    !server.startsWith(begin + '\n[mcp_servers.moli]\n') ||
    (prev.server && server !== prev.server)
  )
    throw Error('Check modified Moli blocks in ' + config);
  let restored = text.slice(0, last.index) + text.slice(last.index + server.length);
  if (!prev.native) restored =
    restored.slice(0, blocks[0].index) +
    (prev.web_search ? prev.web_search + '\n' : '') +
    restored.slice(blocks[0].index + searchBlock.length);
  if (prev.noNewline && restored.endsWith('\n')) restored = restored.slice(0, -1);
  return raw.includes('\r\n') ? restored.replaceAll('\n', '\r\n') : restored;
}
function codexOff() {
  if (project) return;
  const restored = originalConfig();
  if (!existsSync(state)) return;
  if (!restored && JSON.parse(read(state)).created) rmSync(config);
  else save(config, restored);
  rmSync(state);
}
// Keep offsets into the original file. A physical line inside a TOML string
// or array is not a setting, even when it looks exactly like a table header.
function tomlEntries(text) {
  const entries = [];
  let start = 0, quote = '', depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (quote[0] === '"' && c === '\\') i++;
      else if (text.startsWith(quote, i)) {
        i += quote.length - 1;
        // TOML allows one or two literal quotes just before the closing triple.
        if (quote.length === 3) while (text[i + 1] === c) i++;
        quote = '';
      }
    } else if (c === '#') {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (c === '"' || c === "'") {
      quote = text.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      i += quote.length - 1;
    } else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === '\n' && !depth) {
      entries.push({index: start, text: text.slice(start, i).replace(/\r$/, '')});
      start = i + 1;
    }
  }
  if (quote || depth) throw Error('Unfinished TOML value in ' + config);
  if (start < text.length) entries.push({index: start, text: text.slice(start)});
  return entries;
}
function searchAssignment(text) {
  // Do not prepend a setting before a BOM or duplicate an escaped key.
  if (text.startsWith('\ufeff')) throw Error('Save ' + config + ' as UTF-8 without a BOM before installing.');
  for (const entry of tomlEntries(text)) {
    if (/^\s*\[/.test(entry.text)) break;
    if (/^[ \t]*"[^"\\]*\\/.test(entry.text))
      throw Error('Use unescaped root setting names in ' + config + ' before installing.');
    const key = entry.text.match(/^[ \t]*(?:web_search|"web_search"|'web_search')[ \t]*=[ \t]*/);
    if (!key) continue;
    // TOML trims one newline immediately after a triple quote.
    const rest = entry.text.slice(key[0].length);
    const value = rest.match(/^(?:("""|''')(?:\r?\n)?([a-z]+)\1|(["'])([a-z]+)\3)[ \t]*(?:#[^\r\n]*)?$/);
    if (!value) throw Error('Use a plain quoted web_search mode in ' + config + ' before installing.');
    return { ...entry, mode: value[2] || value[4] };
  }
}
async function codexProvider() {
  if (requested) return requested;
  if (['off', 'openai', 'codex', 'moli'].includes(previous.codexSearch)) return previous.codexSearch;
  // Let Codex decide which project layers are trusted, including parent directories.
  if (project) {
    const cli = has('codex');
    const effective = cli && await codexConfig(cli).catch(() => null);
    // Codex returns null for the default. A missing response may hide a parent restriction.
    return [null, 'live', 'cached', 'indexed'].includes(effective?.web_search) ? 'codex' : 'off';
  }
  return searchAssignment(originalConfig())?.mode === 'disabled' ? 'off' : 'codex';
}
function codexOn(moli, provider) {
  const envVars = provider === 'openai' ? [
    'MOLI_OPENAI_API_KEY', 'MOLI_OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_BASE_URL',
    'openai_api_key', 'openai_base_url',
  ] : [];
  const login = provider === 'codex' ? dirname(config) : null;
  if (project) {
    const options = {
      web_search: 'disabled',
      'mcp_servers.moli.command': 'node',
      'mcp_servers.moli.args': [join(DIR, 'server.mjs'), '--tools', 'web'],
      'mcp_servers.moli.required': true,
      'mcp_servers.moli.omit_tools_from': ['deferred'],
      'mcp_servers.moli.env.MOLI_BINARY': moli,
      'mcp_servers.moli.env.MOLI_WEB_STATUS': CX,
      'mcp_servers.moli.env.MOLI_SEARCH_PROVIDER': provider,
      ...(login ? { 'mcp_servers.moli.env.MOLI_CODEX_HOME': login } : {}),
      'mcp_servers.moli.env_vars': envVars,
    };
    const flags = Object.entries(options)
      .map(([k, v]) => '-c ' + quote(k + '=' + q(v)))
      .join(' ');
    save(
      launcher,
      `#!/bin/sh\nset -eu\nbinary=$(node ${quote(join(DIR, 'setup.mjs'))} resolve-codex)\nexec "$binary" ${flags} "$@"\n`,
    );
    chmodSync(outputPath(launcher), 0o700);
    return;
  }
  const raw = originalConfig();
  const text = raw.replaceAll('\r\n', '\n');
  const setting = searchAssignment(text);
  const body = setting
    ? text.slice(0, setting.index) + searchBlock.slice(0, -1) + text.slice(setting.index + setting.text.length)
    : searchBlock + text;
  const server = `${begin}
[mcp_servers.moli]
required = true
command = ${q(node)}
args = [${q(join(DIR, 'server.mjs'))}, "--tools", "web"]
env = { MOLI_BINARY = ${q(moli)}, MOLI_WEB_STATUS = ${q(CX)}, MOLI_SEARCH_PROVIDER = ${q(provider)}${login ? `, MOLI_CODEX_HOME = ${q(login)}` : ''} }
env_vars = ${q(envVars)}
omit_tools_from = ["deferred"]
${end}\n`;
  save(
    state,
    q({
      web_search: setting?.text,
      created: existsSync(state) ? JSON.parse(read(state)).created : !existsSync(config),
      server,
      noNewline: !!raw && !raw.endsWith('\n'),
    }),
  );
  const next = body + (!body || body.endsWith('\n') ? '' : '\n') + server;
  save(config, raw.includes('\r\n') ? next.replaceAll('\n', '\r\n') : next);
}
const manifest = join(DIR, 'install.json');
const previous = JSON.parse(read(manifest) || '{}');
// A standard stdio entry also works without a CLI, editor or agent-specific SDK.
const portable = join(DIR, 'mcp.json');
const mcpReceipt = join(DIR, 'mcp-last.json');
const hosts = project ? [] : previous.hosts || [];
function entry(binary, mode) {
  const env = { MOLI_BINARY: binary, MOLI_WEB_STATUS: mcpReceipt };
  if (mode !== undefined) env.MOLI_SEARCH_PROVIDER = mode;
  return {
    command: node,
    args: [join(DIR, 'server.mjs'), '--tools', 'web'],
    env,
  };
}
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
// Some clients create an empty file before the first server is registered.
const blankProfile = (raw) => /^[ \t\r\n]*$/.test(raw);
function hostConfig(file) {
  const raw = existsSync(file) ? read(file) : '{}';
  let data;
  try {
    data = blankProfile(raw) ? {} : JSON.parse(raw);
  } catch {
    throw Error('Expected strict JSON in ' + file);
  }
  if (!object(data) || ('mcpServers' in data && !object(data.mcpServers)))
    throw Error('Expected an mcpServers object in ' + file);
  return { raw, data };
}
// The JSON is already validated. Keep unrelated text byte-for-byte, including
// large numeric IDs. Quoted strings, including escaped keys, are single tokens.
function member(raw, objectStart, key) {
  let depth = 0, found;
  for (const token of raw.slice(objectStart).matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]]/g)) {
    const s = token[0], at = objectStart + token.index;
    if (s.startsWith('"')) {
      if (depth !== 1 || JSON.parse(s) !== key) continue;
      const prefix = raw.slice(at + s.length).match(/^\s*:\s*(?=\{)/);
      if (prefix) found = { start: at, value: at + s.length + prefix[0].length };
    } else if (s === '{' || s === '[') depth++;
    else {
      depth--;
      if (!depth) break;
      if (depth === 1 && found) return { ...found, end: at + 1 };
    }
  }
  throw Error('Cannot locate JSON property ' + key);
}
function planHost(file, spec) {
  if (file === DIR || file.startsWith(DIR + '/') || !file.endsWith('.json'))
    throw Error('Choose a separate MCP JSON file.');
  const { raw, data } = hostConfig(file);
  const prior = hosts.find((h) => h.file === file);
  const server = data.mcpServers?.moli;
  if (server !== undefined && (!prior || !isDeepStrictEqual(server, prior.spec)))
    throw Error('Existing or modified moli server in ' + file);
  const record = {
    file,
    spec,
    created: prior?.created ?? !existsSync(file),
    addedMap: prior?.addedMap ?? !data.mcpServers,
    blank: blankProfile(raw) ? raw : prior?.blank,
  };
  let next = blankProfile(raw) ? '{}' : raw;
  const root = next.indexOf('{');
  const map = data.mcpServers ? member(next, root, 'mcpServers').value : root;
  if (server !== undefined) {
    const { value, end } = member(raw, map, 'moli');
    if (!isDeepStrictEqual(server, spec)) next = raw.slice(0, value) + q(spec) + raw.slice(end);
  } else {
    const fragment = data.mcpServers ? '"moli":' + q(spec) : '"mcpServers":' + q({ moli: spec });
    const comma = Object.keys(data.mcpServers || data).length ? ',' : '';
    next = next.slice(0, map + 1) + fragment + comma + next.slice(map + 1);
  }
  data.mcpServers ??= {};
  data.mcpServers.moli = spec;
  if (!isDeepStrictEqual(JSON.parse(next), data)) throw Error('Cannot safely update ' + file);
  return { record, next, raw };
}
function saveReaders(spec, plans) {
  save(portable, q({ mcpServers: { moli: spec } }) + '\n');
  for (const { record, raw, next } of plans) {
    if (hostConfig(record.file).raw !== raw) throw Error('Concurrent edit in ' + record.file);
    if (next !== raw) save(record.file, next);
  }
}
function restoreHost({ file, spec, created, addedMap, blank }) {
  const { raw, data } = hostConfig(file);
  if (data.mcpServers?.moli === undefined) return;
  if (!isDeepStrictEqual(data.mcpServers.moli, spec))
    throw Error('Modified moli server in ' + file + '. Remove that entry before uninstalling.');
  delete data.mcpServers.moli;
  const removeMap = addedMap && !Object.keys(data.mcpServers).length;
  if (removeMap) delete data.mcpServers;
  const map = member(raw, raw.indexOf('{'), 'mcpServers');
  const { start, end } = removeMap ? map : member(raw, map.value, 'moli');
  let before = raw.slice(0, start), after = raw.slice(end);
  if (/^\s*,/.test(after)) after = after.replace(/^\s*,/, '');
  else before = before.replace(/,\s*$/, '');
  const next = before + after;
  if (!isDeepStrictEqual(JSON.parse(next), data)) throw Error('Cannot safely restore ' + file);
  return () => {
    if (raw !== read(file)) throw Error('Concurrent edit in ' + file);
    if (created && !Object.keys(data).length) rmSync(file);
    else if (!Object.keys(data).length && typeof blank === 'string' && blankProfile(blank)) save(file, blank);
    else save(file, next);
  };
}
function portableRead(url, offset = 0) {
  const server = JSON.parse(read(portable)).mcpServers.moli;
  const expected = entry(server.env.MOLI_BINARY, previous.readerSearch);
  if (!isDeepStrictEqual(server, expected)) throw Error('Check ' + portable);
  const request = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'web', arguments: { action: 'open', url, offset } },
  };
  const out = execFileSync(node, expected.args, {
    env: { ...process.env, ...expected.env },
    input: q(request) + '\n',
    encoding: 'utf8',
    timeout: 65000,
  });
  const { result } = JSON.parse(out);
  if (result.isError) throw Error(result.content[0].text);
  return result.content[0].text;
}

function logFiles(f) {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR)
    .map((name) => join(DIR, name))
    .filter((path) => path.startsWith(f + '.') && /^\d{4}-\d\d-\d\d\.jsonl$/.test(path.slice(f.length + 1)))
    .sort();
}
const receipts = (f) =>
  [f + '.jsonl.old', f + '.jsonl', ...logFiles(f).slice(-2)]
    .map(read)
    .join('\n')
    .trim()
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
const searchMessage = {
  off: 'Search disabled. Moli Web Fetch provides open and find only.',
  codex: 'Codex login search (private ChatGPT auth.json required). Moli handles open and find. Native web disabled.',
  openai: 'OpenAI Web Search (OPENAI_API_KEY or MOLI_OPENAI_API_KEY). Moli handles open and find. Native web disabled.',
  moli: 'Moli search via DuckDuckGo. Native web disabled.',
};
function show(history) {
  if (existsSync(portable)) {
    console.log('Moli Web Fetch — MCP configuration:', portable);
    let binary;
    try { binary = JSON.parse(read(portable)).mcpServers?.moli?.env?.MOLI_BINARY; }
    catch { console.warn('Invalid MCP configuration:', portable); }
    if (binary) console.log(binary === managed && previous.downloaded ? 'Private Moli:' : 'External Moli:', binary);
  }
  for (const h of hosts)
    console.log(
      h.file,
      isDeepStrictEqual(hostConfig(h.file).data.mcpServers?.moli, h.spec)
        ? 'registered (host routing unverified)'
        : 'missing or changed',
    );
  const launchers = [launcher, wrapper].filter(existsSync);
  if (project && launchers.length) console.log('Launchers:', launchers);
  if (previous.codex) console.log('Codex config:', read(config).includes(begin) ? config : 'absent');
  if (previous.codexSearch) console.log('Codex web:', searchMessage[previous.codexSearch]);
  if (!project && existsSync(mcp))
    console.log('Claude shell:', rcs.filter((f) => read(f).includes(begin)).join(', ') || 'absent');
  if (previous.editor) console.log('VS Code:', read(editor).includes(q(editorWrapper)) ? editor : 'absent');
  for (const [name, file] of [
    ['MCP', mcpReceipt],
    ['Codex', CX],
    ['Claude Code', CC],
    ['Legacy', join(DIR, 'last-call.json')],
  ]) {
    let events = [];
    if (history) events = receipts(file).slice(-20);
    else if (existsSync(file)) events = [JSON.parse(read(file))];
    if (!events.length && ((file === CX && (previous.codex || existsSync(launcher))) ||
        (file === CC && existsSync(mcp)) || (file === mcpReceipt && existsSync(portable))))
      console.log(name, 'No tool calls recorded yet.');
    for (const r of events)
      console.log(
        [
          name,
          r.at,
          r.provider,
          r.ok ? 'OK' : 'FAILED',
          r.action,
          r.ms + ' ms',
          r.chars && r.chars + ' chars',
          r.check,
        ]
          .filter(Boolean)
          .join('  '),
      );
  }
}
// Read the merged settings for this working directory, not just the user's TOML.
// Only a real tool receipt can confirm that the configured backend also worked.
async function codexConfig(cli) {
  const app = spawn(cli, ['app-server'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    timeout: 10000,
    killSignal: 'SIGKILL',
  });
  const lines = createInterface({ input: app.stdout });
  let failure;
  app.on('error', (e) => {
    failure = e;
    lines.close();
  });
  app.stdin.on('error', (e) => {
    failure = e;
    lines.close();
  });
  const send = (request) => app.stdin.write(q(request) + '\n');
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'moli_check', version: '1' } } });
    for await (const line of lines) {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        throw Error('Invalid response from Codex config service.');
      }
      if (msg.id === 1 && msg.result) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'config/read', params: { cwd: process.cwd(), includeLayers: false } });
      }
      if (msg.error) break;
      if (msg.id !== 2) continue;
      return msg.result?.config;
    }
    throw failure || Error('Codex did not return effective settings for this directory.');
  } finally {
    lines.close();
    app.stdin.destroy();
    app.kill();
  }
}
async function checkCodex(cli) {
  const effective = await codexConfig(cli);
  const server = effective?.mcp_servers?.moli;
  if (effective?.web_search !== 'disabled')
    throw Error(
      'Native web is not disabled here. Check the project, profile and managed web_search settings.',
    );
  if (
    !server?.enabled ||
    server.env?.MOLI_SEARCH_PROVIDER !== previous.codexSearch ||
    (previous.codexSearch === 'codex' && server.env?.MOLI_CODEX_HOME !== dirname(config)) ||
    !server.required ||
    server.env?.MOLI_WEB_STATUS !== CX ||
    q(server.args) !== q([join(DIR, 'server.mjs'), '--tools', 'web'])
  )
    throw Error(
      'Expected the required Moli Web Fetch server in this project. Check CODEX_HOME and MCP overrides.',
    );
}
async function verify(client) {
  const id = randomUUID(),
    url = 'https://example.com/?check=' + id;
  if (client === 'mcp') {
    for (const h of hosts)
      if (!isDeepStrictEqual(hostConfig(h.file).data.mcpServers?.moli, h.spec))
        throw Error('Missing or changed registration in ' + h.file);
    portableRead(url);
    if (!receipts(mcpReceipt).some((r) => r.check === id && r.ok && r.action === 'open'))
      throw Error('Missing fresh MCP receipt');
    console.log('Moli Web Fetch MCP service OK (host routing unverified)', id);
    return;
  }
  const codex = client === 'codex';
  const prompt = 'Open this exact URL now, keeping its query string intact. ' +
    'Read the page and quote its first sentence. Do not answer from memory: ' + url;
  const shell = process.env.SHELL || '/bin/zsh';
  const cmd = codex
    ? [
        project ? launcher : has('codex') || 'codex',
        'exec',
        '--ephemeral',
        '--skip-git-repo-check',
        '-s',
        'read-only',
        prompt,
      ]
    : [
        ...(project ? [wrapper] : [shell, '-ic', 'claude "$@"', 'verify']),
        '-p',
        prompt,
        '--allowedTools',
        'WebFetch',
        '--no-session-persistence',
      ];
  if (codex) await checkCodex(cmd[0]);
  const result = spawnSync(cmd[0], cmd.slice(1), { timeout: 120000, killSignal: 'SIGKILL', stdio: 'ignore' });
  const calls = receipts(codex ? CX : CC).filter(
    (r) => r.check === id && r.action === (codex ? 'open' : 'WebFetch'),
  );
  const receipt = calls.find(r => r.ok);
  let outcome = 'no matching receipt';
  if (calls.length) outcome = receipt ? 'read succeeded' : 'read failed';
  if (result.error) throw Error('verification process failed: ' + result.error.code + ', ' + outcome);
  if (result.status !== 0) throw Error('verification client exited: ' + (result.signal || result.status) + ', ' + outcome);
  if (!calls.length) throw Error('No matching read receipt. Check client routing and tool permissions.');
  if (!receipt) throw Error('Moli received the request but could not read the verification page.');
  console.log(client, 'Moli Web Fetch OK', receipt.at, receipt.ms + ' ms', id);
}
function uninstall() {
  if (previous.downloaded && existsSync(dirname(managed)) && !lstatSync(dirname(managed)).isDirectory())
    throw Error('Restore the private bin directory before uninstalling.');
  const installedClaude = !project && (previous.shim || previous.editor || existsSync(wrapper) || existsSync(mcp));
  const editorActive = installedClaude && [editorWrapper, wrapper].some((f) => read(editor).includes(q(f)));
  const clean = editorActive ? cleanEditor(read(editor)) : '';
  if ([editorWrapper, wrapper].some((f) => clean.includes(q(f))))
    throw Error('Remove the modified ' + setting + ' in ' + editor + ' before retrying.');
  const removals = hosts.map(restoreHost);
  if (previous.codex || existsSync(state)) codexOff();
  for (const remove of removals) remove?.();
  for (const f of installedClaude ? rcs : [])
    if (read(f).includes(begin)) {
      const text = strip(read(f));
      if (!text && previous.created?.includes(f)) rmSync(f);
      else writeFileSync(f, text);
    }
  if (editorActive) {
    if (previous.created?.includes(editor) && clean === '{}') rmSync(editor);
    else save(editor, clean);
  }
  const files = [
    state,
    manifest,
    wrapper,
    editorWrapper,
    mcp,
    portable,
    ...[CX, CC, mcpReceipt].flatMap((f) => [f, f + '.jsonl', f + '.jsonl.old', ...logFiles(f)]),
    ...['last-call.json', 'server.mjs', 'setup.mjs'].map((f) => join(DIR, f)),
  ];
  if (project) {
    files.push(launcher);
    if (read(join(DIR, '.gitignore')) === '*\n') files.push(join(DIR, '.gitignore'));
  }
  if (previous.shim) files.push(shim);
  if (previous.downloaded) files.push(managed);
  for (const f of files) rmSync(f, { force: true });
  for (const f of [dirname(managed), ...(previous.shim ? [dirname(shim)] : []), DIR]) {
    try {
      rmdirSync(f);
    } catch (e) {
      if (!['ENOENT', 'ENOTEMPTY'].includes(e.code)) throw e;
    }
  }
  console.log('Moli Web Fetch removed. Restart affected hosts and open a new terminal.');
}
function applySettings(files, change) {
  if (staging) return change();
  const before = new Map();
  for (const file of files) {
    if (existsSync(file)) {
      if (!(statSync(file).mode & 0o222)) throw Error('Read-only configuration: ' + file);
      accessSync(file, constants.W_OK);
      before.set(file, { text: read(file), mode: statSync(file).mode & 0o777 });
    } else before.set(file, null);
  }
  const applied = new Map();
  writes = applied;
  try {
    change();
  } catch (error) {
    writes = undefined;
    const errors = [error];
    for (const [file, value] of [...applied].reverse()) {
      const prior = before.get(file);
      try {
        if (read(file) !== value) throw Error('Concurrent edit in ' + file);
        if (prior === null) {
          rmSync(file, { force: true });
        } else {
          if (read(file) !== prior.text) save(file, prior.text);
          if ((statSync(file).mode & 0o777) !== prior.mode) chmodSync(file, prior.mode);
        }
      } catch (rollbackError) {
        errors.push(rollbackError);
      }
    }
    if (files.includes(shim) && !previous.shim && existsSync(dirname(shim))) {
      try {
        rmdirSync(dirname(shim));
      } catch (cleanupError) {
        errors.push(cleanupError);
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, 'Could not restore all settings');
    throw error;
  } finally {
    writes = undefined;
  }
}
// Fresh project installs become visible only after all runtime files and launchers exist.
let staging;
function outputPath(path) {
  if (!staging) return path;
  if (!path.startsWith(DIR + '/')) throw Error('Unexpected project destination');
  return join(staging, path.slice(DIR.length + 1));
}
async function install(client) {
  if (!project || HERE === DIR) return configure(client);
  staging = mkdtempSync(join(dirname(DIR), '.moli-install-'));
  try {
    const result = await configure(client);
    if (existsSync(DIR)) throw Error('Project installation already exists.');
    renameSync(staging, DIR);
    staging = undefined;
    return result;
  } finally {
    if (staging) rmSync(staging, { force: true, recursive: true });
  }
}
const curlFlags = ['--proto', '=https', '--tlsv1.2', '-fsSL', '--retry', '2'];
// A clean install can still verify the archive when GitHub limits anonymous API requests.
const bundledRelease = {
  tag_name: 'v1.1.37',
  assets: [
    { name: 'moli-aarch64-apple-darwin.tar.gz', digest: 'sha256:2bdb45d8c5f9b28296d98db99fb4ca6820a2744734ad8f005f623b9265827937' },
    { name: 'moli-aarch64-unknown-linux-gnu.tar.gz', digest: 'sha256:a5fba551a2085fab6d5e509ed514934047f28893843574c247399f383b0bf27e' },
    { name: 'moli-armv7-unknown-linux-gnueabihf.tar.gz', digest: 'sha256:61e1024ed81487b566cbd654dce5ba30ecb903c386710fbc583cafa5cbd9e14a' },
    { name: 'moli-x86_64-apple-darwin.tar.gz', digest: 'sha256:048484b506f95b6d4f7b4d88a31ea7cb96b83d88e1a867ffb2d97b056e35f998' },
    { name: 'moli-x86_64-unknown-linux-gnu.tar.gz', digest: 'sha256:ed63ac9dcb83c8a0513fa6f3c5e0bf573eaf7e749555c8fe5dc42b9a48fa0203' },
  ],
};
function browserRelease(path) {
  const installed = existsSync(path);
  let current, release;
  if (installed) {
    const probe = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' });
    const version = probe.stdout?.trim();
    if (probe.status === 0 && /^moli \d+\.\d+\.\d+$/.test(version))
      current = version.slice(5).split('.').map(Number);
  }
  try {
    release = JSON.parse(execFileSync('curl', [...curlFlags, '--max-time', '15',
      'https://api.github.com/repos/lexmount/moli/releases/latest'], { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }));
    if (!/^v\d+\.\d+\.\d+$/.test(release.tag_name) || !Array.isArray(release.assets) || !release.assets.length)
      throw Error('Invalid Moli release metadata.');
  } catch {
    if (installed && forceDownload && (!current || 'v' + current.join('.') !== bundledRelease.tag_name))
      throw Error('Cannot confirm a safe release to download. The installed browser was kept.');
    if (installed && !forceDownload) {
      console.warn('Could not check for updates, keeping the installed Moli.');
      return null;
    }
    release = bundledRelease;
    console.warn('Could not check for updates, using verified release', release.tag_name);
  }
  if (current) {
    const latest = release.tag_name.slice(1).split('.').map(Number);
    const first = latest.findIndex((part, index) => part !== current[index]);
    if (first === -1 && !forceDownload) return null;
    if (first !== -1 && latest[first] < current[first]) {
      if (forceDownload) throw Error('Refusing to downgrade the installed browser.');
      return null;
    }
  }
  const arch = {x64:'x86_64', arm64:'aarch64', arm:'armv7'}[process.arch];
  const os = {darwin:'apple-darwin', linux:'unknown-linux-gnu'}[process.platform];
  const target = arch + '-' + os + (arch === 'armv7' && os === 'unknown-linux-gnu' ? 'eabihf' : '');
  const name = 'moli-' + target + '.tar.gz';
  const asset = release.assets.find(a => a?.name === name);
  if (!arch || !os || !/^sha256:[a-f0-9]{64}$/.test(asset?.digest))
    throw Error('No verified Moli archive for ' + process.platform + '/' + process.arch);
  return { tag: release.tag_name, name, target, digest: asset.digest };
}
function downloadBrowser(stage, { tag, name, target, digest }) {
  const archive = join(stage, name);
  const url = 'https://github.com/lexmount/moli/releases/download/' + tag + '/' + name;
  const dir = join(HOME, '.cache/moli-web-fetch');
  const cached = join(dir, name);
  const valid = () => 'sha256:' + createHash('sha256').update(readFileSync(archive)).digest('hex') === digest;
  let hit = false;
  if (mode === '--cache') {
    for (const path of [dirname(dir), dir]) {
      if (!existsSync(path)) mkdirSync(path, {mode:0o700});
      const info = lstatSync(path);
      if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & (path === dir ? 0o077 : 0o022)))
        throw Error('Expected a private cache directory: ' + path);
    }
    try {
      if (lstatSync(cached).isFile()) {
        copyFileSync(cached, archive);
        hit = valid();
      }
    } catch {
      // The archive may have been evicted during the copy.
      rmSync(archive, {force:true});
    }
  }
  if (!hit) {
    execFileSync('curl', [...curlFlags, url, '-o', archive, '--connect-timeout', '20',
      '--speed-limit', '1', '--speed-time', '60', '--max-time', '1200']);
    if (!valid()) throw Error('Moli archive checksum mismatch.');
    if (mode === '--cache') {
      const temp = mkdtempSync(join(dir, '.write-'));
      try {
        copyFileSync(archive, join(temp, name));
        renameSync(join(temp, name), cached);
      } finally {
        rmSync(temp, {recursive:true, force:true});
      }
    }
  }
  console.log('Moli Web Fetch:', hit ? 'cache hit' : 'downloaded', tag);
  execFileSync('tar', ['-xzf', archive, '-C', stage, '--strip-components=1', 'moli-' + tag + '-' + target + '/moli']);
}
// Test a new browser before changing any registrations. Publish it last, on the same filesystem.
async function installBrowser(external, files, change) {
  if (mode && external) throw Error('Download options require a private Moli installation.');
  const target = outputPath(managed);
  let stage;
  try {
    if (!external) {
      if (existsSync(dirname(target)) && !lstatSync(dirname(target)).isDirectory())
        throw Error('Expected a private bin directory.');
      if (existsSync(target) && (!previous.downloaded || !lstatSync(target).isFile()))
        throw Error('Refusing to replace an unmanaged file at ' + target);
    }
    const release = !external && browserRelease(target);
    if (!external && !release) console.log('Moli Web Fetch: reused private browser');
    if (release) {
      mkdirSync(dirname(target), { recursive: true });
      stage = mkdtempSync(join(dirname(target), '.download-'));
      downloadBrowser(stage, release);
      process.env.MOLI_BINARY = join(stage, 'moli');
      if (!lstatSync(process.env.MOLI_BINARY).isFile()) throw Error('Expected a Moli executable.');
    } else process.env.MOLI_BINARY = external || managed;
    const { readPage } = await import('./server.mjs');
    await readPage('https://example.com/');
    if (!staging) mkdirSync(DIR, { recursive: true });
    applySettings(files, () => {
      change();
      if (stage) renameSync(process.env.MOLI_BINARY, target);
    });
  } finally {
    if (stage) rmSync(stage, { force: true, recursive: true });
  }
}
function browserPath(override) {
  const binary = !override ? managed : override.includes('/') ? resolve(override) : has(override);
  if (!binary) throw Error('MOLI_BINARY was not found on PATH.');
  return binary;
}
function moveClaude(old, binary) {
  const spec = JSON.parse(read(mcp));
  const env = spec?.mcpServers?.moli?.env;
  if (!env || env.MOLI_BINARY !== old) throw Error('Check the modified Claude registration in ' + mcp);
  env.MOLI_BINARY = binary;
  return spec;
}
async function configure(client) {
  const cx = client === 'codex' || (client === 'both' && has('codex'));
  if (requested === 'codex' && !cx) throw Error('Codex login search requires the Codex client.');
  const cc = client === 'claude' || (client === 'both' && has('claude'));
  if ((cx && !has('codex')) || (cc && !has('claude'))) throw Error('Requested CLI not found on PATH.');
  if (!project && cx) {
    const original = originalConfig();
    if (tomlEntries(original).some(entry => /^\s*\[mcp_servers\.moli\]/.test(entry.text)))
      throw Error('Existing mcp_servers.moli in ' + config);
    searchAssignment(original);
  }
  if (!project && cc && !['bash', 'zsh'].includes((process.env.SHELL || 'zsh').split('/').pop()))
    throw Error('Use Bash or Zsh, or install with --scope project.');
  if (cc && !project && !previous.shim && existsSync(dirname(shim)))
    throw Error('Existing launcher directory: ' + dirname(shim));
  const settings = !project && cc && existsSync(dirname(editor)) ? editorText() : null;
  const created = previous.created || (cc ? [...rcs, editor].filter((f) => !existsSync(f)) : undefined);
  const override = process.env.MOLI_BINARY || previous.external;
  const binary = browserPath(override);
  const old = existsSync(portable) && JSON.parse(read(portable)).mcpServers?.moli?.env?.MOLI_BINARY;
  const moving = old && old !== binary;
  const moveCodex = moving && !cx && (project ? existsSync(launcher) : previous.codex);
  const claudeSpec = moving && !cc && existsSync(mcp) && moveClaude(old, binary);
  const provider = cx ? await codexProvider() : previous.codexSearch;
  const reader = (requested !== 'codex' && requested) || previous.readerSearch || 'off';
  const spec = entry(binary, reader);
  const targets = new Set(hosts.map((h) => h.file));
  if (!project && client === 'both') {
    for (const file of [join(HOME, '.workbuddy/mcp.json'), join(HOME, '.gemini/config/mcp_config.json')])
      if (existsSync(dirname(file))) targets.add(file);
  }
  if (arg === '--mcp-config') targets.add(resolve(value));
  const plans = [...targets].map((file) => planHost(file, spec));
  const files = [manifest, portable, ...targets, join(DIR, 'server.mjs'), join(DIR, 'setup.mjs')];
  if (project) files.push(join(DIR, '.gitignore'));
  if (claudeSpec) files.push(mcp);
  if (cx || moveCodex) files.push(...(project ? [launcher] : [state, config]));
  if (cc) files.push(wrapper, mcp, ...(project ? [] : [shim, ...shellFiles()]));
  if (settings) files.push(editorWrapper, editor);
  await installBrowser(override && binary, files, () => {
    if (staging || HERE !== realpathSync(DIR))
      for (const f of ['server.mjs', 'setup.mjs']) save(join(DIR, f), read(join(HERE, f)));
    if (project && !existsSync(join(DIR, '.gitignore'))) save(join(DIR, '.gitignore'), '*\n');
    saveReaders(spec, plans);
    save(
      manifest,
      q({
        ...previous,
        downloaded: !override || (binary !== managed && !!previous.downloaded),
        external: override ? binary : null,
        readerSearch: reader,
        codexSearch: provider,
        hosts: plans.map((p) => p.record),
        created,
        shim: (!project && cc) || previous.shim,
        codex: cx && !project ? config : previous.codex,
        editor: settings ? editor : previous.editor,
      }),
    );
    if (cx || moveCodex) codexOn(binary, provider);
    if (claudeSpec) save(mcp, q(claudeSpec));
    if (cc) claudeOn(binary, settings);
  });
  return { cx, cc, settings, targets, provider };
}
function reportInstall({ cx, cc, settings, targets, provider }) {
  console.log('Moli Web Fetch — MCP configuration:', portable);
  for (const file of targets) console.log('Registered:', file, '(host routing unverified)');
  if (!cx && !cc) {
    console.log('Check service: node', join(DIR, 'setup.mjs'), 'verify mcp');
    return;
  }
  console.log(
    'Configured (not verified yet)',
    cx ? 'Codex' : '',
    cc ? 'Claude Code' : '',
    settings ? 'VS Code' : '',
    project
      ? 'Use ./.moli-web/codex or ./.moli-web/claude'
      : '— restart clients, then run node ~/.moli-web/setup.mjs verify.',
  );
  if (cx) console.log('Codex web:', searchMessage[provider]);
}
const [arg, value, ...extra] = args;
if (action === 'resolve-claude' || action === 'resolve-codex') {
  const name = action.slice('resolve-'.length);
  const binary = has(name);
  if (!binary) throw Error(name + ' not found on PATH.');
  console.log(binary);
} else if (action === 'status' || action === 'logs') show(action === 'logs');
else if (action === 'probe' && !arg && existsSync(portable))
  console.log('https://example.com/?moli_check=' + randomUUID());
else if (action === 'proof' && /^[a-f0-9-]{36}$/.test(arg) && !value) {
  const hit = [mcpReceipt, CC, CX]
    .flatMap(receipts)
    .find(
      (r) =>
        r.check === arg &&
        r.ok &&
        ['WebFetch', 'open'].includes(r.action) &&
        Date.parse(r.at) <= Date.now() && Date.now() - Date.parse(r.at) < 600000,
    );
  if (!hit) throw Error('No successful read for this ID within ten minutes.');
  console.log('Moli Web Fetch OK', hit.at, hit.ms + ' ms', hit.check);
} else if (action === 'fetch' && arg && !extra.length) {
  if (value !== undefined && (!/^\d+$/.test(value) || Number(value) > 0x7fffffff))
    throw Error('Expected a non-negative character offset up to 2147483647.');
  console.log(portableRead(arg, Number(value || 0)));
} else if (action === 'verify' && !value && (!arg || ['claude', 'codex', 'mcp'].includes(arg))) {
  const clients = [];
  if (arg) clients.push(arg);
  else {
    if (project ? existsSync(launcher) : previous.codex) clients.push('codex');
    if (existsSync(mcp)) clients.push('claude');
    if (existsSync(portable) && (hosts.length || !clients.length)) clients.push('mcp');
  }
  if (!clients.length) throw Error('No installed reader to verify.');
  for (const client of clients) {
    try {
      await verify(client);
    } catch (error) {
      console.error(client + ' FAILED: ' + error.message);
      process.exitCode = 1;
    }
  }
} else if ((previous.codex && previous.codex !== config) || (previous.editor && previous.editor !== editor))
  throw Error('Restore the original CODEX_HOME and XDG_CONFIG_HOME before changing the installation.');
else if (action === 'uninstall' && !arg) uninstall();
else if (refresh) {
  const runtime = ['server.mjs', 'setup.mjs'].map(name => join(DIR, name));
  const spec = JSON.parse(read(portable)).mcpServers?.moli;
  if (!Array.isArray(previous.hosts) || spec?.args?.[0] !== runtime[0] ||
      !runtime.every(file => lstatSync(file).isFile()))
    throw Error('Unrecognized Moli Web Fetch installation in ' + DIR);
  if (previous.codex) originalConfig();
  if (previous.editor) editorText();
  // Before private installs, the default was whichever Moli the shell found.
  const old = spec.env?.MOLI_BINARY;
  const adopt = previous.external === undefined && !previous.downloaded && spec.command &&
    !process.env.MOLI_BINARY && old && [has('moli'), join(HOME, '.local/bin/moli')].includes(old);
  const explicit = process.env.MOLI_BINARY;
  const next = explicit ? browserPath(explicit) : adopt ? managed : old;
  const moving = next !== old;
  const pin = explicit && previous.external !== next;
  const migrate = (project ? existsSync(launcher) : previous.codex) &&
    (moving || ['native', 'openai'].includes(previous.codexSearch) || (requested && requested !== previous.codexSearch));
  const provider = migrate ? await codexProvider() : previous.codexSearch;
  if (migrate) {
    if (!spec.env?.MOLI_BINARY || (project && !lstatSync(launcher).isFile()))
      throw Error('Check the installed browser and Codex launcher before updating.');
    // A later install for another client may have selected a different browser.
    const registration = project ? read(launcher) : JSON.parse(read(state)).server;
    const binary = project ? quote('mcp_servers.moli.env.MOLI_BINARY=' + q(spec.env.MOLI_BINARY))
      : 'MOLI_BINARY = ' + q(spec.env.MOLI_BINARY);
    if (!registration?.includes(binary))
      throw Error('Check the installed Codex browser before updating.');
    runtime.push(...(project ? [launcher] : [state, config]));
  }
  const registration = { ...previous, codexSearch: provider };
  let plans, claudeSpec;
  if (pin || adopt) {
    registration.downloaded = adopt || (next !== managed && !!previous.downloaded);
    registration.external = pin ? next : null;
  }
  if (moving && existsSync(mcp)) {
    claudeSpec = moveClaude(old, next);
    runtime.push(mcp);
  }
  if (requested === 'codex' && !(project ? existsSync(launcher) : previous.codex))
    throw Error('Codex login search requires the Codex client.');
  if (moving || (requested && requested !== 'codex' && requested !== previous.readerSearch)) {
    if (!isDeepStrictEqual(spec, entry(spec.env?.MOLI_BINARY, previous.readerSearch)))
      throw Error('Check the modified MCP registration in ' + portable);
    if (moving) spec.env.MOLI_BINARY = next;
    if (requested && requested !== 'codex') spec.env.MOLI_SEARCH_PROVIDER = requested;
    plans = hosts.map(({ file }) => planHost(file, spec));
    runtime.push(portable, ...hosts.map(({ file }) => file));
    registration.readerSearch = spec.env.MOLI_SEARCH_PROVIDER;
    registration.hosts = plans.map(({ record }) => record);
  }
  if (migrate || plans || pin) runtime.push(manifest);
  const update = () => {
    if (claudeSpec) save(mcp, q(claudeSpec));
    if (migrate) codexOn(spec.env.MOLI_BINARY, provider);
    if (plans) saveReaders(spec, plans);
    if (migrate || plans || pin) save(manifest, q(registration));
    for (const name of ['server.mjs', 'setup.mjs']) save(join(DIR, name), readFileSync(join(HERE, name), 'utf8'));
  };
  if (pin || adopt || (previous.downloaded && old === managed && !previous.external))
    await installBrowser(pin ? next : null, runtime, update);
  else if (mode) throw Error('Download options require a private Moli installation.');
  else applySettings(runtime, update);
  if (provider) console.log('Codex web:', searchMessage[provider]);
  console.log('Moli Web Fetch updated. Restart affected clients.', DIR);
}
else if (action === 'install' && arg === '--mcp-config' && value && !extra.length && !project)
  reportInstall(await install('mcp'));
else if (
  action === 'install' &&
  !extra.length &&
  (!arg || (arg === '--client' && ['both', 'claude', 'codex', 'mcp'].includes(value)))
)
  reportInstall(await install(value || 'both'));
else
  throw Error(
    'Usage: ./install.sh [install [--cache|--redownload] [--client mcp|codex|claude|both] [--scope project]|install --mcp-config FILE|fetch URL [OFFSET]|probe|proof ID|status|logs|verify [mcp|codex|claude]|uninstall]',
  );
