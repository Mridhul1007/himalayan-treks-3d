#!/usr/bin/env python3
"""Bake a detailed surface texture and normal map for each trek.

From a high-resolution DEM (AWS Terrain Tiles, same bounds as the mesh), this
paints the land the way it is on the ground:
  * vegetation by altitude: subtropical forest, temperate forest, alpine meadow,
    tundra, scree and rock, snow above the snowline (holding on gentle slopes)
  * rivers from a D8 flow-accumulation model of the real drainage
  * glaciers: gentle, high ground where ice collects
  * lakes: flood-filled from a seed point in data/details.json
  * cavity shading in gullies, and fine noise so slopes don't look plastic
It writes data/tex/<id>_color.jpg and data/tex/<id>_normal.jpg (an object-space
normal map at texture resolution, so ridges stay crisp on a coarser mesh).

Usage: python3 tools/bake_textures.py [trek_id ...]
"""
import json, math, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_terrain import bake, ROOT  # noqa: E402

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


def fill_voids(h):
    bad = h < 300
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


def flood_lake(h, r0, c0, tol=8.0, max_cells=400000):
    H, W = h.shape
    # seed at the lowest cell near the point
    win = h[max(0, r0 - 6):r0 + 7, max(0, c0 - 6):c0 + 7]
    k = np.unravel_index(np.argmin(win), win.shape); r0 = max(0, r0 - 6) + k[0]; c0 = max(0, c0 - 6) + k[1]
    surf = h[r0, c0]
    mask = np.zeros(h.shape, bool); stack = [(r0, c0)]; n = 0
    while stack and n < max_cells:
        r, c = stack.pop()
        if r < 0 or c < 0 or r >= H or c >= W or mask[r, c] or h[r, c] > surf + tol:
            continue
        mask[r, c] = True; n += 1
        stack += [(r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)]
    return mask if n < max_cells else np.zeros(h.shape, bool)


def main(ids):
    treks = json.load(open(os.path.join(ROOT, "data", "treks.json")))["treks"]
    details = json.load(open(os.path.join(ROOT, "data", "details.json")))
    os.makedirs(os.path.join(ROOT, "data", "tex"), exist_ok=True)
    tmp = os.path.join(ROOT, ".tilecache", "hires.npy")
    for t in treks:
        if ids and t["id"] not in ids:
            continue
        m = bake(t, max_grid=TEX, out_path=tmp, maxz=13)
        h = fill_voids(np.load(tmp).astype(np.float64))
        Hh, Ww = h.shape
        cx = m["widthKm"] * 1000 / (Ww - 1); cy = m["heightKm"] * 1000 / (Hh - 1)
        snow, arid = BIOME[t["id"]]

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
        tree = snow - 2000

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
        glc = debris + (ice - debris) * smooth((a - snow + 300) / 600)
        col = col + (glc - col) * gl
        # snow holds on gentler slopes, with wind-scoured noise
        sn = smooth((a - snow - (noise[..., None] - 0.5) * 400) / 380) * (1 - smooth((slope[..., None] - 38) / 14) * 0.85)
        col = col + (snowc - col) * sn
        # rivers below the ice
        rv = smooth((np.log10(blur(acc, 0.8) + 1e-6) - 0.35) / 0.45)
        rv = np.clip(blur(rv, 0.9) * 1.6, 0, 1)[..., None] * (1 - smooth((a - (snow - 600)) / 300)) * (1 - gl)
        col = col + (river - col) * rv * 0.9
        # cavity shading
        cav = np.clip((blur(hs, 10) - hs) / 120, -1, 1)[..., None]
        col = col * (1 - np.clip(cav, 0, 1) * 0.25) * (1 + np.clip(-cav, 0, 1) * 0.06)
        col = col * (0.92 + 0.16 * fine[..., None])
        # lakes
        for name, lat, lon in details.get(t["id"], {}).get("lakes", []):
            r0 = int(round((m["north"] - lat) / (m["north"] - m["south"]) * (Hh - 1)))
            c0 = int(round((lon - m["west"]) / (m["east"] - m["west"]) * (Ww - 1)))
            if 0 <= r0 < Hh and 0 <= c0 < Ww:
                mk = flood_lake(h, r0, c0)
                print(f"   lake {name}: {mk.sum()} px")
                deep = water * (0.85 + 0.15 * fine[..., None])
                col = np.where(mk[..., None], deep, col)

        img = (np.clip(col, 0, 1) * 255).astype(np.uint8)
        Image.fromarray(img).save(os.path.join(ROOT, "data", "tex", f"{t['id']}_color.jpg"), quality=86, optimize=True, progressive=True)
        nm = ((n * 0.5 + 0.5) * 255).astype(np.uint8)
        Image.fromarray(nm).save(os.path.join(ROOT, "data", "tex", f"{t['id']}_normal.jpg"), quality=90, optimize=True)
        print(f"{t['id']:12s} {Ww}x{Hh}  {cx:.0f} m/px")
    os.remove(tmp) if os.path.exists(tmp) else None


if __name__ == "__main__":
    main(sys.argv[1:])
