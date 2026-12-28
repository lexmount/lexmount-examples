# /// script
# requires-python = ">=3.11"
# dependencies = ["jsonschema==4.26.0", "simplejson==3.20.2"]
# ///
"""One private App Server dispatcher per web configuration, fresh native children."""

import json
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path

from run import MODEL, SERVER, digest, moli_action, private_codex_home, reader_search
from url_only import bundle, questions, trace

PARENT = "gpt-6.3-astra"


class Dispatcher:
    def __init__(self, work, home, moli, url_only=False):
        self.inbox = queue.Queue()
        self.work = work
        self.events = []
        self.seq = 0
        cmd = ["codex", "app-server"]
        config = {
            "model": PARENT,
            "agents.enabled": True,
            "features.multi_agent_v2": True,
            "agents.default_subagent_model": MODEL,
            "agents.default_subagent_reasoning_effort": "low",
            "agents.max_concurrent_threads_per_session": 16,
            "features.apps": False,
            "features.plugins": False,
            "features.memories": False,
            "skills.include_instructions": False,
            "sandbox_workspace_write.network_access": True,
            "web_search": "disabled" if moli else "live",
        }
        if url_only:
            config["features.shell_tool"] = False
            config["sandbox_workspace_write.network_access"] = False
        if moli:
            config.update(
                {
                    "mcp_servers.moli.env_vars": ["MOLI_OPENAI_API_KEY"] if reader_search() == "openai" else [],
                    "mcp_servers.moli.env.MOLI_SEARCH_PROVIDER": reader_search(),
                    "mcp_servers.moli.command": "node",
                    "mcp_servers.moli.omit_tools_from": ["deferred"],
                    "mcp_servers.moli.args": [str(SERVER), "--tools", "web"],
                    "mcp_servers.moli.env.MOLI_BINARY": moli,
                }
            )
        for key, value in config.items():
            cmd.extend(["-c", key + "=" + json.dumps(value)])
        env = dict(os.environ, CODEX_HOME=str(home))
        for key in ("MOLI_WEB_LOG", "MOLI_WEB_STATUS", "MOLI_ALLOW_PRIVATE"):
            env.pop(key, None)
        self.proc = subprocess.Popen(cmd, cwd=work, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        try:
            for line in self.proc.stdout:
                self.inbox.put((time.monotonic(), json.loads(line)))
        finally:
            self.inbox.put((0, None))

    def send(self, method, params, request=True):
        message = dict(method=method, params=params)
        if request:
            self.seq += 1
            message["id"] = self.seq
        self.proc.stdin.write(json.dumps(message).encode() + b"\n")
        self.proc.stdin.flush()

    def next(self):
        at, msg = self.inbox.get(timeout=max(0, self.deadline - time.monotonic()))
        if not msg:
            raise RuntimeError("App Server closed")
        if "method" in msg and "id" in msg:
            raise RuntimeError("Unexpected approval request: " + msg["method"])
        self.events.append((at, msg))
        return msg

    def rpc(self, method, params):
        self.send(method, params)
        while True:
            msg = self.next()
            if msg.get("id") == self.seq:
                if "error" in msg:
                    raise RuntimeError(msg["error"])
                return msg["result"]

    def start(self):
        self.deadline = time.monotonic() + 90
        self.rpc(
            "initialize",
            dict(clientInfo=dict(name="extract", version="1"), capabilities=dict(experimentalApi=True)),
        )
        self.send("initialized", {}, False)
        info = self.rpc(
            "thread/start",
            dict(
                cwd=str(self.work),
                model=PARENT,
                approvalPolicy="never",
                sandbox="workspace-write",
                allowProviderModelFallback=False,
            ),
        )
        if info["model"] != PARENT:
            raise ValueError("Unexpected dispatcher model")
        self.parent = info["thread"]["id"]
        self.path = Path(info["thread"]["path"])

    def batch(self, questions, timeout):
        self.events.clear()
        self.deadline = time.monotonic() + timeout
        self.offset = self.path.stat().st_size if self.path.exists() else 0
        instruction = (
            f"Spawn exactly {len(questions)} independent subagents in parallel. For EACH task use spawn_agent "
            f'with task_name exactly as listed, fork_turns="none", model="{MODEL}", reasoning_effort="low". '
            "Use only the text of that task as its message verbatim, excluding the task name. "
            "No other tools except wait_agent. Do not solve, change, or forward answers. Wait until all finish. "
            "Reply only DONE.\n\n" + "\n\n".join(f"task_name={k}\n{v}" for k, v in questions.items())
        )
        turn = self.rpc(
            "turn/start",
            dict(threadId=self.parent, effort="low", input=[dict(type="text", text=instruction)]),
        )["turn"]["id"]
        while True:
            m = self.next()
            p = m.get("params", {})
            if (
                m.get("method") == "turn/completed"
                and p["threadId"] == self.parent
                and p["turn"]["id"] == turn
            ):
                break
        with self.path.open("rb") as f:
            f.seek(self.offset)
            return [
                r["payload"]
                for r in map(json.loads, f)
                if r["type"] == "response_item" and r["payload"].get("type") == "function_call"
            ]


@contextmanager
def dispatcher(moli, url_only=False):
    with tempfile.TemporaryDirectory(prefix="web-extract-") as root:
        home, work = Path(root) / "codex", Path(root) / "work"
        private_codex_home(home)
        work.mkdir()
        session = Dispatcher(work, home, moli, url_only)
        try:
            session.start()
            yield session
        finally:
            session.proc.stdin.close()
            try:
                session.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                session.proc.kill()
                session.proc.wait()
            session.proc.stdout.close()


def collect(parent, events, calls, questions, arm, *, actions=None):
    """Match each dispatch by call ID, then measure only that child's turn."""
    starts, usage, ends, items, agents = {}, {}, {}, {}, {}
    if any(c["name"] not in ("spawn_agent", "wait_agent") for c in calls):
        raise ValueError("Unexpected dispatcher tool")
    spawns = {c["call_id"]: json.loads(c["arguments"]) for c in calls if c["name"] == "spawn_agent"}
    for at, msg in events:
        p = msg.get("params", {})
        tid = p.get("threadId")
        method = msg.get("method")
        if method == "turn/started":
            if tid in starts:
                raise ValueError("Repeated turn")
            starts[tid] = (at, p["turn"]["id"])
        if method == "thread/tokenUsage/updated":
            usage[tid] = p["tokenUsage"]["total"]
        if method == "turn/completed":
            ends[tid] = (at, p["turn"])
        if method != "item/completed":
            continue
        item = p["item"]
        if tid != parent:
            items.setdefault(tid, []).append(item)
        elif item["type"] == "subAgentActivity" and item["kind"] == "started":
            args = spawns.pop(item["id"])
            key = args["task_name"]
            if (
                key in agents
                or key not in questions
                or args.get("fork_turns") != "none"
                or args.get("model") != MODEL
                or args.get("reasoning_effort") != "low"
                or item["model"] != MODEL
                or item["reasoningEffort"] != "low"
            ):
                raise ValueError("Incorrect child identity")
            message = args["message"]
            if message != questions[key] and not message.startswith("gAAAA"):
                raise ValueError("Changed dispatch text")
            agents[key] = item["agentThreadId"]
        elif item["type"] in ("commandExecution", "webSearch", "mcpToolCall"):
            raise ValueError("Parent attempted extraction")
    if (
        len(set(agents.values())) != len(agents)
        or spawns
        or agents.keys() != questions.keys()
        or set(agents.values()) != starts.keys() - {parent}
    ):
        raise ValueError("Expected one fresh child per question")
    rows = {}
    for key, tid in agents.items():
        start, turn = starts[tid]
        end, final = ends[tid]
        if final["status"] != "completed" or final["id"] != turn or end <= start:
            raise ValueError("Incomplete child turn")
        answers = [
            i["text"] for i in items[tid] if i["type"] == "agentMessage" and i["phase"] == "final_answer"
        ]
        if len(answers) != 1 or not usage[tid]["totalTokens"]:
            raise ValueError("Missing child answer or usage")
        reads, searches, extra, commands = 0, 0, 0, 0
        for i in items[tid]:
            if i["type"] == "webSearch":
                if arm != "native":
                    raise ValueError("Built-in web used instead of Moli")
                action = (i.get("action") or {}).get("type")
                reads += action == "openPage"
                searches += action == "search"
            if i["type"] == "mcpToolCall":
                if arm != "moli" or i["server"] != "moli":
                    raise ValueError("Wrong MCP server")
                action = moli_action(i)
                reads += action in ("open", "find", "web_fetch")
                searches += action == "search"
                if i["tool"] == "web_search":
                    searches += 1
                    extra += i["result"]["_meta"]["tokens"]
            commands += i["type"] == "commandExecution"
        rows[key] = dict(
            session=digest(tid.encode()),
            parent=digest(parent.encode()),
            seconds=round(end - start, 3),
            answer=answers[0],
            tokens=usage[tid]["totalTokens"] + extra,
            usage=usage[tid],
            extra=extra,
            reads=reads,
            searches=searches,
            commands=commands,
        )
        if actions is not None:
            actions[key] = trace(items[tid])
    return rows, usage[parent]["totalTokens"]


def run_batches(out, arm, tasks, binary, jobs, batch_size, timeout, url_only=False):
    import uuid
    from concurrent.futures import ThreadPoolExecutor

    folder = out / arm
    folder.mkdir(exist_ok=True)
    done = {key for path in folder.glob("*.json") for key in json.loads(path.read_bytes())["rows"]}
    pending = [k for k in tasks if k not in done]
    batches = [pending[i : i + batch_size] for i in range(0, len(pending), batch_size)]
    stop = threading.Event()

    def worker(group):
        for attempt in range(3):
            if not group or stop.is_set():
                return
            with dispatcher(binary if arm == "moli" else None, url_only) as session:
                previous = 0
                while group and not stop.is_set():
                    keys = group[0]
                    qs = {k: tasks[k] for k in keys}
                    try:
                        calls = session.batch(qs, timeout)
                        rows, total = collect(session.parent, session.events, calls, qs, arm)
                        if total < previous:
                            raise ValueError("Dispatcher usage reset")
                    except (queue.Empty, KeyError, TypeError, ValueError, RuntimeError) as exc:
                        print(arm, keys, "dispatch rejected", type(exc).__name__, str(exc)[:90], flush=True)
                        if attempt == 2:
                            stop.set()
                            raise
                        break
                    dest = folder / (uuid.uuid4().hex + ".json")
                    result = dict(
                        parent=session.parent,
                        rows=rows,
                        events=session.events,
                        calls=calls,
                        overhead=total - previous,
                        prior=previous,
                    )
                    previous = total
                    temp = dest.with_suffix(".tmp")
                    temp.write_text(json.dumps(result))
                    temp.replace(dest)
                    group.pop(0)
                    print(
                        arm,
                        keys,
                        "complete",
                        sum(r["tokens"] for r in rows.values()),
                        result["overhead"],
                        flush=True,
                    )

    # Bound the dispatcher's history and local resource use across the full set.
    with ThreadPoolExecutor(jobs) as pool:
        list(pool.map(worker, [batches[i : i + 3] for i in range(0, len(batches), 3)]))


def main():
    import argparse
    from concurrent.futures import ThreadPoolExecutor

    from run import DATA, DATA_HASH, SCORER, SCORER_HASH, cases, pinned

    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("results") / "children")
    parser.add_argument("--limit", type=int, default=1)
    parser.add_argument("--jobs", type=int, default=1, help="Parallel dispatchers per reader")
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--timeout", type=int, default=300)
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--url-only", action="store_true", help="Require same-page extraction with no searches or commands")
    args = parser.parse_args()
    if not 1 <= args.limit <= 811 or not 1 <= args.batch <= 12 or args.jobs < 1:
        parser.error("Check limit, batch and jobs")
    os.umask(0o077)
    out = args.out.resolve()
    out.mkdir(exist_ok=True, parents=True)
    if args.offline and not all((out / f).is_file() for f in ("definition.json", "query_contract.py")):
        parser.error("Missing offline inputs")
    caseset = cases(pinned(out / "definition.json", DATA, DATA_HASH))[: args.limit]
    source = pinned(out / "query_contract.py", SCORER, SCORER_HASH)
    qs = questions(caseset, args.url_only)
    manifest = out / "config.json"
    prompt_hash = digest(json.dumps(list(qs.values())).encode())
    if manifest.exists():
        if json.loads(manifest.read_bytes())["prompts"] != prompt_hash:
            parser.error("Different prompt, mode or limit. Use a fresh output directory")
    elif args.url_only and (args.offline or any(out.glob("*/*.json"))):
        parser.error("Cannot verify the URL-only prompt without the run manifest")
    arms = ("native", "moli")
    if not args.offline:
        binary = shutil.which(os.getenv("MOLI_BINARY", "moli"))
        if not binary:
            parser.error("Set MOLI_BINARY")
        config = dict(
            parent=PARENT,
            child=MODEL,
            batch=args.batch,
            search=reader_search(),
            server=digest(SERVER.read_bytes()),
            versions=[
                subprocess.check_output([x, "--version"], text=True).strip()
                for x in ("codex", binary, "node")
            ],
            prompts=prompt_hash,
        )
        if manifest.exists() and json.loads(manifest.read_bytes()) != config:
            parser.error("Changed input, use a new directory")
        manifest.write_text(json.dumps(config))
        with ThreadPoolExecutor(2) as pool:
            list(
                pool.map(
                    lambda arm: run_batches(out, arm, qs, binary, args.jobs, args.batch, args.timeout, args.url_only), arms
                )
            )
    contract = {}
    exec(compile(source, SCORER, "exec"), contract)
    pairs = [dict(number=i, key=k, url=url) for i, (k, (url, q)) in enumerate(caseset, 1)]
    truth = {
        key: dict(task=dict(unit="query", page_id=k[0], queries=[q]))
        for key, (k, (_, q)) in zip(qs, caseset)
    }
    seen = set()
    dispatch = {}
    for arm in arms:
        answers = {}
        overhead = 0
        for path in (out / arm).glob("*.json"):
            batch = json.loads(path.read_bytes())
            keys = {k: qs[k] for k in batch["rows"]}
            actions = {} if args.url_only else None
            rows, total = collect(batch["parent"], batch["events"], batch["calls"], keys, arm, actions=actions)
            if rows != batch["rows"] or total != batch["overhead"] + batch["prior"]:
                raise ValueError("Changed batch receipt")
            overhead += batch["overhead"]
            for key, row in rows.items():
                if row["session"] in seen or key in answers:
                    raise ValueError("Repeated session or case")
                seen.add(row["session"])
                if args.url_only:
                    row["actions"] = actions[key]
                pairs[int(key[5:]) - 1][arm] = row
                try:
                    answers[key] = contract["strict_json"](row["answer"])
                except (ValueError, TypeError):
                    answers[key] = None
        if answers.keys() != qs.keys():
            raise ValueError("Incomplete run")
        dispatch[arm] = overhead
        if args.url_only:
            continue
        for v in contract["score"](truth, answers)["queries"]:
            pairs[int(v["case_id"][5:]) - 1][arm].update(ok=v["accepted"])
        print(arm, sum(r[arm]["ok"] for r in pairs), len(pairs), "dispatcher tokens", overhead)
    if args.url_only:
        bundle(out, pairs, dispatch, args.limit)
        return
    (out / "dispatch.json").write_text(json.dumps(dispatch))
    (out / "child-pairs.json").write_text(json.dumps(pairs, indent=2))


if __name__ == "__main__":
    main()
