"""Build the public website into site/ — only the parts of web/ that friends should get.

Run from the project folder:   python3 publish.py
GitHub Actions runs the same script on every push (.github/workflows/pages.yml) and publishes site/.

Not published: the Matching Tuner, the icon page, web/README.md, and everything outside web/
(pilot data, planning documents, scripts).
"""
import hashlib
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
SITE = ROOT / "site"

# files and folders copied from web/ (folders are copied whole)
PUBLIC = [
    "index.html",
    "app.js",
    "app.css",
    "lib",
    "config",
    "data/index.json",
    "fonts",
    "fallback",
    "icons",
    "manifest.webmanifest",
    "favicon.ico",  # copy of icons/favicon.ico for browsers that ask for /favicon.ico directly
]


# fields of web/data/index.json the published app doesn't need (developer-only texts and analysis leftovers);
# the full index stays in web/ for the tuner and "Why this print"
DROP_PRINT = ("palette", "group", "era")
DROP_TAGS = ("evidence", "genre", "fuji")
DROP_COLORS = ("palette",)


def slim_index(path):
    import json
    before = path.stat().st_size
    index = json.loads(path.read_text())
    for p in index:
        for k in DROP_PRINT:
            p.pop(k, None)
        for k in DROP_TAGS:
            p.get("tags", {}).pop(k, None)
        for k in DROP_COLORS:
            p.get("colors", {}).pop(k, None)
    path.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    print(f"index.json: {before / 1000:.0f} KB -> {path.stat().st_size / 1000:.0f} KB")


def stamp_version():
    """Give every reference between the app's own files a version from their contents (app.css?v=…, lib/x.js?v=…,
    config and index fetches), so a browser always loads one matching set. GitHub Pages lets browsers keep each file
    for 10 minutes; without this, a visitor right after an update can get the new page with an old stylesheet or
    script and see a broken layout."""
    texts = sorted(p for p in SITE.rglob("*") if p.suffix in (".html", ".js", ".css", ".json") and p.is_file())
    h = hashlib.sha256()
    for f in texts:
        h.update(f.relative_to(SITE).as_posix().encode())
        h.update(f.read_bytes())
    v = h.hexdigest()[:10]

    def rewrite(path, pairs):
        s = path.read_text()
        for pattern, repl, expect in pairs:
            s, n = re.subn(pattern, repl, s)
            assert n == expect, f"publish: {path.name}: {pattern!r} matched {n} times, expected {expect}"
        path.write_text(s)

    rewrite(SITE / "index.html", [(r'href="app\.css"', f'href="app.css?v={v}"', 1),
                                  (r'src="app\.js"', f'src="app.js?v={v}"', 1)])
    js_import = (r'(from\s+"\.{1,2}/[^"?]+\.js)"', rf'\1?v={v}"')
    for f in [SITE / "app.js", *sorted((SITE / "lib").glob("*.js"))]:
        n = len(re.findall(js_import[0], f.read_text()))
        pairs = [(*js_import, n)]
        if f.name == "app.js":
            pairs.append((r'fetch\("data/index\.json"\)', f'fetch("data/index.json?v={v}")', 1))
        if f.name == "scoring.js":
            pairs.append((r'\$\{base\}\$\{n\}\.json`', f'${{base}}${{n}}.json?v={v}`', 1))
        rewrite(f, pairs)
    print(f"version: {v}")


def main():
    if SITE.exists():
        shutil.rmtree(SITE)
    SITE.mkdir()
    for item in PUBLIC:
        src, dst = WEB / item, SITE / item
        if not src.exists():
            sys.exit(f"publish: missing {src}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dst, ignore=shutil.ignore_patterns(".DS_Store", "*conflicted copy*"))
        else:
            shutil.copy2(src, dst)
    (SITE / ".nojekyll").write_text("")  # serve files as they are, no Jekyll processing
    slim_index(SITE / "data" / "index.json")
    stamp_version()

    # sanity check: nothing developer-only slipped in
    for name in ("tuning.html", "tuning.js", "icons.html"):
        assert not (SITE / name).exists(), name
    files = [p for p in SITE.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files) / 1e6
    print(f"site/: {len(files)} files, {size:.1f} MB")


if __name__ == "__main__":
    main()
