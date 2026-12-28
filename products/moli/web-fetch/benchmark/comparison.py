"""Shared offline layout for paired Web Extract reports. Keep run data out of the template."""

import json
from pathlib import Path

HERE = Path(__file__).parent
CLIENT_ORDER = ("codex", "child", "claude")  # Stable data indices, independent of display order.
FIELDS = "track client reader passed count rate tokens_mean tokens_p50 tokens_p95 seconds_mean seconds_p50 seconds_p95".split()


def asset(name):
    return (HERE / name).read_text(encoding="utf-8")


def layout(**parts):
    return asset("comparison.html").format(**parts)


def write_report(out, records, rows, mapping, overhead, tracks, *, assigned):
    count = len(records["child"])
    families = {k: name for k, name in tracks.items() if any(r[0] == k for r in rows)}
    summary = {k: [] for k in ("all", *families)}
    details = []
    for client in CLIENT_ORDER:
        pairs = records[client]
        for track in summary:
            arms = [dict(zip(FIELDS, r, strict=True)) for r in rows if r[:2] == [track, client]]
            outcomes = [0] * 4
            for pair in pairs:
                if track == "all" or mapping[pair["key"][0]] == track:
                    outcomes[2 * pair["native"]["ok"] + pair["moli"]["ok"]] += 1
            summary[track].append([*arms, outcomes])
        items = []
        for pair in pairs:
            item = {k: pair[k] for k in ("number", "key", "url")}
            item["track"] = mapping[pair["key"][0]]
            for arm in ("native", "moli"):
                run = pair[arm]
                item[arm] = {k: run[k] for k in ("ok", "seconds", "tokens", "answer", "reads", "searches")}
                item[arm]["actions"] = [
                    {k: a[k] for k in ("tool", "term", "find", "warning", "error") if k in a}
                    for a in run.get("actions", []) if isinstance(a, dict) and "tool" in a
                ]
            items.append(item)
        details.append(items)

    source = [families, summary, details, [overhead["native"], overhead["moli"]]]
    data = json.dumps(source, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    method = ("每题只读指定网址。答案匹配且能核实指定页的读取记录才算通过。"
              if assigned else "历史评测允许搜索和联网命令。请在同一运行方式内比较。")
    body = layout(
        takeaway="",
        accounting="<p>主会话分派用量仅计入上方总量和含分派均值。</p>",
        categories="网页分类",
        selection="每类优先展示两种方法结果不同的第一题。可按题号查看全部记录。",
    )
    page = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moli Web Fetch · Web Extract 评测报告</title><style>{asset('comparison.css')}</style></head>
<body id="top"><nav><div><a href="#top">Web Extract</a><a href="#overall-ranking">总览</a>
<a href="#results">分类</a><a href="#examples">逐题对比</a></div></nav>
<header><div><h1>Moli Web Fetch · Web Extract 评测报告</h1><p>每组 {count} 题。{method}</p></div></header>
{body}</main><script>
const [families,summary,records,overhead]={data}
{asset('comparison.js')}
{asset('details.js')}
</script></body></html>"""
    (out / "report.html").write_text(page, encoding="utf-8")
