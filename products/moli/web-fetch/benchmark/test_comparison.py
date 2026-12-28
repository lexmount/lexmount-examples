"""A portable report must handle subsets and untrusted model output."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from report import CLIENTS, render


class Comparison(unittest.TestCase):
    def test_single_category_with_html_answer(self):
        answer = "</script><script>alert(1)</script>"
        run = dict(answer=answer, session="private-session", tokens=200, seconds=4,
                   ok=False, reads=1, searches=0, actions=[dict(tool="openPage")])
        pair = dict(number=1, key=["page", "question"], url="https://example.org",
                    native=run, moli=dict(run, tokens=100, ok=True))
        with TemporaryDirectory() as folder:
            render(Path(folder), {key: [pair] for key in CLIENTS}, {"page": "web"},
                   {"native": 27, "moli": 19}, assigned=True)
            page = (Path(folder) / "report.html").read_text()
        self.assertNotIn(answer, page)
        self.assertNotIn("private-session", page)
        self.assertNotIn("811 题", page)
        payload = page.split("const [families,summary,records,overhead]=", 1)[1]
        (categories, results, cases, overhead), _ = json.JSONDecoder().raw_decode(payload)
        self.assertEqual(list(categories), ["web"])
        self.assertEqual(overhead, [27, 19])
        for groups in results.values():
            for native, moli, outcomes in groups:
                self.assertEqual((native["rate"], moli["rate"]), (0, 1))
                self.assertEqual(outcomes, [0, 1, 0, 0])
                self.assertEqual(moli["tokens_p95"], 100)
        self.assertEqual(cases[0][0]["native"]["answer"], answer)

    def test_activity_counts_are_nonnegative_integers(self):
        for key in ("reads", "searches"):
            for value in ("<em>not a count</em>", -1, True, 1.5, None, 0):
                with self.subTest(field=key, value=value), TemporaryDirectory() as folder:
                    run = dict(answer="{}", tokens=1, seconds=1, reads=0, searches=0, ok=False)
                    pair = dict(number=1, key=["page", "query"], url="https://example.org",
                                native=run, moli=dict(run, **{key: value}))
                    args = (Path(folder), {k: [pair] for k in CLIENTS},
                            {"page": "web"}, {"native": 0, "moli": 0})
                    if value == 0:
                        render(*args)
                        self.assertTrue((Path(folder) / "report.html").exists())
                    else:
                        with self.assertRaisesRegex(ValueError, key):
                            render(*args)
                        self.assertFalse((Path(folder) / "report.html").exists())
