# /// script
# requires-python = ">=3.11"
# dependencies = ["jsonschema==4.26.0", "simplejson==3.20.2"]
# ///
"""Paired Web Extract runs. Python dispatches the installed clients directly."""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile
import threading
import time
from urllib.request import urlopen
from urllib.error import URLError

SERVER = Path(__file__).resolve().parents[1] / "server.mjs"
MODEL = "gpt-6-luna"
DATA = ("https://huggingface.co/datasets/Lexmount/LexBench-Web-Extract/resolve/"
        "fef78a3900ad96eda8f25f8c482c41fed08dee79/definitions/live-reassessment-stable.json")
SCORER = ("https://raw.githubusercontent.com/lexmount/webstone/"
          "626c4aaf70823fac3b8db8f6a5c0b8556d7e1c4c/src/harness/web_extract/query_contract.py")
DATA_HASH = "28dfb8ea5a8ab89b735fe55493223ea2bd74ca2e876497371801525811913ec4"
SCORER_HASH = "48d52d217decba4467c0ab8cc168d8265e256da9541d5e9837b9762c3599e273"
DISPATCH = ('For each request, call Agent once with description="Read page", '
            'subagent_type="web-fetch", and prompt set to the user request verbatim. '
            'This is the only available reader. Use its response to answer the question. '
            'If the requested information is unavailable, return an empty JSON object. Reply with JSON only.')
CLIENTS = ("codex", "claude")


def reader_search():
    provider = os.getenv("MOLI_SEARCH_PROVIDER") or "off"
    if provider not in ("off", "openai", "moli"):
        raise ValueError("Benchmark search must be off, openai or moli")
    return provider


def digest(b):
    return hashlib.sha256(b).hexdigest()


def pinned(path, url, expected):
    if path.exists():
        data = path.read_bytes()
    else:
        for attempt in range(4):
            try:
                with urlopen(url, timeout=60) as response:
                    data = response.read()
                break
            except (URLError, TimeoutError):
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
    if digest(data) != expected:
        raise ValueError(f"Unexpected SHA-256 for {path}")
    if not path.exists():
        path.write_bytes(data)
    return data


def cases(data):
    tasks = {(p["id"], q["id"]): (p["url"], q)
             for p in json.loads(data)["pages"] for q in p["queries"]}
    if len(tasks) != 811:
        raise ValueError("Expected 811 distinct questions")
    return sorted(tasks.items(), key=lambda item: digest(json.dumps(item[0]).encode()))


def prompt(url, q):
    return (f"Extract data from the page at {url}\nQuestion: {q['query']}\n"
            f"JSON Schema: {json.dumps(q['schema'], sort_keys=True)}\n"
            "Use only that page. Reply with only the JSON object.")


