# /// script
# requires-python = ">=3.11"
# dependencies = ["jsonschema==4.26.0", "simplejson==3.20.2"]
# ///
"""Check saved Codex process or Claude Code receipts against the assigned page."""

import argparse
import json
import re
from pathlib import Path

from run import DATA_HASH, MODEL, cases, digest, measure, prompt
from url_only import READERS, bundle, questions, trace


def process_trace(events):
    items = []
    names = {
        "web_search": "webSearch",
        "mcp_tool_call": "mcpToolCall",
        "agent_message": "agentMessage",
        "command_execution": "commandExecution",
    }
    for e in events:
        if e["type"] != "item.completed":
            continue
        item = e["item"].copy()
        if item["type"] == "error" and item.get("message", "").startswith(
            "Falling back from WebSockets to HTTPS transport."
        ):
            continue
        item["type"] = names.get(item["type"], item["type"])
        if item["type"] == "webSearch":
            action = (item.get("action") or {}).copy()
            action["type"] = {
                "open_page": "openPage",
                "find_in_page": "findInPage",
            }.get(action.get("type"), action.get("type"))
            item["action"] = action
        items.append(item)
    return trace(items)


def claude_trace(events, calls):
    actions, pending = [], {}
    for e in events:
        if e["type"] not in ("assistant", "user"):
            continue
        for item in e["message"]["content"]:
            if not isinstance(item, dict):
                continue
            if item.get("type") == "tool_use":
                name = item["name"]
                if name == "Agent" and not e.get("parent_tool_use_id"):
                    continue
                if name == "WebFetch" and e.get("parent_tool_use_id"):
                    action = dict(tool=name, url=item["input"].get("url"), chars=0)
                    pending[item["id"]] = action
                    actions.append(action)
                else:
                    actions.append(
                        dict(
                            tool={
                                "WebSearch": "search",
                                "Bash": "unexpected/commandExecution",
                            }.get(name, "unexpected/" + name)
                        )
                    )
            if item.get("type") == "tool_result" and item.get("tool_use_id") in pending:
                action = pending.pop(item["tool_use_id"])
                text = item.get("content")
                if not item.get("is_error") and isinstance(text, str):
                    body = re.search(
                        r"<fetched-web-content>(.*?)</fetched-web-content>", text, re.S
                    )
                    if body:
                        action["chars"] = len(body[1].strip())
    for call in calls:
        actions.append(
            dict(
                tool="moli/backend",
                url=call["input"].get("url"),
                chars=call.get("chars", 0) if call["ok"] else 0,
            )
        )
    return actions


def replay(client, raw, out, count):
    if not 1 <= count <= 811:
        raise ValueError("Choose 1–811 questions")
    data = (raw / "definition.json").read_bytes()
    if digest(data) != DATA_HASH:
        raise ValueError("Changed data")
    tasks = cases(data)[:count]
    codex = client == "codex"
    prompts = (
        list(questions(tasks, True).values())
        if codex
        else [prompt(u, q) for _, (u, q) in tasks]
    )
    fingerprint = digest(json.dumps(prompts).encode())
    if codex and (raw / "prompts.sha256").read_text() != fingerprint:
        raise ValueError("Wrong process prompt manifest")
    rows = []
    children = set()
    for number, (key, (url, _)) in enumerate(tasks, 1):
        pair = dict(number=number, key=key, url=url)
        for arm in READERS:
            name = digest(json.dumps(key).encode())
            receipt = json.loads((raw / f"{client}-{arm}-{name}.json").read_bytes())
            if receipt["k"] != list(key):
                raise ValueError("Wrong receipt")
            events, calls = receipt["events"], receipt["calls"]
            row = measure(client, arm, events, calls)
            if codex:
                actions = process_trace(events)
            else:
                if row["child"] in children:
                    raise ValueError("Repeated Claude child")
                children.add(row["child"])
                actions = claude_trace(events, calls)
                row["searches"] = sum(a["tool"] == "search" for a in actions)
            pair[arm] = dict(
                row,
                seconds=receipt["s"],
                actions=actions,
                commands=sum(
                    a["tool"] == "unexpected/commandExecution" for a in actions
                ),
            )
        rows.append(pair)
    out.mkdir(parents=True, exist_ok=True)
    if out.resolve() == raw.resolve():
        raise ValueError("Keep outputs separate from raw receipts")
    (out / "definition.json").write_bytes(data)
    (out / "query_contract.py").write_bytes((raw / "query_contract.py").read_bytes())
    config = dict(client=client, model=MODEL, prompts=fingerprint)
    if (raw / f"{client}-config.json").exists():
        run = json.loads((raw / f"{client}-config.json").read_bytes())
        run["versions"] = list(run["versions"].values())
        config["run"] = run
    (out / "config.json").write_text(json.dumps(config))
    # Process totals already include the parent. No additional dispatcher cost.
    bundle(out, rows, dict.fromkeys(READERS, 0), count)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client", required=True, choices=("codex", "claude"))
    parser.add_argument("--raw", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--limit", type=int, default=811)
    args = parser.parse_args()
    replay(args.client, args.raw, args.out, args.limit)
