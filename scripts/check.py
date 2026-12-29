"""Validate local documentation links, release metadata and paired metrics offline."""
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

version = Path("VERSION").read_text().strip()
if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", version):
    raise SystemExit("Expected major.minor.patch in VERSION")
if not any(line.split()[:2] == ["##", version] for line in Path("CHANGELOG.md").read_text().splitlines()):
    raise SystemExit(f"Missing changelog entry for {version}")

reader = Path("products/moli/web-fetch")
products = sorted(p for p in Path("products").iterdir() if p.is_dir())
cases = [p for product in products for p in product.iterdir() if p.is_dir() and not p.name.startswith(".")]
for base in [Path("."), *products, *cases, reader / "benchmark"]:
    for name in ("README.md", "README.zh-CN.md"):
        if not (base / name).is_file():
            raise SystemExit(f"Missing {base / name}")
        if base in products or base in cases:
            for index in ([Path(name), base.parent / name] if base in cases else [Path(name)]):
                rel = base.relative_to(index.parent)
                target = str(rel) + ("/" if name == "README.md" else "/" + name)
                if f"]({target})" not in index.read_text():
                    raise SystemExit(f"{index}: missing case or product link {target}")
    for doc in base.glob("*.md"):
        for link in re.findall(r"\]\(([^)]+)\)", doc.read_text()):
            url = urlsplit(link)
            if not url.scheme and not (doc.parent / unquote(url.path)).exists():
                raise SystemExit(f"{doc}: missing {link}")


def metrics(name):
    lines = (reader / name).read_text().splitlines()
    return [line.split("|")[3:] for line in lines if re.match(r"^\| (Codex |Claude Code \|).* / 811 ", line)]


# Both prompts must work when copied without the surrounding guide.
for name in ("README.md", "README.zh-CN.md"):
    guide = (reader / name).read_text()
    intro = guide.split("\n## ", 1)[0]
    prompts = re.findall(r"^```text\n(.*?)\n```$", intro, re.MULTILINE | re.DOTALL)
    if len(prompts) != 2:
        raise SystemExit(f"{name}: provide separate copyable install and restore prompts")
    install, restore = prompts
    for prompt in prompts:
        if "Moli Web Fetch" not in prompt or re.search(r"--client|Codex|Claude Code|WorkBuddy|Antigravity", prompt, re.I):
            raise SystemExit(f"{name}: keep both prompts self-contained and client-neutral")
    url = "https://github.com/lexmount/lexmount-examples/releases/latest/download/moli-web-fetch.sh"
    if url not in install or "sh moli-web-fetch.sh" not in install or "node ~/.moli-web/setup.mjs uninstall" not in restore:
        raise SystemExit(f"{name}: check the download, install and uninstall instructions")
    for client in ("codex", "claude"):
        diagram = f"moli-web-fetch-{client}.webp"
        if not re.search(r"!\[[^\]]+\]\(" + re.escape(diagram) + r"\)", guide):
            raise SystemExit(f"{name}: missing inline {client} diagram")


english = metrics("README.md")
if len(english) != 6 or english != metrics("README.zh-CN.md"):
    raise SystemExit("Expected the same six Web Extract results in both languages")
print(f"Checked documentation and release metadata for {version}")
