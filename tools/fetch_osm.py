#!/usr/bin/env python3
"""Fetch real map detail around each trek from OpenStreetMap and write data/osm/<id>.json.

The data comes from OpenStreetMap (© OpenStreetMap contributors, ODbL). It is read
from the Overture Maps open release on AWS, which republishes OSM features as
GeoParquet that can be queried by bounding box; only features whose source is
OpenStreetMap are kept. For each trek's bbox in data/terrain/manifest.json:

  villages  place=town/village/hamlet
  sights    named mountain passes (natural=saddle), viewpoints, camp sites, peaks
  lakes     natural=water polygons (lakes, ponds)
  glaciers  natural=glacier polygons
  farmland  landuse=farmland/meadow polygons (terraced fields near villages)
  paths     highway=path/footway/track/steps, merged into continuous lines

OSM has few places of worship tagged in this region's Overture copy, so gompas,
temples and a handful of hand-placed landmarks are kept from the "curated" list
already in data/osm/<id>.json.

Needs: pip install duckdb==2.0.0 duckdb-extension-httpfs shapely
Raw query results are cached in .tilecache/osm/ (pass --refresh to re-download).

Usage: python3 tools/fetch_osm.py [trek ids...] [--refresh]
"""
import json, math, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RELEASE = "2026-11-18.0"
S3 = f"s3://overturemaps-us-west-2/release/{RELEASE}/"
CACHE = os.path.join(ROOT, ".tilecache", "osm")


def connect():
    import duckdb
    ext = os.path.expanduser(f"~/.duckdb/extensions/v{duckdb.__version__}/linux_amd64")
    try:  # the pip package ships the extension; put it where duckdb looks
        import duckdb_extension_httpfs as pkg, shutil
        src = os.path.join(os.path.dirname(pkg.__file__), "extensions", f"v{duckdb.__version__}", "httpfs.duckdb_extension")
        if os.path.exists(src) and not os.path.exists(os.path.join(ext, "httpfs.duckdb_extension")):
            os.makedirs(ext, exist_ok=True); shutil.copy(src, ext)
    except ImportError:
        pass
    # the bucket is public: make sure no ambient AWS keys get signed into the requests
    for k in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        os.environ.pop(k, None)
    c = duckdb.connect()
    c.sql("LOAD httpfs"); c.sql("SET s3_region='us-west-2'")
    return c


def query(c, m):
    """Raw OSM features in the bbox, as plain python (geometry as WKB hex)."""
    b = (f"bbox.xmax >= {m['west']} and bbox.xmin <= {m['east']} and bbox.ymax >= {m['south']} and bbox.ymin <= {m['north']}"
         " and sources[1].dataset = 'OpenStreetMap'")
    sel = "names.primary, names.common['en'], subtype, class, hex(geometry::BLOB)"
    out = {}
    jobs = {
        "divisions": f"select {sel}, null from read_parquet('{S3}theme=divisions/type=division/*') where {b} and subtype='locality'",
        "land": f"select {sel}, elevation from read_parquet('{S3}theme=base/type=land/*') where {b} and class in ('peak','saddle','glacier')",
        "water": f"select {sel}, null from read_parquet('{S3}theme=base/type=water/*') where {b} and subtype in ('lake','pond','reservoir','water')",
        "infra": f"select {sel}, null from read_parquet('{S3}theme=base/type=infrastructure/*') where {b} and class in ('viewpoint','camp_site')",
        "land_use": f"select {sel}, null from read_parquet('{S3}theme=base/type=land_use/*') where {b} and class in ('farmland','meadow','camp_site')",
        "segments": f"select {sel}, [r.name for r in routes] from read_parquet('{S3}theme=transportation/type=segment/*') where {b} and class in ('path','footway','track','steps','bridleway')",
    }
    for k, q in jobs.items():
        out[k] = [list(r) for r in c.sql(q).fetchall()]
        print(f"   {k:10s} {len(out[k])}")
    return out


PASS = re.compile(r"\b(la|pass|col|laptsa|gali|jot|bhanjyang|bhanjyan|ghati|dhar)\b|lha$", re.I)
VIEW = re.compile(r"^(?!the\b).*(view|hill|point|top|danda|\bri\b|tower|deurali|lookout)", re.I)
CAMP = re.compile(r"camp(?!\s*\d+\.\d)", re.I)
LATIN = re.compile(r"^[\x20-\x7eÀ-ɏḀ-ỿ'’ʼ\-]+$")


GENERIC = {"pass", "viewpoint", "view point", "camp", "campsite", "camp site", "peak", "lake", "glacier"}


