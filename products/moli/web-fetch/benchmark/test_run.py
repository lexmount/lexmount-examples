import os
from pathlib import Path
import unittest
from unittest.mock import patch

import run


class Benchmark(unittest.TestCase):
    def test_both_arms_start_the_unwrapped_cli(self):
        path = "/home/user/.moli-web/shims:/bin:/tmp/project/.moli-web:/usr/bin"
        with patch.dict(os.environ, PATH=path):
            for arm in ("native", "moli"):
                _, env = run.command("claude", arm, "/bin/moli", Path("calls"))
                self.assertEqual(env["PATH"], "/bin:/usr/bin")

    def test_installed_override_does_not_leak_into_control(self):
        with patch.dict(os.environ, CLAUDE_CODE_WEBFETCH_MCP_TOOL="other", MOLI_WEB_LOG="old"):
            for arm in ("native", "moli"):
                cmd, env = run.command("claude", arm, "/bin/moli", Path("calls"))
                self.assertNotIn("--agents", cmd)
                self.assertEqual(env["CLAUDE_CODE_WEB_FETCH_AGENT"], "1")
                self.assertEqual("CLAUDE_CODE_WEBFETCH_MCP_TOOL" in env, arm == "moli")
                self.assertEqual("MOLI_WEB_LOG" in env, arm == "moli")

    def test_cannot_substitute_a_custom_reader_or_skip_mcp(self):
        child = dict(agentId="id", agentType="web-fetch", resolvedModel=run.MODEL,
                     status="completed", toolsUsed=["WebFetch"], totalDurationMs=2000)
        events = [
            dict(type="assistant", parent_tool_use_id="call", message=dict(content=[dict(name="WebFetch")])),
            dict(type="user", tool_use_result=child),
            dict(type="result", session_id="s", subagent_stats=dict(spawned=1), result="{}",
                 modelUsage={run.MODEL: dict(inputTokens=20, outputTokens=3,
                                             cacheReadInputTokens=10, cacheCreationInputTokens=1)},
                 usage=dict(input_tokens=2, output_tokens=1, cache_creation_input_tokens=1,
                            cache_read_input_tokens=2)),
        ]
        with self.assertRaises(ValueError):
            run.measure("claude", "moli", events, [])
        self.assertEqual(run.measure("claude", "native", events, [])["tokens"], 34)
        child["agentType"] = "general-purpose"
        with self.assertRaises(ValueError):
            run.measure("claude", "native", events, [])

    def test_repeated_search_counts_even_a_failed_search_once(self):
        def search(ok):
            return dict(type="item.completed", item=dict(type="mcp_tool_call", server="moli",
                        tool="web_search", result={"_meta": dict(ok=ok, tokens=81)}))
        events = [
            dict(type="thread.started", thread_id="id"), search(False), search(True),
            dict(type="item.completed", item=dict(type="mcp_tool_call", server="moli", tool="web_fetch")),
            dict(type="turn.completed", usage=dict(input_tokens=120, cached_input_tokens=100, output_tokens=3))
        ]
        row = run.measure("codex", "moli", events, [])
        self.assertEqual((row["reads"], row["searches"], row["tokens"]), (1, 2, 285))
        with self.assertRaises(ValueError):
            run.measure("codex", "native", events, [])
        with self.assertRaises(ValueError):
            run.measure("codex", "moli", events[:-1], [])

    def test_moli_search_needs_no_additional_model_tokens(self):
        events = [dict(type="thread.started", thread_id="id")]
        for action in ("search", "open", "find"):
            events.append(dict(type="item.completed", item=dict(type="mcp_tool_call", server="moli",
                               tool="web", arguments=dict(action=action))))
        events.append(dict(type="turn.completed", usage=dict(input_tokens=100, output_tokens=5)))
        row = run.measure("codex", "moli", events, [])
        self.assertEqual((row["reads"], row["searches"], row["tokens"]), (2, 1, 105))

    def test_shell_permission_is_symmetric_and_opt_in(self):
        for client_arm in ("native", "moli"):
            for mode in (None, "closed", "prompt", "shell", "both", "page"):
                cmd, _ = run.command("codex", client_arm, "/bin/moli", Path("log"), mode)
                self.assertEqual("shell_tool" in cmd, mode not in ("both", "shell"))
                self.assertEqual("workspace-write" in cmd, bool(mode))
                if mode == "page":
                    self.assertIn("--ephemeral", cmd)
                    self.assertIn("sandbox_workspace_write.network_access=false", cmd)
                self.assertEqual('web_search="live"' in cmd, client_arm == "native")

    def test_question_does_not_include_the_reference(self):
        q = dict(query="Who won?", schema={"type": "object"}, answer={"name": "Zed"})
        self.assertNotIn("Zed", run.prompt("https://example.org", q))


if __name__ == "__main__":
    unittest.main()
