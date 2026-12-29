#!/usr/bin/env python3
"""Build the pages that forward the site's old address to its new one.

  python3 tools/build_forwarding.py https://himalayanstoics.github.io/ _site

Writes a small page at every address in the site (the home page and everything under treks/) that sends
visitors to the same page at the new address, keeping ?trek=... and #... . Each also names the new page as
canonical, so search engines move over. 404.html catches any other old address.
"""
import html
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OLD_BASE = "/himalayan-treks-3d/"


def page(new, target, script):
    t = html.escape(target, quote=True)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>This page has moved · Social Himalayan Stoics</title>
  <link rel="canonical" href="{t}">
  <script>{script}</script>
  <noscript><meta http-equiv="refresh" content="0; url={t}"></noscript>
</head>
<body>
  <p>This page has moved to <a href="{t}">{t}</a>.</p>
</body>
</html>
"""


def main():
    new, out = sys.argv[1].rstrip("/") + "/", Path(sys.argv[2])
    pages = [ROOT / "index.html", *sorted((ROOT / "treks").rglob("index.html"))]
    for p in pages:
        rel = p.relative_to(ROOT)
        target = new + "".join(f"{d}/" for d in rel.parent.parts)
        dest = out / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(page(new, target, f"location.replace({json.dumps(target)} + location.search + location.hash)"))
    rest = (f"var p = location.pathname, b = {json.dumps(OLD_BASE)};"
            f"location.replace({json.dumps(new)} + (p.indexOf(b) === 0 ? p.slice(b.length) : '') + location.search + location.hash)")
    (out / "404.html").write_text(page(new, new, rest))
    print(f"{len(pages)} forwarding pages and 404.html")


if __name__ == "__main__":
    main()
