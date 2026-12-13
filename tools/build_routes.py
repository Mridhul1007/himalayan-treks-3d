#!/usr/bin/env python3
"""Snap waypoints to the real terrain and trace trails between them.

Waypoint coordinates in data/treks.json are hand-entered and approximate. This
script, run after bake_terrain.py:
  1. nudges each waypoint (within ~1.2 km) to the terrain cell whose elevation
     best matches the published altitude, so camps sit in valleys and passes
     on cols (summits snap to the local high point);
  2. traces a least-cost path over the DEM between consecutive waypoints of
     trekking segments (penalising steep ground, like a real trail does);
  3. writes data/trek/<id>.json: per segment, a polyline of
     [lon, lat, terrain_alt] plus the snapped waypoint positions.

Usage: python3 tools/build_routes.py
"""
import heapq, json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_osm import load_details  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SNAP_KM = 1.2


class Grid:
    def __init__(self, m):
        self.m = m
        self.a = np.fromfile(os.path.join(ROOT, "data", "terrain", m["id"] + ".bin"), "<u2").reshape(m["h"], m["w"]).astype(np.float64)
        self.cx = m["widthKm"] * 1000 / (m["w"] - 1)   # metres per cell
        self.cy = m["heightKm"] * 1000 / (m["h"] - 1)

    def rc(self, lat, lon):
        m = self.m
        return ((m["north"] - lat) / (m["north"] - m["south"]) * (m["h"] - 1),
                (lon - m["west"]) / (m["east"] - m["west"]) * (m["w"] - 1))

    def ll(self, r, c):
        m = self.m
        return (m["north"] - r / (m["h"] - 1) * (m["north"] - m["south"]),
                m["west"] + c / (m["w"] - 1) * (m["east"] - m["west"]))

    def sample(self, r, c):
        h, w = self.a.shape
        r = min(max(r, 0), h - 1.001); c = min(max(c, 0), w - 1.001)
        r0, c0 = int(r), int(c); fr, fc = r - r0, c - c0
        a = self.a
        return (a[r0, c0] * (1 - fr) * (1 - fc) + a[r0, c0 + 1] * fc * (1 - fr)
                + a[r0 + 1, c0] * (1 - fc) * fr + a[r0 + 1, c0 + 1] * fc * fr)


def snap(g, p, is_summit):
    r0, c0 = g.rc(p["lat"], p["lon"])
    rr = int(SNAP_KM * 1000 / g.cy); rc_ = int(SNAP_KM * 1000 / g.cx)
    best, bv = (r0, c0), 1e18
    h, w = g.a.shape
    for r in range(max(0, int(r0) - rr), min(h, int(r0) + rr + 1)):
        for c in range(max(0, int(c0) - rc_), min(w, int(c0) + rc_ + 1)):
            dist = math.hypot((r - r0) * g.cy, (c - c0) * g.cx)
            if dist > SNAP_KM * 1000:
                continue
            z = g.a[r, c]
            v = (-z if is_summit else abs(z - p["alt"])) + dist * 0.15
            if v < bv:
                bv, best = v, (r, c)
    return best


PATH_COST = 0.45   # walking on a mapped OSM path costs this much of open ground


def path_mask(g, paths):
    """Cells crossed by an OpenStreetMap path (data/osm/<id>.json), for route snapping."""
    from PIL import Image, ImageDraw
    h, w = g.a.shape
    im = Image.new("L", (w, h), 0); dr = ImageDraw.Draw(im)
    for p in paths:
        pts = [tuple(reversed(g.rc(la, lo))) for la, lo in p["points"]]
        if len(pts) > 1:
            dr.line(pts, fill=1, width=1)
    return np.array(im, bool)


