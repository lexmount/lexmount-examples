"""Run manually with python3 diagnostics_check.py. No account needed."""
import json
import unittest

from diagnostics import require_steps, summarize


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
        rows[-1]['verified'] = True
        require_steps('update', rows)

    def test_receipt_from_before_the_last_install_does_not_count(self):
        rows = [dict(actions=[step], result='ok', verified=step == 'verify')
                for step in ['download', 'installer', 'verify', 'installer']]
        with self.assertRaisesRegex(RuntimeError, 'verify'):
            require_steps('update', rows)
        require_steps('update', rows[:3])

    def test_a_failed_final_attempt_cannot_be_hidden_by_an_earlier_success(self):
        for action in ['download', 'installer', 'verify']:
            with self.subTest(action=action):
                rows = [dict(actions=[step], result='ok', verified=step == 'verify')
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

    def test_network_failure_is_distinct_from_denial(self):
        item = dict(type='command_execution', exit_code=22, aggregated_output='curl: (22) returned error: 503',
                    command='curl https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh')
        rows = list(summarize('codex', json.dumps(dict(type='item.completed', item=item))))
        self.assertEqual((rows[0]['curl'], rows[0]['http']), (22, 503))
        with self.assertRaisesRegex(RuntimeError, 'download error'):
            require_steps('install', rows)


if __name__ == '__main__':
    unittest.main()
