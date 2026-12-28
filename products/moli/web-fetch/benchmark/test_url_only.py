import unittest

from url_only import audit, trace

URL = "https://example.org/products?id=1"
PAGE = dict(
    type="webSearch",
    action=dict(type="openPage", url=URL),
    results=[dict(type="text_result", title="Product", snippet="Total lines: 30")],
)
MOLI = dict(
    type="mcpToolCall",
    server="moli",
    tool="web_fetch",
    status="completed",
    arguments=dict(url=URL),
    result={"_meta": {"ok": True}, "content": [{"type": "text", "text": "Product"}]},
)


class URLOnly(unittest.TestCase):
    def check(self, arm, items):
        return audit(URL, arm, trace(items))

    def test_same_page_repeated_reads_and_find(self):
        find = dict(type="webSearch", action=dict(type="findInPage", url=None))
        self.assertEqual(self.check("native", [PAGE, PAGE, find]), "read")
        self.assertEqual(
            self.check("moli", [MOLI, dict(MOLI, arguments=dict(url=URL, offset=20))]),
            "read",
        )
        self.assertNotEqual(self.check("native", [find, PAGE]), "read")

    def test_single_tool_checks_actions_even_on_failed_searches(self):
        def call(action, **kwargs):
            return dict(MOLI, tool="web", arguments=dict(action=action, **kwargs))

        opened = call("open", url=URL)
        find = call("find", url=URL, find="Product")
        self.assertEqual(self.check("moli", [opened, find]), "read")
        self.assertEqual(self.check("moli", [find]), "read")
        self.assertEqual(
            self.check("moli", [opened, call("find", url=URL + "0")]), "other_url"
        )
        self.assertEqual(self.check("moli", [opened, call("other")]), "unverified")
        failed = dict(call("search", query="Product"), result=None)
        self.assertEqual(self.check("moli", [failed, opened]), "search")
        self.assertEqual(self.check("moli", [opened, failed]), "search")

    def test_correct_answer_must_not_rescue_disallowed_tools(self):
        for first, arm, search in [
            (PAGE, "native", dict(type="webSearch", action=dict(type="search"))),
            (MOLI, "moli", dict(MOLI, tool="web_search")),
        ]:
            for item in [
                search,
                dict(type="commandExecution"),
                dict(type="webSearch", action=dict(type="other")),
                dict(type="unrecognizedTool"),
                dict(MOLI, arguments=dict(url=URL + "0")),
                dict(PAGE, action=dict(type="openPage", url=URL + "0")),
            ]:
                for items in ([item, first], [first, item]):
                    self.assertNotEqual(self.check(arm, items), "read", items)

    def test_unrecognized_web_action_preserves_evidence_without_granting_credit(self):
        item = dict(
            PAGE,
            action={"type": "other"},
            query="",
            results=[dict(url=URL, title="Internal Error")],
        )
        evidence = trace([PAGE, item])
        self.assertFalse(evidence[-1]["has_query"])
        self.assertEqual(evidence[-1]["result_urls"], [URL])
        self.assertEqual(evidence[-1]["warning"], "Internal Error")
        self.assertEqual(audit(URL, "native", evidence), "unverified")

    def test_interstitial_with_lines_cannot_supply_the_answer(self):
        for title in ("Internal Error", "Bot interception checkpoint", "Oh noes!"):
            warning = dict(PAGE, results=[dict(PAGE["results"][0], title=title)])
            self.assertEqual(self.check("native", [warning]), "no_body")
            self.assertEqual(self.check("native", [warning, PAGE]), "read")
            self.assertEqual(self.check("native", [PAGE, warning]), "read")

    def test_read_failure_does_not_count_as_evidence(self):
        for arm, first, failed in [
            (
                "native",
                PAGE,
                dict(PAGE, results=[dict(type="text_result", title="Internal Error")]),
            ),
            ("native", PAGE, dict(PAGE, results=[])),
            (
                "native",
                PAGE,
                dict(
                    PAGE, results=[dict(type="text_result", snippet="Total lines: 0")]
                ),
            ),
            ("moli", MOLI, dict(MOLI, result={"_meta": {"ok": False}})),
        ]:
            self.assertEqual(self.check(arm, [failed]), "no_body")
            self.assertEqual(self.check(arm, [failed, first]), "read")
            self.assertEqual(
                self.check(arm, [dict(type="agentMessage", text="correct")]), "no_read"
            )

    def test_page_metadata_or_missing_find_is_not_body_text(self):
        for text in [
            "[characters 8-8 of 8. Links starting with / belong to the page's site.]\n\n",
            '"word" does not appear after character 0. The page has 100 characters.',
        ]:
            result = dict(MOLI["result"], content=[dict(type="text", text=text)])
            self.assertEqual(self.check("moli", [dict(MOLI, result=result)]), "no_body")

    def test_source_filter_preserves_denominator_and_content_score(self):
        import json

        from url_only import score

        tasks = [(("page", "question"), (URL, {}))]

        def row(name, actions):
            return dict(
                session=name,
                tokens=1,
                seconds=1,
                searches=0,
                reads=1,
                commands=0,
                actions=trace(actions),
                answer='{"x": 1}',
            )

        records = [
            dict(
                number=1,
                key=tasks[0][0],
                url=URL,
                native=row(
                    "a", [PAGE, dict(type="webSearch", action=dict(type="other"))]
                ),
                moli=row("b", [MOLI]),
            )
        ]
        contract = dict(
            strict_json=json.loads,
            score=lambda truth, answers: dict(
                queries=[
                    dict(case_id=k, accepted=answers[k] == {"x": 1}) for k in truth
                ]
            ),
        )
        score(records, tasks, contract)
        self.assertTrue(records[0]["native"]["matched"])
        self.assertFalse(records[0]["native"]["ok"])
        self.assertTrue(records[0]["moli"]["ok"])
        records[0]["moli"]["searches"] = 1
        with self.assertRaises(ValueError):
            score(records, tasks, contract)
        with self.assertRaises(ValueError):
            score([], tasks, contract)

    def test_url_only_experiment_matches_reader_only_installation(self):
        import json
        import os
        import subprocess
        import tempfile
        import tomllib
        from pathlib import Path
        from unittest.mock import patch

        from children import Dispatcher
        from run import SERVER

        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            for name in ("moli", "codex"):
                binary = home / name
                binary.write_text('#!/bin/sh\nprintf "%0500d" 1\n')
                binary.chmod(0o755)
            moli = str(home / "moli")
            env = dict(
                HOME=directory,
                PATH=directory + ":" + os.environ["PATH"],
                MOLI_OPENAI_API_KEY="sk-proj-DO-NOT-PERSIST",
                MOLI_SEARCH_PROVIDER="off",
                CODEX_HOME=str(home / ".codex"),
                MOLI_BINARY=moli,
            )
            subprocess.run(
                ["node", SERVER.with_name("setup.mjs"), "install"],
                env=env,
                check=True,
                capture_output=True,
            )
            self.assertNotIn(
                "DO-NOT-PERSIST", (home / ".codex/config.toml").read_text()
            )
            installed = tomllib.loads((home / ".codex/config.toml").read_text())
            server = installed["mcp_servers"]["moli"]
            with (
                patch.dict(os.environ, env),
                patch("children.subprocess.Popen") as popen,
                patch("children.threading.Thread"),
            ):
                Dispatcher(home, home, moli, url_only=True)
                args = popen.call_args.args[0]
            cfg = {k: json.loads(v) for k, v in (a.split("=", 1) for a in args[3::2])}
            self.assertEqual(cfg["web_search"], installed["web_search"])
            self.assertEqual(cfg["web_search"], "disabled")
            self.assertEqual(cfg["mcp_servers.moli.args"][1:], server["args"][1:])
            self.assertEqual(server["args"][1:], ["--tools", "web"])
            self.assertEqual(
                Path(server["args"][0]).read_bytes(),
                Path(cfg["mcp_servers.moli.args"][0]).read_bytes(),
            )
            self.assertEqual(
                cfg["mcp_servers.moli.omit_tools_from"], server["omit_tools_from"]
            )
            self.assertEqual(cfg["mcp_servers.moli.env.MOLI_SEARCH_PROVIDER"], server["env"]["MOLI_SEARCH_PROVIDER"])
            self.assertEqual(cfg["mcp_servers.moli.env_vars"], server["env_vars"])
            self.assertFalse(cfg["features.shell_tool"])
            self.assertTrue(cfg["features.multi_agent_v2"])