def trace(g, a, b, onpath=None):
    """Dijkstra over an 8-connected window around a->b. Mapped paths are cheaper, so
    trails follow the real OSM footpaths wherever one exists."""
    (r0, c0), (r1, c1) = a, b
    pad = 25
    R0, R1 = max(0, min(r0, r1) - pad), min(g.a.shape[0] - 1, max(r0, r1) + pad)
    C0, C1 = max(0, min(c0, c1) - pad), min(g.a.shape[1] - 1, max(c0, c1) + pad)
    H = g.a
    dist = {(r0, c0): 0.0}; prev = {}
    pq = [(0.0, r0, c0)]
    steps = [(dr, dc) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if dr or dc]
    while pq:
        d, r, c = heapq.heappop(pq)
        if (r, c) == (r1, c1):
            break
        if d > dist.get((r, c), 1e18):
            continue
        for dr, dc in steps:
            nr, nc = r + dr, c + dc
            if nr < R0 or nr > R1 or nc < C0 or nc > C1:
                continue
            run = math.hypot(dr * g.cy, dc * g.cx)
            slope = abs(H[nr, nc] - H[r, c]) / run
            cost = run * (1 + 6 * slope * slope + (2.5 if slope > 0.7 else 0))
            if onpath is not None and onpath[nr, nc]:
                cost *= PATH_COST
            nd = d + cost
            if nd < dist.get((nr, nc), 1e18):
                dist[(nr, nc)] = nd; prev[(nr, nc)] = (r, c)
                heapq.heappush(pq, (nd, nr, nc))
    path = [(r1, c1)]
    while path[-1] != (r0, c0):
        path.append(prev[path[-1]])
    return path[::-1]


