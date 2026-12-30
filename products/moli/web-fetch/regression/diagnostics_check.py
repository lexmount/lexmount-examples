"""Run manually with python3 diagnostics_check.py. No account needed."""
import json
import unittest

from diagnostics import require_steps, summarize
from lifecycle import read_native


class NativeRead(unittest.TestCase):
    def expect(self, client, events, outcome):
        rows = []
        stream = '\n'.join(map(json.dumps, events))
        def check():
            read_native(lambda *args: stream, client, lambda **row: rows.append(row))

        if outcome == 'ok':
            check()
        else:
            with self.assertRaisesRegex(AssertionError, outcome):
                check()
        self.assertEqual(rows[-1]['result'], outcome)
        self.assertNotIn('PRIVATE', str(rows))

    def test_claude_answer_alone_is_not_a_native_read(self):
        request = dict(type='tool_use', name='WebFetch', id='fetch',
                       input={'url': 'https://quotes.toscrape.com/'})
        result = dict(type='tool_result', tool_use_id='fetch', content='PRIVATE')
        for calls, outcome in [
            ([], 'no_call'),
            ([dict(request, input={'url': 'https://example.com/PRIVATE'})], 'wrong_url'),
            ([request, dict(result, tool_use_id='other')], 'missing_result'),
            ([request, dict(result, is_error=True)], 'tool_error'),
            ([request, result], 'ok'),
        ]:
            with self.subTest(outcome=outcome):
                self.expect('claude', [dict(message=dict(content=calls)), dict(result='Albert Einstein')], outcome)

    def test_codex_completed_open_can_omit_status(self):
        item = dict(type='web_search', action=dict(type='open_page', url='https://quotes.toscrape.com/'))
        answer = dict(type='agent_message', text='Albert Einstein')
        for event, action, reply, outcome in [
            ('item.completed', item, answer, 'ok'),
            ('item.started', item, answer, 'no_call'),
            ('item.completed', dict(item, status='failed'), answer, 'tool_error'),
            ('item.completed', item, dict(answer, text='PRIVATE'), 'wrong_answer'),
        ]:
            with self.subTest(outcome=outcome):
                self.expect('codex', [dict(type=event, item=action), dict(type='item.completed', item=reply)], outcome)