class ClientReceipts(unittest.TestCase):
    def test_transport_notice_does_not_hide_a_tool_or_invalidate_a_read(self):
        from page_runs import process_trace

        def event(**item):
            return dict(type="item.completed", item=item)

        transport = event(
            type="error",
            message="Falling back from WebSockets to HTTPS transport. HTTP 403",
        )
        page = event(
            type="web_search",
            action=dict(type="open_page", url=URL),
            results=PAGE["results"],
        )
        self.assertEqual(audit(URL, "native", process_trace([transport, page])), "read")
        for extra in (
            event(type="command_execution"),
            event(type="web_search", action=dict(type="search")),
            event(type="error", message="unknown action"),
        ):
            self.assertNotEqual(
                audit(URL, "native", process_trace([page, transport, extra])), "read"
            )

    def test_claude_needs_body_and_a_matching_backend(self):
        from page_runs import claude_trace

        def call(text, url=URL):
            return [
                dict(
                    type="assistant",
                    parent_tool_use_id="parent",
                    message=dict(
                        content=[
                            dict(
                                type="tool_use",
                                name="WebFetch",
                                id="a",
                                input=dict(url=url),
                            )
                        ]
                    ),
                ),
                dict(
                    type="user",
                    parent_tool_use_id="parent",
                    message=dict(
                        content=[
                            dict(type="tool_result", tool_use_id="a", content=text)
                        ]
                    ),
                ),
            ]

        body = call("<fetched-web-content>Product</fetched-web-content>")
        backend = [dict(input=dict(url=URL), chars=80, ok=True)]
        self.assertEqual(audit(URL, "native", claude_trace(body, []), "claude"), "read")
        self.assertEqual(
            audit(URL, "moli", claude_trace(body, backend), "claude"), "read"
        )
        self.assertEqual(
            audit(URL, "moli", claude_trace(body, []), "claude"), "no_body"
        )
        for warning in [
            "REDIRECT DETECTED",
            "The server returned HTTP 404 Not Found.",
            "",
        ]:
            self.assertEqual(
                audit(URL, "native", claude_trace(call(warning), []), "claude"),
                "no_body",
            )
        self.assertEqual(
            audit(
                URL,
                "moli",
                claude_trace(body + call("other", URL + "2"), backend),
                "claude",
            ),
            "other_url",
        )