def name_of(primary, en):
    for n in (en, primary):
        n = (n or "").strip()
        if n and LATIN.match(n) and n.lower() not in GENERIC and not n.islower():
            return n.title() if n.isupper() and len(n) > 4 else n
    return ""


def build(m, raw, curated):
    from shapely import from_wkb, ops
    from shapely.geometry import box, LineString, MultiLineString, Polygon
    B = box(m["west"], m["south"], m["east"], m["north"])
    geom = lambda h: from_wkb(bytes.fromhex(h))
    r5 = lambda v: round(v, 5)
    km_x = 111.32 * math.cos(math.radians((m["north"] + m["south"]) / 2))

    def polys(g, tol):
        g = g.intersection(B).simplify(tol)
        parts = getattr(g, "geoms", [g])
        res = []
        for p in parts:
            if isinstance(p, Polygon) and not p.is_empty and p.area > 0:
                res.append([[[r5(y), r5(x)] for x, y in ring.coords] for ring in [p.exterior, *p.interiors]])
        return res

    # villages
    rank = {"town": 0, "city": 0, "village": 1, "hamlet": 2, "isolated_dwelling": 3}
    vil = []
    for pr, en, sub, cls, wkb, _ in raw["divisions"]:
        if cls not in rank:
            continue
        p = geom(wkb)
        if not B.contains(p):
            continue
        vil.append([name_of(pr, en), r5(p.y), r5(p.x), cls])
    vil.sort(key=lambda v: (rank[v[3]], v[0] == ""))
    # drop near-duplicates (the same place tagged twice, often in two scripts)
    kept = []
    for v in vil:
        if all(math.hypot((v[1] - k[1]) * 110.6, (v[2] - k[2]) * km_x) > 0.25 for k in kept):
            kept.append(v)
    kept2 = []
    for v in kept:  # same name twice within 3 km: keep the first (higher-ranked) one
        if not v[0] or all(v[0].lower() != k[0].lower() or math.hypot((v[1] - k[1]) * 110.6, (v[2] - k[2]) * km_x) > 3 for k in kept2):
            kept2.append(v)
    vil = kept2[:160]

    # sights
    sig = []
    peaks = []
    for pr, en, sub, cls, wkb, ele in raw["land"]:
        n = name_of(pr, en)
        if cls == "glacier" or not n:
            continue
        p = geom(wkb)
        if not B.contains(p):
            continue
        if cls == "saddle":
            if PASS.search(n):
                sig.append([n, "pass", r5(p.y), r5(p.x)])
        elif cls == "peak" and ele:
            peaks.append([n, "peak", r5(p.y), r5(p.x), int(ele)])
    peaks.sort(key=lambda s: -s[4])
    top = []  # one per massif: skip sub-summits within 2.5 km of a higher peak
    for pk in peaks:
        if all(math.hypot((pk[2] - t[2]) * 110.6, (pk[3] - t[3]) * km_x) > 2.5 for t in top):
            top.append(pk)
    sig += top[:12]
    for pr, en, sub, cls, wkb, _ in raw["infra"] + [r for r in raw["land_use"] if r[3] == "camp_site"]:
        n = name_of(pr, en)
        if not n or (cls != "viewpoint" and not CAMP.search(n)) or (cls == "viewpoint" and not VIEW.search(n)):
            continue
        p = geom(wkb).representative_point()
        if B.contains(p):
            sig.append([n, "viewpoint" if cls == "viewpoint" else "camp", r5(p.y), r5(p.x)])
    for s in curated:
        if all(s[0].lower() != t[0].lower() for t in sig):
            sig.append(list(s))
    seen = set(); sig2 = []
    for s in sig:
        if s[0].lower() in seen:
            continue
        seen.add(s[0].lower()); sig2.append(s)
    sig = sig2

    # water and ice
    def areas(rows, tol=0.00012, min_km2=0.0):
        out = []
        for pr, en, sub, cls, wkb, _ in rows:
            g = geom(wkb)
            if g.geom_type not in ("Polygon", "MultiPolygon") or not g.intersects(B):
                continue
            km2 = g.area * 110.6 * km_x
            if km2 < min_km2:
                continue
            ps = polys(g, tol)
            if ps:
                c = g.intersection(B).representative_point()
                out.append({"name": name_of(pr, en), "lat": r5(c.y), "lon": r5(c.x), "km2": round(km2, 3), "polys": ps})
        return out
    lakes = areas(raw["water"], 0.00004, 0.0005)
    glaciers = areas([r for r in raw["land"] if r[3] == "glacier"], 0.0001)
    farm = areas([r for r in raw["land_use"] if r[3] in ("farmland", "meadow")], 0.0001)
    for kind, group, lim, mn in (("lake", lakes, 14, 0.02), ("glacier", glaciers, 10, 1.0)):
        for g in sorted([g for g in group if g["name"] and g["km2"] > mn], key=lambda g: -g["km2"])[:lim]:
            if g["name"].lower() not in seen:
                seen.add(g["name"].lower()); sig.append([g["name"], kind, g["lat"], g["lon"]])

    # paths: merge segments into continuous lines, carrying the most common name
    lines, names = [], {}
    for pr, en, sub, cls, wkb, routes in raw["segments"]:
        g = geom(wkb)
        if g.geom_type != "LineString":
            continue
        g = g.intersection(B)
        for part in getattr(g, "geoms", [g]):
            if part.geom_type == "LineString" and len(part.coords) > 1:
                lines.append(part)
                n = name_of(pr, en) or next((name_of(r, None) for r in (routes or []) if name_of(r, None)), "")
                names[(r5(part.coords[0][0]), r5(part.coords[0][1]), r5(part.coords[-1][0]), r5(part.coords[-1][1]))] = (n, cls)
    merged = ops.linemerge(MultiLineString(lines)) if lines else MultiLineString([])
    seg_index = [(l, names.get((r5(l.coords[0][0]), r5(l.coords[0][1]), r5(l.coords[-1][0]), r5(l.coords[-1][1])), ("", "path"))) for l in lines]
    from shapely.strtree import STRtree
    tree = STRtree([l for l, _ in seg_index]) if seg_index else None
    paths = []
    for l in getattr(merged, "geoms", [merged]):
        if l.is_empty:
            continue
        km = sum(math.hypot((b[0] - a[0]) * km_x, (b[1] - a[1]) * 110.6) for a, b in zip(l.coords, l.coords[1:]))
        votes = {}
        for i in tree.query(l, predicate="covered_by") if tree is not None else []:
            n, cls = seg_index[i][1]
            if n:
                votes[n] = votes.get(n, 0) + seg_index[i][0].length
        s = l.simplify(0.00006)
        paths.append({"name": max(votes, key=votes.get) if votes else "", "km": round(km, 2),
                      "points": [[r5(y), r5(x)] for x, y in s.coords]})
    paths.sort(key=lambda p: -p["km"])
    return {"villages": vil, "sights": sig, "lakes": lakes, "glaciers": glaciers, "farmland": farm, "paths": paths}