def codex_task(url, q, natural):
    if not natural:
        return prompt(url, q)
    schema = json.dumps(q["schema"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return ("Extract according to the query and schema using your available tools. "
            "Do not access benchmark answers, prior runs, or other cases. Do not delegate. "
            "Your final reply must be only the JSON object matching the schema."
            f"\nURL: {url}\nQuery: {q['query']}\nSchema: {schema}")


def private_codex_home(home):
    """Only seed CLI authentication. Never persist benchmark history in the user's profile."""
    home.mkdir(mode=0o700)
    auth = Path(os.environ.get("CODEX_HOME", Path.home()/".codex"))/"auth.json"
    if auth.is_file():
        shutil.copyfile(auth, home/"auth.json")


def command(client, arm, binary, log, control=None):
    env = dict(os.environ)
    # Start the actual client for both arms, even after a user-wide installation.
    env["PATH"] = os.pathsep.join(
        folder for folder in os.get_exec_path()
        if not Path(folder).resolve().as_posix().endswith(("/.moli-web/shims", "/.moli-web"))
    )
    for name in ("CLAUDE_CODE_WEBFETCH_MCP_TOOL", "CLAUDE_CODE_WEB_FETCH_AGENT", "MOLI_WEB_LOG",
                 "MOLI_ALLOW_PRIVATE", "CLAUDECODE", "CLAUDE_CODE_SESSION_ID"):
        env.pop(name, None)
    moli = arm == "moli"
    if client == "codex":
        cmd = ["codex", "exec", "--ignore-user-config", "--json", "--ephemeral",
               "--skip-git-repo-check", "-s", "read-only", "--disable", "shell_tool",
               "-m", MODEL, "-c", "model_reasoning_effort=low",
               "-c", 'web_search="disabled"' if moli else 'web_search="live"']
        if control:
            # Only the shell switch and prompt vary within the four diagnostic arms.
            cmd = cmd[:cmd.index("-s")] + cmd[cmd.index("-m"):]
            cmd += ["-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=" + ("false" if control == "page" else "true"),
                    "-c", "features.apps=false", "-c", "features.plugins=false",
                    "-c", "features.memories=false", "-c", "skills.include_instructions=false"]
            if control in ("closed", "prompt", "page"):
                cmd += ["--disable", "shell_tool"]
        if moli:
            args = json.dumps([str(SERVER), "--tools", "web"])
            cmd += ["-c", 'mcp_servers.moli.command="node"', "-c", f"mcp_servers.moli.args={args}",
                    "-c", 'mcp_servers.moli.env_vars=' + ('["MOLI_OPENAI_API_KEY"]' if reader_search() == "openai" else "[]"),
                    "-c", f"mcp_servers.moli.env={{MOLI_BINARY={json.dumps(binary)},MOLI_SEARCH_PROVIDER={json.dumps(reader_search())}}}",
                    "-c", 'mcp_servers.moli.omit_tools_from=["deferred"]']
    else:
        env.update(CLAUDE_CODE_WEB_FETCH_AGENT="1", CLAUDE_CODE_DISABLE_BACKGROUND_TASKS="1",
                   ANTHROPIC_MODEL=MODEL, CLAUDE_CODE_SUBAGENT_MODEL=MODEL,
                   ANTHROPIC_DEFAULT_HAIKU_MODEL=MODEL, ANTHROPIC_DEFAULT_SONNET_MODEL=MODEL,
                   ANTHROPIC_DEFAULT_OPUS_MODEL=MODEL, CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY="0")
        cmd = ["claude", "--strict-mcp-config", "--model", MODEL, "--setting-sources", "",
               "--no-session-persistence", "--tools", "Agent,WebFetch", "--allowedTools",
               "Agent,WebFetch", "--output-format", "stream-json", "--verbose"]
        if moli:
            env.update(CLAUDE_CODE_WEBFETCH_MCP_TOOL='{"server":"moli","tool":"web_fetch"}',
                       MOLI_WEB_LOG=str(log))
            server = dict(command="node", args=[str(SERVER), "--tools", "fetch"],
                          env=dict(MOLI_BINARY=binary))
            cmd += ["--mcp-config=" + json.dumps(dict(mcpServers=dict(moli=server)))]
        cmd += ["--include-partial-messages", "--max-turns", "5", "--append-system-prompt", DISPATCH, "-p"]
    return cmd, env


def moli_action(item):
    if item["tool"] == "web":
        action = (item.get("arguments") or {}).get("action")
        return action if action in ("open", "find", "search") else "unknown"
    # Historical receipts used separate tools and a metered search worker.
    return {"web_fetch": "web_fetch", "web_search": "web_search"}.get(item["tool"], "unknown")


def measure(client, arm, events, calls):
    end = events[-1]
    result = dict(answer="", reads=0, searches=0, extra=0, dispatch=0)
    if client == "codex":
        threads = [e["thread_id"] for e in events if e["type"] == "thread.started"]
        if len(threads) != 1 or end["type"] != "turn.completed":
            raise ValueError("Missing completed Codex turn")
        session = threads[0]
        u = end["usage"]
        tokens = u["input_tokens"] + u["output_tokens"]
        for e in events:
            if e["type"] != "item.completed":
                continue
            item = e["item"]
            if item["type"] == "agent_message":
                result["answer"] = item["text"]
            if item["type"] == "web_search":
                if arm != "native":
                    raise ValueError("Built-in web tool used in Moli arm")
                action = item["action"]["type"]
                result["searches"] += action == "search"
                result["reads"] += action == "open_page"
            if item.get("server") == "moli":
                if arm != "moli":
                    raise ValueError("Unexpected Moli call")
                action = moli_action(item)
                result["reads"] += action in ("open", "find", "web_fetch")
                result["searches"] += action == "search"
                if item["tool"] == "web_search":
                    result["searches"] += 1
                    result["extra"] += item["result"]["_meta"]["tokens"]
    else:
        if end["type"] != "result" or end.get("api_error") or set(end["modelUsage"]) != {MODEL}:
            raise ValueError("Claude API failure or unexpected model")
        session = end["session_id"]
        children = [e["tool_use_result"] for e in events if isinstance(e.get("tool_use_result"), dict)
                    and "agentId" in e["tool_use_result"]]
        if len(children) != 1 or end["subagent_stats"]["spawned"] != 1:
            raise ValueError("Expected exactly one child")
        child = children[0]
        if (child["agentType"] != "web-fetch" or child["resolvedModel"] != MODEL
                or child["status"] != "completed" or "WebFetch" not in child["toolsUsed"]):
            raise ValueError("Missing built-in web-fetch child or WebFetch call")
        result["reads"] = sum(x.get("name") == "WebFetch" for e in events
                              if e["type"] == "assistant" and e.get("parent_tool_use_id")
                              for x in e["message"]["content"])
        if bool(calls) != (arm == "moli") or any(c["tool"] != "web_fetch" for c in calls):
            raise ValueError("MCP receipt does not match the arm")
        result.update(answer=end.get("result", "") if not end.get("is_error") else "",
                      child=digest(child["agentId"].encode()), child_ms=child["totalDurationMs"])
        result["dispatch"] = sum(end["usage"][k] for k in
                                 ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"))
        tokens = sum(end["modelUsage"][MODEL][k] for k in
                     ("inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"))
    if client == "claude" and not result["reads"]:
        raise ValueError("No page read recorded")
    return dict(result, tokens=tokens + result["extra"], session=digest(session.encode()))


def execute(out, client, arm, task, binary, timeout, control):
    key, (url, q) = task
    path = out / f"{client}-{arm}-{digest(json.dumps(key).encode())}.json"
    if path.exists():
        row = json.loads(path.read_bytes())
        if row["k"] != list(key):
            raise ValueError("Wrong cached question")
    else:
        with tempfile.TemporaryDirectory() as temp:
            cwd = Path(temp)/"work"
            cwd.mkdir()
            log = Path(temp)/"calls.jsonl"
            cmd, env = command(client, arm, binary, log, control)
            if client == "codex":
                home = Path(temp)/"codex"
                private_codex_home(home)
                env["CODEX_HOME"] = str(home)
            question = codex_task(url, q, control in ("prompt", "both"))
            if control == "page":
                from url_only import questions
                question = questions([task], True)["case_1"]
            start = time.monotonic()
            p = subprocess.run(cmd + [question], env=env, cwd=cwd, stdin=subprocess.DEVNULL,
                               capture_output=True, timeout=timeout)
            elapsed = round(time.monotonic() - start, 2)
            calls = [json.loads(line) for line in log.read_bytes().splitlines()] if log.exists() else []
            if not p.stdout:
                raise RuntimeError(f"{client} exited {p.returncode} without events. Check CLI login and model access.")
            row = dict(k=key, events=[json.loads(line) for line in p.stdout.splitlines()], s=elapsed, calls=calls)
    try:
        result = measure(client, arm, row["events"], row["calls"])
    except (KeyError, TypeError, ValueError) as err:
        path.with_suffix(".invalid").write_text(json.dumps(row))
        raise RuntimeError(f"Check {path.name} ({client} / {arm})") from err
    if not path.exists():
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(row))
        tmp.replace(path)
    return dict(result, seconds=row["s"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client", choices=(*CLIENTS, "both"), default="both")
    parser.add_argument("--limit", type=int, default=1)
    parser.add_argument("--jobs", type=int, default=1)
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("results"))
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--codex-control", choices=("closed", "prompt", "shell", "both", "page"),
                        help="Codex diagnostic arm. shell and both enable networked commands.")
    args = parser.parse_args()
    if args.codex_control and args.client != "codex":
        parser.error("--codex-control requires --client codex")
    if not 1 <= args.limit <= 811 or args.jobs < 1:
        parser.error("Choose 1–811 questions and at least one worker")
    os.umask(0o077)
    out = args.out.resolve()
    if args.codex_control:
        out = out / args.codex_control
    out.mkdir(parents=True, exist_ok=True)
    if args.offline and not all((out / f).is_file() for f in ("definition.json", "query_contract.py")):
        parser.error("Offline mode requires the pinned definition and scoring code")
    tasks = cases(pinned(out / "definition.json", DATA, DATA_HASH))[:args.limit]
    source = pinned(out / "query_contract.py", SCORER, SCORER_HASH)
    contract = {}
    exec(compile(source, SCORER, "exec"), contract)
    binary = shutil.which(os.getenv("MOLI_BINARY", "moli"))
    for client in CLIENTS if args.client == "both" else [args.client]:
        if not args.offline:
            if not binary:
                parser.error("Set MOLI_BINARY to a Moli executable")
            versions = {x: subprocess.check_output([x, "--version"], text=True).strip()
                        for x in [client, "node", binary]}
            config = dict(search=reader_search(), control=args.codex_control, versions=versions, model=MODEL, server=digest(SERVER.read_bytes()),
                          runner=digest(Path(__file__).read_bytes()), dataset=DATA_HASH, scorer=SCORER_HASH)
            manifest = out / (client + "-config.json")
            if manifest.exists() and json.loads(manifest.read_text()) != config:
                parser.error("Version changed. Use a fresh --out directory")
            manifest.write_text(json.dumps(config, indent=2))

        if args.codex_control == "page":
            from url_only import questions
            manifest = out / "prompts.sha256"
            fingerprint = digest(json.dumps(list(questions(tasks, True).values())).encode())
            if manifest.exists() and manifest.read_text() != fingerprint:
                parser.error("Different page prompts or question count. Use a fresh directory")
            if not manifest.exists():
                if args.offline or any(out.glob("codex-*-*.json")):
                    parser.error("Missing page prompt manifest")
                manifest.write_text(fingerprint)
        stopped = threading.Event()

        def pair(index):
            try:
                return run_pair(index)
            except Exception:
                stopped.set()
                raise

        def run_pair(index):
            task = tasks[index]
            row = {}
            for arm in (("native", "moli") if index % 2 else ("moli", "native")):
                if stopped.is_set():
                    return None
                if args.offline:
                    key = digest(json.dumps(task[0]).encode())
                    if not (out / f"{client}-{arm}-{key}.json").exists():
                        raise FileNotFoundError(f"Missing {client} {arm} question {index+1}")
                row[arm] = execute(out, client, arm, task, binary, args.timeout, args.codex_control)
            print(client, index + 1, "paired", flush=True)
            return row

        with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
            rows = list(pool.map(pair, range(len(tasks))))
        if client == "claude" and len({a["child"] for r in rows for a in r.values()}) != 2 * len(rows):
            raise ValueError("Repeated WebFetch agent")
        if len({a["session"] for r in rows for a in r.values()}) != 2 * len(rows):
            raise ValueError("Repeated session")
        truth = {str(i): {"task": dict(unit="query", page_id=k[0], queries=[q])}
                 for i, (k, (_, q)) in enumerate(tasks)}
        for arm in ("native", "moli"):
            predictions = {}
            for i, row in enumerate(rows):
                try:
                    predictions[str(i)] = contract["strict_json"](row[arm]["answer"])
                except (ValueError, TypeError):
                    predictions[str(i)] = None
            for v in contract["score"](truth, predictions)["queries"]:
                rows[int(v["case_id"])][arm]["ok"] = v["accepted"]
            print(client, arm, sum(r[arm]["ok"] for r in rows), "/", len(rows))
            for metric in ("seconds", "tokens"):
                values = sorted(r[arm][metric] for r in rows)
                print(metric, "mean", round(statistics.mean(values), 2), "P50",
                      statistics.median(values), "P95", values[(95 * len(values) - 1) // 100])
        for i, row in enumerate(rows):
            row.update(number=i+1, key=tasks[i][0], url=tasks[i][1][0])
        (out / (client + "-pairs.json")).write_text(json.dumps(rows, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
