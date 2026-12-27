# /// script
# requires-python = ">=3.11"
# dependencies = ["jsonschema==4.26.0", "simplejson==3.20.2"]
# ///
"""Score paired runs and regenerate the six-way Web Extract breakdown."""

import argparse
import csv
import json
from html import escape
from pathlib import Path
from statistics import mean, median
from zipfile import ZipFile

from run import DATA, DATA_HASH, SCORER, SCORER_HASH, cases, digest, pinned

FETCH = (
    "https://huggingface.co/datasets/Lexmount/LexBench-Web-Fetch/resolve/"
    "e4e036818c48a813f9a40f6e8f350c55e8132c59/definitions/evaluation/content-scopes-530/tasks.json"
)
FETCH_HASH = "6ae76832f1594e410ab36371c7841a5bd6b4fa65dab39bd6496a8f07c5b22b85"
TRACKS = dict(
    web="静态网站",
    dynamic="动态网站",
    challenge="热门网站",
    risk_control="风控网站",
    articles="文章",
    document="文档正文",
    web_media="网页内嵌媒体",
    media_file="直接媒体文件",
)
CLIENTS = {"codex": "Codex 进程", "child": "Codex 子代理", "claude": "Claude Code"}
READERS = {"native": "原版", "moli": "Moli"}


def families(data):
    result = {}
    for case in json.loads(data)["cases"]:
        track = case["track"]
        if track in ("video", "image"):
            track = "media_file" if case["task_kind"] == "file" else "web_media"
        if track not in TRACKS or case["id"] in result:
            raise ValueError("Unknown family or duplicate page")
        result[case["id"]] = track
    return result


