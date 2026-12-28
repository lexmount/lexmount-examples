# /// script
# requires-python = ">=3.11"
# dependencies = ["jsonschema==4.26.0", "simplejson==3.20.2"]
# ///
"""Build or replay the six-method assigned-page comparison."""

import argparse
import json
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from report import CLIENTS, READERS, families, render
from url_only import export


def combine(out, bundles):
    records, sessions = {}, set()
    for client in CLIENTS:
        with ZipFile(BytesIO(bundles[client])) as z:
            inputs = {
                name: z.read(name)
                for name in (
                    "config.json",
                    "definition.json",
                    "query_contract.py",
                    "fetch530.json",
                )
            }
            config = json.loads(inputs["config.json"])
            if config.get("client", "child") != client:
                raise ValueError("Wrong client archive")
            pairs = json.loads(z.read("url-pairs.json"))
            dispatch = json.loads(z.read("url-dispatch.json"))
        if client == "child":
            overhead = dispatch
        if records and len(pairs) != len(records["codex"]):
            raise ValueError("Different question counts")
        for pair in pairs:
            for arm in READERS:
                session = pair[arm]["session"]
                if session in sessions:
                    raise ValueError("Repeated session across methods")
                sessions.add(session)
        export(out / client, pairs, dispatch, inputs)
        records[client] = pairs
    render(out, records, families(inputs["fetch530.json"]), overhead, assigned=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--bundle", type=Path, help="Replay a saved pages.zip")
    args = parser.parse_args()
    if args.bundle:
        with ZipFile(args.bundle) as z:
            bundles = {c: z.read(c + ".zip") for c in CLIENTS}
    else:
        bundles = {c: (args.out / c / "url-only.zip").read_bytes() for c in CLIENTS}
    combine(args.out, bundles)
    if not args.bundle:
        with ZipFile(args.out / "pages.zip", "w", compression=ZIP_DEFLATED) as z:
            for client, data in bundles.items():
                z.writestr(client + ".zip", data)
            for name in ("summary.csv", "cases.csv", "report.html"):
                z.write(args.out / name, name)
    print(args.out / "report.html")
