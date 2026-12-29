#!/usr/bin/env python3
"""Bake real elevation heightmaps for each trek.

Downloads AWS Terrain Tiles (Terrarium encoding, open data from Mapzen/AWS),
stitches the tiles covering each trek's bounding box, resamples to a grid and
writes data/terrain/<id>.bin (little-endian uint16 metres) plus a manifest.

Usage: python3 tools/bake_terrain.py [trek ids...]   (no ids: all treks)
"""
import io, json, math, os, struct, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
CACHE = os.path.join(ROOT, ".tilecache")
MAX_GRID = 512     # longest side of the baked grid, in samples
PAD_KM = 5.0       # margin around the route


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def tile(z, x, y):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f"{z}_{x}_{y}.png")
    if not os.path.exists(path):
        with urllib.request.urlopen(TILE_URL.format(z=z, x=x, y=y), timeout=60) as r:
            open(path, "wb").write(r.read())
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def bake(trek, max_grid=None, out_path=None, maxz=14):
    MAX_GRID_ = max_grid or MAX_GRID
    pts = [p for s in trek["segments"] for p in s["points"]]
    ext = trek.get("frame", [])   # optional [lat, lon] points off the route that must be on the map, such as the peak a trail walks toward
    lats = [p["lat"] for p in pts] + [q[0] for q in ext]; lons = [p["lon"] for p in pts] + [q[1] for q in ext]
    lat0 = (min(lats) + max(lats)) / 2
    dlat = PAD_KM / 110.57; dlon = PAD_KM / (111.32 * math.cos(math.radians(lat0)))
    s, n = min(lats) - dlat, max(lats) + dlat
    w, e = min(lons) - dlon, max(lons) + dlon
    # make the box roughly square-ish (aspect at most 1.6)
    wkm = (e - w) * 111.32 * math.cos(math.radians(lat0)); hkm = (n - s) * 110.57
    if wkm / hkm > 1.6:
        extra = (wkm / 1.6 - hkm) / 110.57 / 2; s -= extra; n += extra
    elif hkm / wkm > 1.6:
        extra = (hkm / 1.6 - wkm) / (111.32 * math.cos(math.radians(lat0))) / 2; w -= extra; e += extra
    wkm = (e - w) * 111.32 * math.cos(math.radians(lat0)); hkm = (n - s) * 110.57

    # zoom: aim for ~ 2x oversampling of the final grid
    z = 8
    while z < maxz:
        x0, y0 = lonlat_to_tile(w, n, z); x1, y1 = lonlat_to_tile(e, s, z)
        if max(x1 - x0, y1 - y0) * 256 >= MAX_GRID_ * 1.5:
            break
        z += 1
    x0, y0 = lonlat_to_tile(w, n, z); x1, y1 = lonlat_to_tile(e, s, z)
    tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = tile(z, tx, ty)

    if wkm >= hkm:
        gw = MAX_GRID_; gh = max(2, round(MAX_GRID_ * hkm / wkm))
    else:
        gh = MAX_GRID_; gw = max(2, round(MAX_GRID_ * wkm / hkm))
    out = np.zeros((gh, gw))
    lat_rows = np.linspace(n, s, gh); lon_cols = np.linspace(w, e, gw)
    px = (np.array([lonlat_to_tile(lo, lat0, z)[0] for lo in lon_cols]) - tx0) * 256
    py = (np.array([lonlat_to_tile(w, la, z)[1] for la in lat_rows]) - ty0) * 256
    # bilinear sample
    X, Y = np.meshgrid(px, py)
    xi = np.clip(np.floor(X).astype(int), 0, mosaic.shape[1] - 2); yi = np.clip(np.floor(Y).astype(int), 0, mosaic.shape[0] - 2)
    fx = X - xi; fy = Y - yi
    out = (mosaic[yi, xi] * (1 - fx) * (1 - fy) + mosaic[yi, xi + 1] * fx * (1 - fy)
           + mosaic[yi + 1, xi] * (1 - fx) * fy + mosaic[yi + 1, xi + 1] * fx * fy)
    thr = 300 if min(p["alt"] for p in pts) > 1800 else -50   # low hills can legitimately reach sea level
    if out.min() < thr:  # fill DEM voids from neighbours
        bad = out < thr
        for _ in range(60):
            if not bad.any(): break
            p = np.pad(np.where(bad, np.nan, out), 1, mode="edge")
            nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
            with np.errstate(all="ignore"):
                mval = np.nanmean(nb, axis=0)
            fix = bad & ~np.isnan(mval)
            out[fix] = mval[fix]; bad &= ~fix
    # remove small spikes and pits (DEM artefacts): far from the 5x5 median
    pd = np.pad(out, 2, mode="edge")
    med = np.median(np.stack([pd[2 + dy:pd.shape[0] - 2 + dy, 2 + dx:pd.shape[1] - 2 + dx] for dy in range(-2, 3) for dx in range(-2, 3)]), axis=0)
    spike = np.abs(out - med) > 1200
    out[spike] = med[spike]
    if out_path is not None:
        np.save(out_path, out.astype(np.float32))
    out = np.clip(out, 0, 65535).astype("<u2")
    if out_path is None:
        out.tofile(os.path.join(ROOT, "data", "terrain", f"{trek['id']}.bin"))
    return {"id": trek["id"], "w": gw, "h": gh, "north": n, "south": s, "west": w, "east": e,
            "widthKm": round(wkm, 3), "heightKm": round(hkm, 3), "zoom": z,
            "minAlt": int(out.min()), "maxAlt": int(out.max())}


def main(ids):
    treks = json.load(open(os.path.join(ROOT, "data", "treks.json")))["treks"]
    mp = os.path.join(ROOT, "data", "terrain", "manifest.json")
    manifest = json.load(open(mp)) if os.path.exists(mp) else {}
    for t in treks:
        if ids and t["id"] not in ids:
            continue
        m = bake(t); manifest[t["id"]] = m
        print(f"{t['id']:12s} z{m['zoom']} {m['w']}x{m['h']}  {m['widthKm']:.1f}x{m['heightKm']:.1f} km  {m['minAlt']}-{m['maxAlt']} m")
    manifest = {t["id"]: manifest[t["id"]] for t in treks if t["id"] in manifest}
    json.dump(manifest, open(mp, "w"), indent=1)


if __name__ == "__main__":
    import sys
    main(sys.argv[1:])
