import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from children import collect
from report import CLIENTS, families, stats, summary
from run import private_codex_home


class SixMethods(unittest.TestCase):
    def test_custom_provider_key_is_not_forwarded_to_openai(self):
        for key, base in [("other", ""), ("sk-proj-test", "https://proxy.invalid/v1")]:
            with patch.dict(os.environ, OPENAI_API_KEY=key, OPENAI_BASE_URL=base):
                p = subprocess.run(
                    [str(Path(__file__).with_name("openai.sh"))],
                    capture_output=True,
                    text=True,
                    timeout=4,
                    env=dict(os.environ, PATH="/usr/bin:/bin"),
                )
                self.assertIn("official OpenAI project", p.stderr)
                self.assertNotIn(key, p.stderr)

    def test_new_profile_does_not_share_history_or_client_configuration(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, CODEX_HOME=folder):
            home = Path(folder)
            (home / "config.toml").write_text('web_search="disabled"')
            (home / "auth.json").write_text("test")
            target = home / "private"
            private_codex_home(target)
            self.assertEqual([p.name for p in target.iterdir()], ["auth.json"])
            (target / "auth.json").write_text("refreshed")
            self.assertEqual((home / "auth.json").read_text(), "test")
            self.assertFalse((home / "sessions").exists())

    def test_media_group_depends_on_delivery_and_not_the_url_suffix(self):
        cases = [
            {"track": "video", "id": "stream", "task_kind": "resource"},
            {"track": "image", "id": "download", "task_kind": "file"},
        ]
        self.assertEqual(
            families(json.dumps({"cases": cases})), {"stream": "web_media", "download": "media_file"}
        )

    def test_ranking_preserves_losing_arms_and_the_smallest_class(self):
        records = {
            k: [
                dict(
                    key=["img", "q"],
                    native=dict(ok=True, tokens=30, seconds=1),
                    moli=dict(ok=False, tokens=24, seconds=2),
                )
            ]
            for k in CLIENTS
        }
        rows = list(summary(records, {"img": "media_file"}))
        self.assertEqual([x[3] for x in rows], [1, 0] * 6)
        self.assertEqual(stats(range(1, 21)), (10.5, 10.5, 19))

    def test_parallel_answers_are_matched_by_child_not_completion_order(self):
        events, calls = [], []

        def emit(at, method, tid, **props):
            events.append([at, dict(method=method, params=dict(threadId=tid, **props))])

        def usage(at, tid, tokens):
            emit(at, "thread/tokenUsage/updated", tid, tokenUsage=dict(total=dict(totalTokens=tokens)))

        usage(0, "parent", 57)
        for tid in ("a", "b"):
            args = dict(
                task_name=tid,
                message="read " + tid,
                fork_turns="none",
                model="gpt-6-luna",
                reasoning_effort="low",
            )
            calls.append(dict(name="spawn_agent", call_id=tid, arguments=json.dumps(args)))
            emit(
                0,
                "item/completed",
                "parent",
                item=dict(
                    type="subAgentActivity",
                    kind="started",
                    id=tid,
                    agentThreadId=tid,
                    model="gpt-6-luna",
                    reasoningEffort="low",
                ),
            )
            emit(1, "turn/started", tid, turn=dict(id=tid))
        emit(
            2,
            "item/completed",
            "a",
            item=dict(
                type="mcpToolCall", server="moli", tool="web_search", result={"_meta": {"tokens": 33}}
            ),
        )
        for i, tid in enumerate(("b", "a")):
            usage(3 + i, tid, 100 + i)
            emit(
                3 + i, "item/completed", tid, item=dict(type="agentMessage", phase="final_answer", text=tid)
            )
            emit(4 + i, "turn/completed", tid, turn=dict(id=tid, status="completed"))

        def parse():
            return collect("parent", events, calls, {"a": "read a", "b": "read b"}, "moli")

        rows, parent = parse()
        self.assertEqual(parent, 57)
        self.assertEqual((rows["a"]["answer"], rows["a"]["seconds"], rows["a"]["tokens"]), ("a", 4, 134))
        self.assertEqual(rows["b"]["tokens"], 100)
        with self.assertRaises(ValueError):
            collect("parent", events, calls, {"a": "read a", "b": "read b"}, "native")
        calls[0]["arguments"] = calls[0]["arguments"].replace("none", "all")
        with self.assertRaises(ValueError):
            parse()
