"""Check a real host after installation, without editing its profile."""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("host", choices=("workbuddy", "antigravity"))
parser.add_argument("--agy", default="agy")
parser.add_argument("--natural", action="store_true", help="Do not name Moli in the prompt")
args = parser.parse_args()
manager = Path.home() / ".moli-web/setup.mjs"
if not manager.is_file():
    raise SystemExit("Install for the current user first. See the example README.")
with tempfile.TemporaryDirectory() as work:
    if args.host == "antigravity":
        cli = shutil.which(args.agy)
        if not cli:
            raise SystemExit("Install agy or specify --agy PATH.")
        cli = str(Path(cli).resolve())
        subprocess.run([cli, "login", "--status"], cwd=work, check=True, timeout=30)
    cmd = ["node", manager]
    url = subprocess.check_output([*cmd, "probe"], text=True).strip()
    reader = "your usual web reader" if args.natural else "only the moli MCP web tool (action=open)"
    prompt = f"Use {reader} to read {url} exactly, including the query. Return the first sentence. No search or shell."
    if args.host == "workbuddy":
        print("In a new WorkBuddy task, send this prompt and wait for the result.\n", prompt)
        input("Press Enter after the task finishes. ")
    else:
        subprocess.run([cli, "--no-server", "--print-timeout", "90s", "-p", prompt],
                       cwd=work, timeout=120, check=True)
    subprocess.run([*cmd, "proof", url.split("=")[-1]], check=True, timeout=15)
