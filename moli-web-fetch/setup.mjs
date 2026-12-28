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
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  chmodSync,
} from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = homedir(),
  HERE = dirname(fileURLToPath(import.meta.url));
const [action = 'install', ...args] = process.argv.slice(2);
const scoped = args.indexOf('--scope');
const explicitProject = action === 'install' && scoped >= 0 && args[scoped + 1] === 'project';
if (explicitProject) args.splice(scoped, 2);
const globalDir = join(realpathSync(HOME), '.moli-web');
const existingProject = HERE.endsWith('/.moli-web') && HERE !== globalDir;
const project = explicitProject || existingProject;
let DIR = join(HOME, '.moli-web');
if (explicitProject) DIR = join(process.cwd(), '.moli-web');
else if (existingProject) DIR = HERE;
if (project && (DIR === globalDir || (HERE !== DIR && existsSync(DIR))))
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
  for (const folder of (process.env.PATH || '').split(':')) {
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
  save(shim, `#!/bin/sh
set -eu
case "\${1:-}" in
  mcp|plugin|plugins|update|upgrade|install|doctor|auth|login|logout|setup-token|agents|help|--help|-h|--version|-v)
    ${resolveCli}
    exec "$binary" "$@" ;;
  *) exec ${quote(wrapper)} "$@" ;;
esac
`);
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
    save(
      f,
      old +
        (old && !old.endsWith('\n') ? '\n' : '') +
        block,
    );
  }
}
const searchBlock = begin + '\nweb_search = "disabled"\n' + end + '\n';
function originalConfig() {
  const raw = read(config);
  if (!raw.includes(begin) && !raw.includes(end) && !existsSync(state)) return raw;
  const text = raw.replaceAll('\r\n', '\n');
  const prev = JSON.parse(read(state) || '{}');
  const blocks = [...text.matchAll(/^# >>> moli-web-fetch >>>\n[\s\S]*?^# <<< moli-web-fetch <<<\n/gm)];
  const server = blocks[1]?.[0];
  if (
    !existsSync(state) ||
    blocks.length !== 2 ||
    text.split(begin).length !== 3 ||
    text.split(end).length !== 3 ||
    blocks[0][0] !== searchBlock ||
    /^\s*\[/m.test(text.slice(0, blocks[0].index)) ||
    !server.startsWith(begin + '\n[mcp_servers.moli]\n') ||
    (prev.server && server !== prev.server)
  )
    throw Error('Check modified Moli blocks in ' + config);
  let restored = text.slice(0, blocks[1].index) + text.slice(blocks[1].index + server.length);
  restored =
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
function codexOn(moli) {
  if (project) {
    const options = {
      web_search: 'disabled',
      'mcp_servers.moli.command': 'node',
      'mcp_servers.moli.args': [join(DIR, 'server.mjs'), '--tools', 'web'],
      'mcp_servers.moli.required': true,
      'mcp_servers.moli.omit_tools_from': ['deferred'],
      'mcp_servers.moli.env.MOLI_BINARY': moli,
      'mcp_servers.moli.env.MOLI_WEB_STATUS': CX,
      'mcp_servers.moli.env_vars': ['MOLI_SEARCH_PROVIDER', 'MOLI_OPENAI_API_KEY'],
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
  const line = text.split(/^\s*\[/m)[0].match(/^[ \t]*web_search[ \t]*=.*$/m);
  const body = line
    ? text.slice(0, line.index) + searchBlock.slice(0, -1) + text.slice(line.index + line[0].length)
    : searchBlock + text;
  const server = `${begin}
[mcp_servers.moli]
required = true
command = ${q(node)}
args = [${q(join(DIR, 'server.mjs'))}, "--tools", "web"]
env = { MOLI_BINARY = ${q(moli)}, MOLI_WEB_STATUS = ${q(CX)} }
env_vars = ["MOLI_SEARCH_PROVIDER", "MOLI_OPENAI_API_KEY"]
omit_tools_from = ["deferred"]
${end}\n`;
  save(
    state,
    q({
      web_search: line?.[0],
      created: existsSync(state) ? JSON.parse(read(state)).created : !existsSync(config),
      server,
      noNewline: !!raw && !raw.endsWith('\n'),
    }),
  );
  const next = body + (body.endsWith('\n') ? '' : '\n') + server;
  save(config, raw.includes('\r\n') ? next.replaceAll('\n', '\r\n') : next);
}
const manifest = join(DIR, 'install.json');
const previous = JSON.parse(read(manifest) || '{}');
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
function show(history) {
  if (project) console.log('Launchers:', [launcher, wrapper].filter(existsSync));
  else {
    console.log('Codex config:', read(config).includes(begin) ? config : 'absent');
    console.log('Claude shell:', rcs.filter((f) => read(f).includes(begin)).join(', ') || 'absent');
    console.log('VS Code:', read(editor).includes(q(editorWrapper)) ? editor : 'absent');
  }
  for (const [name, file] of [
    ['Codex', CX],
    ['Claude Code', CC],
    ['Legacy', join(DIR, 'last-call.json')],
  ]) {
    let events = [];
    if (history) events = receipts(file).slice(-20);
    else if (existsSync(file)) events = [JSON.parse(read(file))];
    if (!events.length && name !== 'Legacy') console.log(name, 'No tool calls recorded yet.');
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
async function checkCodex(cli) {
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
      const effective = msg.result?.config,
        server = effective?.mcp_servers?.moli;
      if (effective?.web_search !== 'disabled')
        throw Error(
          'Native web is not disabled here. Check the project, profile and managed web_search settings.',
        );
      if (
        !server?.enabled ||
        !server.required ||
        server.env?.MOLI_WEB_STATUS !== CX ||
        q(server.args) !== q([join(DIR, 'server.mjs'), '--tools', 'web'])
      )
        throw Error('Expected the required Moli web server in this project. Check CODEX_HOME and MCP overrides.');
      return;
    }
    throw failure || Error('Codex did not return effective settings for this directory.');
  } finally {
    lines.close();
    app.stdin.destroy();
    app.kill();
  }
}
async function verify(client) {
  const id = randomUUID(),
    url = 'https://example.com/?moli_check=' + id;
  const codex = client === 'codex';
  const prompt =
    'Call ' +
    (codex ? 'moli web action open' : 'WebFetch') +
    ' once with this exact URL including query ' +
    url +
    ' and return the heading. Do not use search, shell or other tools.';
  const shell = process.env.SHELL || '/bin/zsh';
  const cmd = codex
    ? [project ? launcher : 'codex', 'exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', prompt]
    : [
        ...(project ? [wrapper] : [shell, '-ic', 'claude "$@"', 'verify']),
        '-p',
        prompt,
        '--tools',
        'WebFetch',
        '--allowedTools',
        'WebFetch',
        '--no-session-persistence',
      ];
  if (codex) await checkCodex(cmd[0]);
  const result = spawnSync(cmd[0], cmd.slice(1), { timeout: 120000, killSignal: 'SIGKILL', stdio: 'ignore' });
  const receipt = receipts(codex ? CX : CC).find(
    (r) => r.check === id && r.ok && r.action === (codex ? 'open' : 'WebFetch'),
  );
  if (result.status !== 0 || !receipt)
    throw Error(
      client +
        ' verification failed. Check login, shell startup, project overrides and logs. ' +
        (result.error?.message || ''),
    );
  console.log(client, 'Moli Web Fetch OK', receipt.at, receipt.ms + ' ms', id);
}
function uninstall() {
  const editorActive = !project && [editorWrapper, wrapper].some((f) => read(editor).includes(q(f)));
  const clean = editorActive ? cleanEditor(read(editor)) : '';
  if ([editorWrapper, wrapper].some((f) => clean.includes(q(f))))
    throw Error('Remove the modified ' + setting + ' in ' + editor + ' before retrying.');
  codexOff();
  for (const f of rcs)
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
    ...[CX, CC].flatMap((f) => [f, f + '.jsonl', f + '.jsonl.old', ...logFiles(f)]),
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
  console.log('Removed. Restart your terminal and reload VS Code.');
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
async function configure(client) {
  const cx = client === 'codex' || (client === 'both' && has('codex'));
  const cc = client === 'claude' || (client === 'both' && has('claude'));
  if ((!cx && !cc) || (cx && !has('codex')) || (cc && !has('claude')))
    throw Error('Requested CLI not found on PATH.');
  if (!project && cx && /^\s*\[mcp_servers\.moli\]/m.test(originalConfig()))
    throw Error('Existing mcp_servers.moli in ' + config);
  if (!project && cc && !['bash', 'zsh'].includes((process.env.SHELL || 'zsh').split('/').pop()))
    throw Error('Use Bash or Zsh, or install with --scope project.');
  if (cc && !project && !previous.shim && existsSync(dirname(shim)))
    throw Error('Existing launcher directory: ' + dirname(shim));
  const settings = !project && cc && existsSync(dirname(editor)) ? editorText() : null;
  const created = previous.created || (cc ? [...rcs, editor].filter((f) => !existsSync(f)) : undefined);
  let moli = process.env.MOLI_BINARY || has('moli') || [join(HOME, '.local/bin/moli'), managed].find(existsSync);
  const stage = !moli && project ? mkdtempSync(join(tmpdir(), 'moli-install-')) : null;
  try {
    if (!moli) {
      const script = execFileSync('curl', [
        '--proto',
        '=https',
        '--tlsv1.2',
        '-fsSL',
        'https://github.com/lexmount/moli/releases/latest/download/moli-installer.sh',
      ]);
      execFileSync('/bin/sh', [], {
        input: script,
        env: { ...process.env, MOLI_INSTALL_DIR: stage || dirname(managed) },
      });
      moli = stage ? join(stage, 'moli') : managed;
      previous.downloaded = true;
      if (!stage) save(manifest, q(previous));
    }
    process.env.MOLI_BINARY = moli.includes('/') ? resolve(moli) : has(moli);
    if (!process.env.MOLI_BINARY) throw Error('MOLI_BINARY was not found on PATH.');
    const { readPage } = await import('./server.mjs');
    await readPage('https://example.com/');
    if (!staging) mkdirSync(DIR, { recursive: true });
    if (stage) {
      mkdirSync(dirname(outputPath(managed)), { recursive: true });
      copyFileSync(moli, outputPath(managed));
      process.env.MOLI_BINARY = managed;
    }
  } finally {
    if (stage) rmSync(stage, { force: true, recursive: true });
  }
  const files = [manifest, join(DIR, 'server.mjs'), join(DIR, 'setup.mjs')];
  if (project) files.push(join(DIR, '.gitignore'));
  if (cx) files.push(...(project ? [launcher] : [state, config]));
  if (cc) files.push(wrapper, mcp, ...(project ? [] : [shim, ...shellFiles()]));
  if (settings) files.push(editorWrapper, editor);
  applySettings(files, () => {
    if (staging || HERE !== realpathSync(DIR))
      for (const f of ['server.mjs', 'setup.mjs']) save(join(DIR, f), read(join(HERE, f)));
    if (project && !existsSync(join(DIR, '.gitignore'))) save(join(DIR, '.gitignore'), '*\n');
    save(
      manifest,
      q({
        ...previous,
        created,
        shim: (!project && cc) || previous.shim,
        codex: cx && !project ? config : previous.codex,
        editor: settings ? editor : previous.editor,
      }),
    );
    if (cx) codexOn(process.env.MOLI_BINARY);
    if (cc) claudeOn(process.env.MOLI_BINARY, settings);
  });
  return { cx, cc, settings };
}
function reportInstall({ cx, cc, settings }) {
  console.log(
    'Configured (not verified yet)',
    cx ? 'Codex' : '',
    cc ? 'Claude Code' : '',
    settings ? 'VS Code' : '',
    project
      ? 'Use ./.moli-web/codex or ./.moli-web/claude'
      : '— restart clients, then run node ~/.moli-web/setup.mjs verify.',
  );
  if (cx)
    console.log('Codex web: no extra key needed. Default search uses Moli with DuckDuckGo unless OpenAI is configured.');
}
const [arg, value, ...extra] = args;
if (action === 'resolve-claude' || action === 'resolve-codex') {
  const name = action.slice('resolve-'.length);
  const binary = has(name);
  if (!binary) throw Error(name + ' not found on PATH.');
  console.log(binary);
} else if (action === 'status' || action === 'logs') show(action === 'logs');
else if (action === 'verify' && !value && (!arg || ['claude', 'codex'].includes(arg))) {
  const clients = [];
  if (arg) clients.push(arg);
  else {
    if (project ? existsSync(launcher) : previous.codex) clients.push('codex');
    if (existsSync(mcp)) clients.push('claude');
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
else if (
  action === 'install' &&
  !extra.length &&
  (!arg || (arg === '--client' && ['both', 'claude', 'codex'].includes(value)))
)
  reportInstall(await install(value || 'both'));
else
  throw Error(
    'Usage: ./install.sh [install [--client codex|claude|both] [--scope project]|status|logs|verify [codex|claude]|uninstall]',
  );
