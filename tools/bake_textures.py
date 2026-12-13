#!/usr/bin/env python3
"""Bake a detailed surface texture and normal map for each trek.

From a high-resolution DEM (AWS Terrain Tiles, same bounds as the mesh), this
paints the land the way it is on the ground:
  * vegetation by altitude: subtropical forest, temperate forest, alpine meadow,
    tundra, scree and rock, snow above the snowline (holding on gentle slopes)
  * rivers from a D8 flow-accumulation model of the real drainage
  * glaciers, lakes, terraced fields and footpaths from OpenStreetMap
    (data/osm/<id>.json, written by tools/fetch_osm.py); where OSM maps no ice,
    glaciers fall back to a model of gentle, high ground where ice collects
  * cavity shading in gullies, and fine noise so slopes don't look plastic
It writes data/tex/<id>_color.jpg and data/tex/<id>_normal.jpg (an object-space
normal map at texture resolution, so ridges stay crisp on a coarser mesh).

Usage: python3 tools/bake_textures.py [trek_id ...]
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_terrain import bake, ROOT  # noqa: E402
from fetch_osm import load_details  # noqa: E402

TEX = 2048
EXAG = 1.3
BIOME = {  # snowline (m), aridity 0..1
    "annapurna": (4900, 0.0), "everest": (5300, 0.15), "dolpo": (5600, 0.85), "kedarkantha": (2900, 0.0),
    "hampta": (4700, 0.35), "roopkund": (4700, 0.0), "vof": (4700, 0.0), "kgl": (4400, 0.05),
}


def hexc(h):
    h = h.lstrip("#"); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def smooth(x):
    x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)


def resize(a, shape):
    return np.asarray(Image.fromarray(a.astype(np.float32), mode="F").resize((shape[1], shape[0]), Image.BILINEAR))


def blur(a, sigma):
    """Separable Gaussian blur."""
    r = max(1, int(sigma * 3)); x = np.arange(-r, r + 1); k = np.exp(-x * x / (2 * sigma * sigma)); k /= k.sum()
    p = np.pad(a, r, mode="edge").astype(np.float64)
    p = sum(k[i] * p[:, i:i + a.shape[1]] for i in range(2 * r + 1))
    return sum(k[i] * p[i:i + a.shape[0], :] for i in range(2 * r + 1))


def fbm(shape, seed, octaves=5, base=8):
    rng = np.random.default_rng(seed); out = np.zeros(shape, np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        n = base * 2 ** o
        g = rng.random((max(2, int(n * shape[0] / max(shape))), max(2, int(n * shape[1] / max(shape))))).astype(np.float32)
        out += resize(g, shape) * amp; tot += amp; amp *= 0.55
    return out / tot


def fill_voids(h, thr=300):
    bad = h < thr
    if not bad.any():
        return h
    h = h.copy(); h[bad] = np.nan
    for _ in range(50):
        if not np.isnan(h).any():
            break
        p = np.pad(h, 1, mode="edge")
        nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
        m = np.nanmean(np.where(np.isnan(nb), np.nan, nb), axis=0)
        h = np.where(np.isnan(h), m, h)
    return np.nan_to_num(h, nan=float(np.nanmedian(h)))


def flow_accumulation(h, cell_m2):
    """D8: each cell drains to its steepest lower neighbour. Returns area in km2."""
    H, W = h.shape
    p = np.pad(h, 1, mode="edge")
    best = np.zeros_like(h); rec = np.full(h.shape, -1, np.int64)
    idx = np.arange(H * W).reshape(H, W)
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if not dr and not dc:
                continue
            nb = p[1 + dr:1 + dr + H, 1 + dc:1 + dc + W]
            drop = (h - nb) / math.hypot(dr, dc)
            rr = np.clip(np.arange(H)[:, None] + dr, 0, H - 1); cc = np.clip(np.arange(W)[None, :] + dc, 0, W - 1)
            better = drop > best
            best = np.where(better, drop, best); rec = np.where(better, rr * W + cc, rec)
    acc = np.full(H * W, cell_m2 / 1e6)
    r = rec.ravel()
    for i in np.argsort(-h.ravel(), kind="stable"):
        j = r[i]
        if j >= 0:
            acc[j] += acc[i]
    return acc.reshape(H, W)


def raster(m, shape, polys=(), lines=(), width=1.0, ss=2):
    """Anti-aliased coverage (0..1) of OSM polygons ([outer, *holes] rings of [lat, lon])
    or polylines on the texture grid."""
    Hh, Ww = shape
    im = Image.new("L", (Ww * ss, Hh * ss), 0); dr = ImageDraw.Draw(im)
    px = lambda la, lo: ((lo - m["west"]) / (m["east"] - m["west"]) * (Ww - 1) * ss, (m["north"] - la) / (m["north"] - m["south"]) * (Hh - 1) * ss)
    for rings in polys:
        for k, ring in enumerate(rings):
            if len(ring) > 2:
                dr.polygon([px(*q) for q in ring], fill=0 if k else 255)
    for pts in lines:
        if len(pts) > 1:
            dr.line([px(*q) for q in pts], fill=255, width=max(1, int(round(width * ss))), joint="curve")
    return np.asarray(im.resize((Ww, Hh), Image.BILINEAR), np.float64) / 255


def main(ids):
    treks = json.load(open(os.path.join(ROOT, "data", "treks.json")))["treks"]
    os.makedirs(os.path.join(ROOT, "data", "tex"), exist_ok=True)
    tmp = os.path.join(ROOT, ".tilecache", "hires.npy")
    for t in treks:
        if ids and t["id"] not in ids:
            continue
        m = bake(t, max_grid=TEX, out_path=tmp, maxz=13)
        pts = [p for s in t["segments"] for p in s["points"]]
        h = fill_voids(np.load(tmp).astype(np.float64), 300 if min(p["alt"] for p in pts) > 1800 else -50)
        Hh, Ww = h.shape
        cx = m["widthKm"] * 1000 / (Ww - 1); cy = m["heightKm"] * 1000 / (Hh - 1)
        b = t.get("biome") or {}
        snow, arid = (b["snow"], b["arid"]) if "snow" in b else BIOME[t["id"]]
        tree = b.get("tree") or snow - 2000

        # normals (with the same vertical exaggeration as the mesh)
        hs = blur(h, 1.6)
        gx = np.gradient(hs * EXAG, axis=1) / cx; gz = np.gradient(hs * EXAG, axis=0) / cy
        n = np.stack([-gx, np.ones_like(gx), -gz], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
        ny = n[..., 1]
        slope = np.degrees(np.arctan(np.hypot(np.gradient(hs, axis=1) / cx, np.gradient(hs, axis=0) / cy)))

        # drainage at half resolution
        hd = resize(h, (Hh // 2, Ww // 2)).astype(np.float64)
        acc = resize(flow_accumulation(hd, cx * cy * 4), (Hh, Ww))

        noise = fbm((Hh, Ww), hash(t["id"]) % 2 ** 31, octaves=6, base=6)
        fine = fbm((Hh, Ww), 7, octaves=3, base=180)

        C = lambda s: hexc(s)[None, None, :]
        sub = C("#3c5a2e"); forest = C("#2a4424"); conifer = C("#223a26"); meadow = C("#6f7c45"); tundra = C("#8b7f60")
        scree = C("#8f877d"); rock = C("#5f5853"); rockL = C("#9a928a"); snowc = C("#f1f4f8"); ice = C("#c9d4dc"); debris = C("#7d7a76")
        tan = C("#b49d78"); dust = C("#a48d6c"); water = C("#2e6f8c"); river = C("#5f97ad")

        a = h[..., None]
        col = sub * np.ones_like(a)
        col = np.where(a > tree - 1500, sub + (forest - sub) * smooth((a - (tree - 1500)) / 700), col)
        col = np.where(a > tree - 800, forest + (conifer - forest) * smooth((a - (tree - 800)) / 600), col)
        tl = tree + (noise[..., None] - 0.5) * 500          # ragged treeline
        col = np.where(a > tl, conifer + (meadow - conifer) * smooth((a - tl) / 250), col)
        col = np.where(a > tree + 400, meadow + (tundra - meadow) * smooth((a - tree - 400) / 900), col)
        col = np.where(a > snow - 700, tundra + (scree - tundra) * smooth((a - snow + 700) / 500), col)
        if arid > 0:
            dry = np.where(a < snow - 900, tan, dust)
            col = col + (dry - col) * arid * (0.75 + 0.25 * noise[..., None])
        # forest mottling
        fm = (a < tl) * (0.82 + 0.3 * fine[..., None])
        col = np.where(a < tl, col * fm, col)
        # rock on steep ground
        steep = smooth((slope[..., None] - 32) / 18)
        rk = rock + (rockL - rock) * smooth(noise[..., None] * 1.6 - 0.3)
        col = col + (rk - col) * steep * 0.9
        # glaciers: high, gentle, where ice collects
        gl = smooth((a - (snow - 900)) / 300) * smooth((22 - slope[..., None]) / 8) * smooth((np.log10(acc[..., None] + 1e-6) + 0.3) / 0.6)
        osm = load_details(t["id"])
        if osm.get("glaciers"):
            # mapped ice from OpenStreetMap, softened at the edges; the model only fills in faintly
            gm = blur(raster(m, (Hh, Ww), polys=[p for g in osm["glaciers"] for p in g["polys"]]), 1.2)[..., None]
            gl = np.maximum(gm * (1 - smooth((slope[..., None] - 40) / 12) * 0.6), gl * 0.3)
        glc = debris + (ice - debris) * smooth((a - snow + 300) / 600)
        col = col + (glc - col) * gl
        # snow holds on gentler slopes, with wind-scoured noise
        sn = smooth((a - snow - (noise[..., None] - 0.5) * 400) / 380) * (1 - smooth((slope[..., None] - 38) / 14) * 0.85)
        col = col + (snowc - col) * sn
        # terraced fields around villages (OSM landuse=farmland/meadow), with faint contour terraces
        if osm.get("farmland"):
            fmk = blur(raster(m, (Hh, Ww), polys=[p for f in osm["farmland"] for p in f["polys"]]), 0.8)[..., None]
            terr = 0.5 + 0.5 * np.sin(h[..., None] / 5.0)
            field = C("#6f7440") + (C("#9a8a55") - C("#6f7440")) * terr * (0.6 + 0.4 * fine[..., None])
            col = col + (field - col) * fmk * 0.55 * (1 - steep * 0.7)
        # rivers below the ice
        rv = smooth((np.log10(blur(acc, 0.8) + 1e-6) - 0.35) / 0.45)
        rv = np.clip(blur(rv, 0.9) * 1.6, 0, 1)[..., None] * (1 - smooth((a - (snow - 600)) / 300)) * (1 - gl)
        col = col + (river - col) * rv * 0.9
        # cavity shading
        cav = np.clip((blur(hs, 10) - hs) / 120, -1, 1)[..., None]
        col = col * (1 - np.clip(cav, 0, 1) * 0.25) * (1 + np.clip(-cav, 0, 1) * 0.06)
        col = col * (0.92 + 0.16 * fine[..., None])
        # footpaths: faint worn tracks (OSM highway=path/footway/track)
        if osm.get("paths"):
            pm = raster(m, (Hh, Ww), lines=[p["points"] for p in osm["paths"]], width=max(1.0, 14 / cx))[..., None]
            col = col + (C("#cbb894") - col) * pm * 0.42 * (1 - sn * 0.8)
        # lakes: OSM water polygons
        if osm.get("lakes"):
            lm = raster(m, (Hh, Ww), polys=[p for l in osm["lakes"] for p in l["polys"]])[..., None]
            deep = water * (0.85 + 0.15 * fine[..., None])
            col = col + (deep - col) * lm
            print(f"   {len(osm['lakes'])} lakes, {int((lm > 0.5).sum())} px")

        img = (np.clip(col, 0, 1) * 255).astype(np.uint8)
        Image.fromarray(img).save(os.path.join(ROOT, "data", "tex", f"{t['id']}_color.jpg"), quality=86, optimize=True, progressive=True)
        nm = ((n * 0.5 + 0.5) * 255).astype(np.uint8)
        Image.fromarray(nm).save(os.path.join(ROOT, "data", "tex", f"{t['id']}_normal.jpg"), quality=90, optimize=True)
        print(f"{t['id']:12s} {Ww}x{Hh}  {cx:.0f} m/px")
    os.remove(tmp) if os.path.exists(tmp) else None


if __name__ == "__main__":
    main(sys.argv[1:])