def stats(values):
    values = sorted(values)
    return mean(values), median(values), values[(95 * len(values) - 1) // 100]


def validate(records, tasks, scorer):
    """Reject missing pairs, unequal populations, reused sessions and changed verdicts."""
    seen = set()
    truth = {
        str(i): {"task": dict(unit="query", page_id=k[0], queries=[q])}
        for i, (k, (_, q)) in enumerate(tasks)
    }
    for client in CLIENTS:
        pairs = records[client]
        if len(pairs) != len(tasks):
            raise ValueError("All methods must have the same number of cases")
        for arm in READERS:
            answers = {}
            for i, (pair, (key, (url, q))) in enumerate(zip(pairs, tasks)):
                if pair["number"] != i + 1 or tuple(pair["key"]) != key or pair["url"] != url:
                    raise ValueError("Question order or URL mismatch")
                row = pair[arm]
                if not row["session"] or row["session"] in seen:
                    raise ValueError("Duplicate or missing session")
                seen.add(row["session"])
                if row["tokens"] <= 0 or row["seconds"] <= 0:
                    raise ValueError("Incomplete measurement")
                try:
                    answers[str(i)] = scorer["strict_json"](row["answer"])
                except (ValueError, TypeError):
                    answers[str(i)] = None
            for result in scorer["score"](truth, answers)["queries"]:
                if pairs[int(result["case_id"])][arm]["ok"] != result["accepted"]:
                    raise ValueError("Verdict differs from the pinned scorer")


def summary(records, mapping):
    for family in ("all", *TRACKS):
        for client in CLIENTS:
            pairs = [p for p in records[client] if family == "all" or mapping[p["key"][0]] == family]
            if not pairs:
                continue
            for arm in READERS:
                rows = [p[arm] for p in pairs]
                passed = sum(r["ok"] for r in rows)
                yield [
                    family,
                    client,
                    arm,
                    passed,
                    len(rows),
                    passed / len(rows),
                    *(x for k in ("tokens", "seconds") for x in stats(r[k] for r in rows)),
                ]


def render(out, records, mapping, overhead, *, assigned=False):
    rows = list(summary(records, mapping))
    with (out / "summary.csv").open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(
            "track client reader passed count rate tokens_mean tokens_p50 tokens_p95 seconds_mean seconds_p50 seconds_p95".split()
        )
        writer.writerows(rows)
    with (out / "cases.csv").open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow("track client reader number page query pass tokens seconds reads searches".split())
        for client in CLIENTS:
            for p in records[client]:
                for arm in READERS:
                    r = p[arm]
                    writer.writerow(
                        [
                            mapping[p["key"][0]],
                            client,
                            arm,
                            p["number"],
                            *p["key"],
                            r["ok"],
                            r["tokens"],
                            r["seconds"],
                            r["reads"],
                            r["searches"],
                        ]
                    )
    html = [
        """<!doctype html><html lang="zh-CN"><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Web Extract 评测报告</title>
<style>body{font:16px/1.65 system-ui;color:#17212b;background:#f6f8fb;margin:auto;max-width:1150px;padding:3vw}
section{overflow:auto}table{background:white;width:100%;border-collapse:collapse;white-space:nowrap}
td,th{padding:10px 14px;text-align:right;border-bottom:1px solid #d9e2ea}th{background:#eef3f8}
td:first-child,th:first-child{text-align:left}a{color:#1268d8;margin-right:16px;display:inline-block}
b{color:#1268d8}h1{margin:12px 0}h2{margin:36px 0 8px}p{color:#5d6b78}</style>
<main><b>Web Extract · 实测报告</b><h1>Web Extract 评测报告</h1>"""
    ]
    html.append(f"<p>{len(records['child'])} 道题 · 6 种方法 · 按任务通过率排序。</p>")
    html.append(
        "".join(f'<a href="#{k}">{v}</a>' for k, v in TRACKS.items() if any(r[0] == k for r in rows))
    )
    html.append(
        "<p>每题只读指定网址。答案匹配且有对应的页面内容记录才算通过。搜索、命令、其他网址或无法核实的动作不计分。每题用量和秒数依次为均值、P50、P95。进程组计启动时间，Codex 子代理单列主会话用量。</p>"
        if assigned else "<p>每题用量和秒数依次列出均值、P50、P95。进程组计入启动时间。Codex 子代理组仅计子任务和内层搜索，允许执行联网命令。主会话分派用量单列。</p>"
    )
    for family, label in {"all": "任务通过率排名", **TRACKS}.items():
        selected = [r for r in rows if r[0] == family]
        if not selected:
            continue
        html.append(f'<section id="{family}"><h2>{escape(label)} · {selected[0][4]} 题</h2>')
        differences = []
        for client, name in CLIENTS.items():
            a, b = [r[5] for r in selected if r[1] == client]
            differences.append(f"{name} {(b - a) * 100:+.1f}")
        html.append("<p>换用 Moli 后的通过率变化（百分点）　" + "　".join(differences) + "</p>")
        html.append(
            "<table><tr><th>方法</th><th>通过</th><th>通过率</th><th>每题 token</th><th>每题秒数</th></tr>"
        )
        for _, client, arm, passed, count, rate, *v in sorted(selected, key=lambda row: -row[5]):
            tokens = " / ".join(f"{x:,.0f}" for x in v[:3])
            seconds = " / ".join(f"{x:.2f}" for x in v[3:])
            html.append(
                f"<tr><td>{CLIENTS[client]} · {READERS[arm]}</td><td>{passed}/{count}</td>"
                f"<td>{rate:.1%}</td><td>{tokens}</td><td>{seconds}</td></tr>"
            )
        html.append("</table></section>")
    html.append("<h2>Codex 主会话的分派用量</h2>")
    for arm, name in READERS.items():
        total = sum(r[arm]["tokens"] for r in records["child"])
        html.append(
            f"<p>{name}　主会话 {overhead[arm]:,} token，含子任务合计 {total + overhead[arm]:,} token。</p>"
        )
    (out / "report.html").write_text("".join(html) + "</main></html>", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("results"))
    parser.add_argument("--bundle", type=Path, help="Re-score a portable six-method archive offline")
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    inputs = {
        "definition.json": (DATA, DATA_HASH),
        "query_contract.py": (SCORER, SCORER_HASH),
        "fetch530.json": (FETCH, FETCH_HASH),
    }
    if args.bundle:
        with ZipFile(args.bundle) as archive:
            files = {key: archive.read(key) for key in inputs}
            records = json.loads(archive.read("six.json"))
            overhead = json.loads(archive.read("dispatch.json"))
    else:
        files = {key: pinned(out / key, url, sha) for key, (url, sha) in inputs.items()}
        records = {
            key: json.loads(
                (out / ("children" if key == "child" else "") / (key + "-pairs.json")).read_bytes()
            )
            for key in CLIENTS
        }
        overhead = json.loads((out / "children" / "dispatch.json").read_bytes())
    for key, (_, sha) in inputs.items():
        if digest(files[key]) != sha:
            raise ValueError("Invalid input hash: " + key)
    tasks = cases(files["definition.json"])
    count = len(records["child"])
    if not 1 <= count <= len(tasks):
        raise ValueError("Expected 1–811 questions")
    scorer = {}
    exec(compile(files["query_contract.py"], SCORER, "exec"), scorer)
    validate(records, tasks[:count], scorer)
    render(out, records, families(files["fetch530.json"]), overhead)
    if not args.bundle:
        with ZipFile(out / "six.zip", "w", compression=8) as archive:
            for key, value in files.items():
                archive.writestr(key, value)
            archive.writestr("six.json", json.dumps(records))
            archive.writestr("dispatch.json", json.dumps(overhead))
    print(out / "report.html")


if __name__ == "__main__":
    main()