def load_details(tid):
    p = os.path.join(ROOT, "data", "osm", tid + ".json")
    return json.load(open(p)) if os.path.exists(p) else {}


def main(args):
    refresh = "--refresh" in args
    ids = [a for a in args if not a.startswith("--")]
    man = json.load(open(os.path.join(ROOT, "data", "terrain", "manifest.json")))
    os.makedirs(CACHE, exist_ok=True)
    c = None
    about = {"_note": ("Map detail around each trek from OpenStreetMap (© OpenStreetMap contributors, ODbL), written by tools/fetch_osm.py. "
                     "'curated' holds hand-placed gompas, temples and landmarks that are kept alongside the OSM data. "
                     "Coordinates get snapped to the terrain by tools/build_routes.py and painted by tools/bake_textures.py."),
           "_source": f"OpenStreetMap via Overture Maps release {RELEASE}"}
    os.makedirs(os.path.join(ROOT, "data", "osm"), exist_ok=True)
    json.dump(about, open(os.path.join(ROOT, "data", "osm", "_about.json"), "w"), indent=1)
    for tid, m in man.items():
        if ids and tid not in ids:
            continue
        prev = load_details(tid)
        curated = prev.get("curated", [s for s in prev.get("sights", []) if len(s) == 4 and s[1] in ("gompa", "temple", "landmark", "meadow")])
        # names of the well-known side trails, placed where the hand-drawn version ran; given to the OSM path there
        trail_names = prev.get("trail_names", [[t["name"], *t["points"][len(t["points"]) // 2]] for t in prev.get("trails", [])])
        cf = os.path.join(CACHE, tid + ".json")
        if refresh or not os.path.exists(cf):
            print(f"{tid}: querying OSM features")
            c = c or connect()
            json.dump(query(c, m), open(cf, "w"))
        raw = json.load(open(cf))
        d = build(m, raw, curated)
        d["curated"] = curated; d["trail_names"] = trail_names
        json.dump(d, open(os.path.join(ROOT, "data", "osm", tid + ".json"), "w"), separators=(",", ":"))
        print(f"{tid:12s} {len(d['villages'])} villages, {len(d['sights'])} sights, {len(d['lakes'])} lakes, "
              f"{len(d['glaciers'])} glaciers, {len(d['farmland'])} fields, {len(d['paths'])} paths")


if __name__ == "__main__":
    main(sys.argv[1:])