def smooth(path, it=3):
    p = np.array(path, dtype=np.float64)
    for _ in range(it):
        if len(p) < 3:
            break
        q = p.copy(); q[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4; p = q
    return p


def main(ids):
    data = json.load(open(os.path.join(ROOT, "data", "treks.json")))
    data["treks"] = [t for t in data["treks"] if not ids or t["id"] in ids]
    man = json.load(open(os.path.join(ROOT, "data", "terrain", "manifest.json")))
    det = {t["id"]: load_details(t["id"]) for t in data["treks"]}
    out = {}
    for t in data["treks"]:
        g = Grid(man[t["id"]])
        onpath = path_mask(g, det.get(t["id"], {}).get("paths", []))
        segs = []
        for s in t["segments"]:
            cells = []
            for i, p in enumerate(s["points"]):
                summit = "summit" in p["name"].lower() or (s["type"] == "summit" and i == len(s["points"]) - 1)
                cells.append(snap(g, p, summit))
            line = []
            for i in range(len(cells) - 1):
                if s["type"] == "trek":
                    part = smooth(trace(g, cells[i], cells[i + 1], onpath))
                else:
                    n = 40
                    part = np.array([[cells[i][0] + (cells[i + 1][0] - cells[i][0]) * k / n,
                                      cells[i][1] + (cells[i + 1][1] - cells[i][1]) * k / n] for k in range(n + 1)])
                if line:
                    part = part[1:]
                line.extend(part.tolist())
            poly = []
            for r, c in line:
                la, lo = g.ll(r, c)
                poly.append([round(lo, 5), round(la, 5), round(g.sample(r, c))])
            wps = []
            for (r, c), p in zip(cells, s["points"]):
                la, lo = g.ll(r, c)
                # index of the polyline vertex closest to this waypoint
                idx = int(np.argmin([(q[0] - lo) ** 2 + (q[1] - la) ** 2 for q in poly]))
                wps.append({"lon": round(lo, 5), "lat": round(la, 5), "ground": round(float(g.a[r, c])), "i": idx})
            segs.append({"line": poly, "waypoints": wps})
            km = sum(math.hypot((poly[k + 1][0] - poly[k][0]) * 111320 * math.cos(math.radians(poly[k][1])),
                                (poly[k + 1][1] - poly[k][1]) * 110570) for k in range(len(poly) - 1)) / 1000
            print(f"{t['id']:12s} {s['name'][:30]:30s} {len(poly):5d} pts  {km:6.1f} km (planar)")
        out[t["id"]] = segs

    # context: villages, sights and other trails from OpenStreetMap (data/osm/<id>.json, see tools/fetch_osm.py)
    ctx = {}
    for t in data["treks"]:
        g = Grid(man[t["id"]]); d = det.get(t["id"], {}); m = g.m
        inside = lambda la, lo: m["south"] < la < m["north"] and m["west"] < lo < m["east"]
        def place(la, lo):
            # nudge to the gentlest ground within ~300 m (villages sit on terraces)
            r0, c0 = g.rc(la, lo)
            best, bv = (r0, c0), 1e18
            rr, rc_ = int(300 / g.cy) + 1, int(300 / g.cx) + 1
            for r in range(int(r0) - rr, int(r0) + rr + 1):
                for c in range(int(c0) - rc_, int(c0) + rc_ + 1):
                    if not (1 <= r < g.a.shape[0] - 1 and 1 <= c < g.a.shape[1] - 1):
                        continue
                    sl = abs(g.a[r + 1, c] - g.a[r - 1, c]) / (2 * g.cy) + abs(g.a[r, c + 1] - g.a[r, c - 1]) / (2 * g.cx)
                    v = sl + math.hypot((r - r0) * g.cy, (c - c0) * g.cx) / 1200
                    if v < bv:
                        bv, best = v, (r, c)
            la2, lo2 = g.ll(*best)
            return la2, lo2, g.sample(*best)
        vil = []
        for name, la, lo, cls in d.get("villages", []):
            if inside(la, lo):
                la2, lo2, z = place(la, lo); vil.append([name, round(lo2, 5), round(la2, 5), round(z), cls])
        sig = []
        for s_ in d.get("sights", []):
            name, kind, la, lo = s_[:4]
            if inside(la, lo):
                sig.append([name, kind, round(lo, 5), round(la, 5), round(g.sample(*g.rc(la, lo)))] + list(s_[4:5]))
        # busy areas (the Alps) map hundreds of viewpoints and camps: keep the most telling ones
        order = {"gompa": 0, "temple": 0, "landmark": 0, "meadow": 0, "pass": 1, "peak": 1, "glacier": 2, "lake": 2, "camp": 3, "viewpoint": 4}
        sig = sorted(sig, key=lambda x: order.get(x[1], 3))[:90]

        # other trails: real OSM path geometry draped on the DEM, minus the parts the main route already follows
        main_mask = np.zeros(g.a.shape, bool)
        for S in out[t["id"]]:
            for lo, la, _ in S["line"]:
                r, c = (int(round(v)) for v in g.rc(la, lo))
                main_mask[max(0, r - 1):r + 2, max(0, c - 1):c + 2] = True
        step = min(g.cx, g.cy) * 0.8
        trl = []
        for p in d.get("paths", []):
            if p["km"] < 0.6:
                continue
            pts = []
            for (la0, lo0), (la1, lo1) in zip(p["points"], p["points"][1:]):
                dm = math.hypot((la1 - la0) * 110570, (lo1 - lo0) * 111320 * math.cos(math.radians(la0)))
                n = max(1, int(dm / step))
                for k in range(n):
                    pts.append((la0 + (la1 - la0) * k / n, lo0 + (lo1 - lo0) * k / n))
            pts.append(tuple(p["points"][-1]))
            cells = [g.rc(la, lo) for la, lo in pts]
            on_main = np.mean([main_mask[min(int(round(r)), g.a.shape[0] - 1), min(int(round(c)), g.a.shape[1] - 1)] for r, c in cells])
            if on_main > 0.5:
                continue
            trl.append({"name": p["name"], "km": p["km"], "line": [[round(lo, 4), round(la, 4), round(g.sample(*g.rc(la, lo)))] for la, lo in pts]})
            if len(trl) >= 110:
                break
        # give the well-known side trails their names (one label each, on the nearest OSM path)
        for name, la, lo in d.get("trail_names", []):
            best, bd = None, 1.0
            for tr in trl:
                for q in tr["line"][::3]:
                    dd = math.hypot((q[1] - la) * 110.57, (q[0] - lo) * 111.32 * math.cos(math.radians(la)))
                    if dd < bd:
                        bd, best = dd, tr
            if best is not None and not best["name"]:
                best["name"] = name
        ctx[t["id"]] = {"villages": vil, "sights": sig, "trails": [{"name": x["name"], "line": x["line"]} for x in trl]}
        print(f"{t['id']:12s} context: {len(vil)} villages, {len(sig)} sights, {len(trl)} trails "
              f"({sum(1 for x in trl if x['name'])} named)")
    os.makedirs(os.path.join(ROOT, "data", "trek"), exist_ok=True)
    for t in data["treks"]:   # one file per trek, fetched by the page when the trek is opened
        json.dump({"routes": out[t["id"]], "context": ctx[t["id"]]}, open(os.path.join(ROOT, "data", "trek", t["id"] + ".json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    import sys
    main(sys.argv[1:])