class PromptEvidence(unittest.TestCase):
    def test_exit_zero_with_denied_installer_is_not_an_update(self):
        events = []
        for key, command in [('a', 'curl https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh'),
                             ('b', 'unset MOLI_BINARY && sh moli-web-fetch.sh')]:
            events.extend([
                dict(type='assistant', message=dict(content=[dict(name='Bash', id=key, input=dict(command=command))])),
                dict(type='user', message=dict(content=[dict(type='tool_result', tool_use_id=key,
                                                             content='PRIVATE', is_error=key == 'b')]))])
        events.append(dict(type='result', permission_denials=[dict(tool_use_id='b')]))
        rows = list(summarize('claude', '\n'.join(map(json.dumps, events))))
        self.assertNotIn('PRIVATE', str(rows))
        self.assertEqual(rows[0]['result'], 'ok')
        with self.assertRaisesRegex(RuntimeError, 'installer denied'):
            require_steps('update', rows)

    def test_verify_needs_a_receipt_even_after_a_successful_update(self):
        rows = [dict(actions=[step], result='ok') for step in ['download', 'installer', 'verify']]
        with self.assertRaisesRegex(RuntimeError, 'verify produced no fresh receipt'):
            require_steps('update', rows)
        rows[-1]['receipt'] = 'new'
        require_steps('update', rows)

    def test_receipt_from_before_the_last_install_does_not_count(self):
        rows = [dict(actions=[step], result='ok', receipt=step == 'verify')
                for step in ['download', 'installer', 'verify', 'installer']]
        with self.assertRaisesRegex(RuntimeError, 'verify'):
            require_steps('update', rows)
        require_steps('update', rows[:3])

    def test_a_failed_final_attempt_cannot_be_hidden_by_an_earlier_success(self):
        for action in ['download', 'installer', 'verify']:
            with self.subTest(action=action):
                rows = [dict(actions=[step], result='ok', receipt=step == 'verify')
                        for step in ['download', 'installer', 'verify']]
                failure = dict(actions=[action], result='error')
                with self.assertRaisesRegex(RuntimeError, action + ' error'):
                    require_steps('update', rows + [failure])
                require_steps('update', [failure] + rows)

    def test_wrapper_exit_cannot_hide_a_failed_read_or_permission_denial(self):
        for output, expected in [('Permission denied', 'denied'),
                                 ('Moli Web Fetch OK\nverification client exited: 1', 'error'),
                                 ('Could not check for updates, keeping the installed Moli.', 'ok')]:
            with self.subTest(output=output):
                item = dict(type='command_execution', exit_code=0, command='node ~/.moli-web/setup.mjs verify',
                            aggregated_output=output)
                row, = summarize('codex', json.dumps(dict(type='item.completed', item=item)))
                self.assertEqual(row['result'], expected)

    def test_echo_and_compound_commands_cannot_replace_a_verifier(self):
        command = 'node ~/.moli-web/setup.mjs verify'
        check_id = '01234567-1234-4567-89ab-0123456789ab'
        line = 'claude Moli Web Fetch OK 2026-12-29T10:48:22.637Z 1149 ms ' + check_id

        def parse(cmd, output):
            item = dict(type='command_execution', command=cmd, exit_code=0, aggregated_output=output)
            return next(summarize('codex', json.dumps(dict(type='item.completed', item=item))))

        self.assertFalse(parse('echo ' + command, line)['actions'])
        self.assertNotIn('receipt', parse(command, 'Moli Web Fetch OK'))
        self.assertEqual(parse("/bin/zsh -lc '" + command + "'", line)['receipt'], check_id)
        with self.assertRaisesRegex(RuntimeError, 'separately'):
            require_steps('update', [parse('sh moli-web-fetch.sh && ' + command, line)])

    def test_trailing_success_cannot_mask_an_installer_failure(self):
        for suffix in [' ;true', ';true', '\ntrue', ' |true', '||true', ' &true', ' $(true)']:
            with self.subTest(suffix=suffix):
                cmd = 'env -u MOLI_BINARY sh moli-web-fetch.sh' + suffix
                item = dict(type='command_execution', command=cmd, exit_code=0)
                row, = summarize('codex', json.dumps(dict(type='item.completed', item=item)))
                self.assertEqual(row['actions'], ['compound'])

    def test_claude_text_blocks_preserve_the_verification_line(self):
        uid = '01234567-1234-4567-89ab-0123456789ab'
        line = 'claude Moli Web Fetch OK 2026-12-29T10:48:22.637Z 1149 ms ' + uid
        call = dict(name='Bash', id='x', input=dict(command='node ~/.moli-web/setup.mjs verify'))
        for content in [line, [dict(type='text', text='PRIVATE'), dict(type='text', text=line)]]:
            result = dict(type='tool_result', tool_use_id='x', content=content)
            events = [dict(type='assistant', message=dict(content=[call])),
                      dict(type='user', message=dict(content=[result]))]
            row, = summarize('claude', '\n'.join(map(json.dumps, events)))
            self.assertNotIn('PRIVATE', str(row))
            self.assertEqual(row.get('receipt'), uid)

    def test_network_failure_is_distinct_from_denial(self):
        item = dict(type='command_execution', exit_code=22, aggregated_output='curl: (22) returned error: 503',
                    command='curl https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh')
        rows = list(summarize('codex', json.dumps(dict(type='item.completed', item=item))))
        self.assertEqual((rows[0]['curl'], rows[0]['http']), (22, 503))
        with self.assertRaisesRegex(RuntimeError, 'download error'):
            require_steps('install', rows)


if __name__ == '__main__':
    unittest.main()
