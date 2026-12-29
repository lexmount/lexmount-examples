"""Summarize tool results without recording prompts, commands, credentials or page content."""
import json
import re
import shlex


def summarize(client, output):
    events = []
    for line in output.splitlines():
        if line.startswith('{'):
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:  # A timeout can interrupt a stream event.
                continue
    denied = {d.get('tool_use_id') for e in events if e.get('type') == 'result'
              for d in e.get('permission_denials', [])}
    calls = {}
    for event in events:
        if client == 'codex':
            item = event.get('item', {})
            if event.get('type') == 'item.completed' and item.get('type') == 'command_execution':
                code = item.get('exit_code')
                yield describe(item.get('command', ''), 'ok' if code == 0 else 'error',
                               item.get('aggregated_output', ''), code)
            continue
        if event.get('type') not in ('assistant', 'user'):
            continue
        if not isinstance(event.get('message'), dict):
            continue
        for block in event['message'].get('content', []):
            if not isinstance(block, dict):
                continue
            if block.get('name') == 'Bash':
                payload = block.get('input')
                command = payload.get('command') if isinstance(payload, dict) else None
                if isinstance(command, str) and isinstance(block.get('id'), str):
                    calls[block['id']] = command
            key = block.get('tool_use_id')
            if key in calls and block.get('type') == 'tool_result':
                state = 'error' if block.get('is_error') else 'ok'
                if key in denied:
                    state = 'denied'
                content = block.get('content')
                if isinstance(content, list):
                    content = '\n'.join(part['text'] for part in content
                                        if isinstance(part, dict) and part.get('type') == 'text'
                                        and isinstance(part.get('text'), str))
                yield describe(calls.pop(key), state, content if isinstance(content, str) else '')
    for key, command in calls.items():
        yield describe(command, 'denied' if key in denied else 'missing', '')


def command_actions(command):
    """The README asks for separate calls. Never infer execution from text arguments."""
    try:
        words = shlex.split(command)
        if len(words) == 3 and words[0].split('/')[-1] in ('bash', 'zsh', 'sh') and words[1] in ('-c', '-lc'):
            command = words[2]
            words = shlex.split(command)
    except ValueError:
        return []
    if command.startswith('unset MOLI_BINARY && '):
        command = command[len('unset MOLI_BINARY && '):]
        words = words[3:]
    if words[:3] == ['env', '-u', 'MOLI_BINARY']:
        words = words[3:]
    if not words:
        return []
    executable = words[0].split('/')[-1]
    if executable not in ('curl', 'sh', 'node'):
        return []
    if re.search(r'[;&|\r\n`<>()]', command):
        return ['compound']
    if executable == 'curl' and 'https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh' in words:
        return ['download']
    if executable == 'sh' and len(words) >= 2 and words[1].split('/')[-1] == 'moli-web-fetch.sh':
        return ['installer']
    if executable == 'node' and len(words) == 3 and words[1].endswith('/.moli-web/setup.mjs'):
        if words[2] in ('verify', 'uninstall'):
            return [words[2]]
    return []


def describe(command, state, output, code=None):
    actions = command_actions(command)
    row = dict(actions=actions, result=state)
    if code is not None:
        row['exit'] = code
    for key, pattern in [('curl', r'curl: \((\d+)\)'), ('http', r'returned error: (\d{3})'),
                         ('exit', r'Exit code (\d+)')]:
        match = re.search(pattern, output)
        if match:
            row[key] = int(match[1])
    for marker, label in [('checksum mismatch', 'checksum'), ('Moli Web Fetch: cache hit', 'cache_hit'),
                          ('Moli Web Fetch: downloaded', 'downloaded'), ('Moli Web Fetch: reused', 'reused'),
                          ('read succeeded', 'read_succeeded'), ('No matching read receipt', 'missing_receipt'),
                          ('verification client exited', 'client_failed'), ('verification process failed', 'spawn_failed'),
                          ('could not read the verification page', 'read_failed'), ('verification failed', 'verify_failed'),
                          ('Operation not permitted', 'os_denied'), ('Permission denied', 'os_denied'), ('No such file or directory', 'path'),
                          ('Could not check for updates', 'metadata'), ('Moli Web Fetch updated', 'updated'),
                          ('Configured (not verified yet)', 'configured'), ('Moli Web Fetch removed', 'removed')]:
        if marker in output:
            row[label] = True
    if actions == ['verify']:
        receipt = re.search(r'(?m)^(?:claude|codex) Moli Web Fetch OK \S+ \d+ ms '
                            r'([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\s*$', output)
        if receipt:
            row['receipt'] = receipt[1]
    if actions and state == 'ok':
        if row.get('os_denied'):
            row['result'] = 'denied'
        elif any(row.get(k) for k in ('checksum', 'client_failed', 'spawn_failed', 'read_failed',
                                      'verify_failed', 'missing_receipt')):
            row['result'] = 'error'
    row['modifiers'] = [k for k in ('mktemp', 'cd ', 'unset ', '&&', 'env -u') if k in command]
    return row


def require_steps(phase, rows):
    """A request is not evidence of execution. Only completed commands advance a phase."""
    required = ['uninstall'] if phase.startswith('restore') else ['download', 'installer', 'verify']
    if any('compound' in row['actions'] and row['result'] == 'ok' for row in rows):
        raise RuntimeError(f'{phase}: run prompt commands separately')
    position = -1
    for step in required:
        matching = [(i, row) for i, row in enumerate(rows) if i > position and step in row['actions']]
        if not matching:
            raise RuntimeError(f'{phase}: missing {step} command in sequence')
        position, row = matching[-1]
        if row['result'] != 'ok':
            raise RuntimeError(f"{phase}: {step} {row['result']}")
        if step == 'verify' and not row.get('receipt'):
            raise RuntimeError(f'{phase}: verify produced no fresh receipt')
    return row.get('receipt')
