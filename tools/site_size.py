#!/usr/bin/env python3
"""How big the published site is, what each trail adds, and how many trails fit.

Run from the repo root:  python3 tools/site_size.py

It counts what .github/workflows/pages.yml publishes (everything the page serves, without data/osm),
splits it into the shared part and the per-trail part, and projects against GitHub's limits:
a published Pages site of at most 1 GB, and a source repository of about 1 GB (recommended).
"""
import json
import os
import subprocess

PAGES_LIMIT = 1000e6      # published site, hard limit
REPO_LIMIT = 1000e6       # repository, recommended limit
PUBLISHED = ["index.html", "google98f4147d3093ec90.html", "favicon.svg", "robots.txt", "sitemap.xml",
             "css", "js", "data", "vendor", "treks", "assets"]
NOT_PUBLISHED = ["data/osm"]


def size(path):
    if os.path.isfile(path):
        return os.path.getsize(path)
    return sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(path) for f in fs)


def per_trail(i):
    files = {
        "terrain": f"data/terrain/{i}.bin",
        "colour texture": f"data/tex/{i}_color.jpg",
        "normal map": f"data/tex/{i}_normal.jpg",
        "route and map detail": f"data/trek/{i}.json",
        "preview card": f"assets/og/{i}.jpg",
        "trail page": f"treks/{i}",
    }
    return {k: size(p) if os.path.exists(p) else 0 for k, p in files.items()}


def mb(n):
    return f"{n / 1e6:,.1f} MB"


def main():
    ids = sorted(json.load(open("data/terrain/manifest.json")))
    n = len(ids)
    site = sum(size(p) for p in PUBLISHED if os.path.exists(p)) - sum(size(p) for p in NOT_PUBLISHED if os.path.exists(p))
    rows = [per_trail(i) for i in ids]
    trails_total = sum(sum(r.values()) for r in rows)
    each = trails_total / n
    # treks.json and the manifest grow by a few KB a trail too
    each += (size("data/treks.json") + size("data/terrain/manifest.json")) / n
    shared = site - trails_total - size("data/treks.json") - size("data/terrain/manifest.json")

    print(f"Trails: {n}")
    print(f"Published site: {mb(site)}  (shared {mb(shared)}, about {each / 1e6:.2f} MB per trail)")
    for k in rows[0]:
        print(f"  {k:<22} {sum(r[k] for r in rows) / n / 1e3:6.0f} KB per trail")
    big = sorted(zip(ids, (sum(r.values()) for r in rows)), key=lambda x: -x[1])[:3]
    print("  largest: " + ", ".join(f"{i} {mb(s)}" for i, s in big))
    fit = int((PAGES_LIMIT - shared) / each)
    print(f"Fits in the 1 GB Pages limit: about {fit} trails ({fit - n} more)")

    try:
        out = subprocess.run(["git", "count-objects", "-v"], capture_output=True, text=True, check=True).stdout
        kv = dict(line.split(": ") for line in out.strip().splitlines())
        repo = (int(kv["size-pack"]) + int(kv["size"])) * 1024
        repo_each = repo / n
        print(f"Repository history: {mb(repo)}  (about {repo_each / 1e6:.2f} MB per trail so far)")
        print(f"Reaches the 1 GB recommended repo size at about {int(REPO_LIMIT / repo_each)} trails,"
              " sooner if trails are re-baked (every re-bake keeps the old textures in history)")
    except (subprocess.CalledProcessError, FileNotFoundError, KeyError, ValueError):
        pass


if __name__ == "__main__":
    main()
