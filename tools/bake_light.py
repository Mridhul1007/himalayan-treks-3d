"""Bake sunlight into each trail's surface, so the page can draw it with no lights, shadow maps or normal maps.

Reads  data/terrain/<id>.bin, data/tex/<id>_color.jpg, data/tex/<id>_normal.jpg
Writes data/land/<id>.jpg    the lit surface for the walk
       data/land/<id>-s.jpg  a small one for the road of milestones on the home page
       data/land/<id>-s.bin  matching small heights (uint16 metres, north to south)

    python3 tools/bake_light.py [id ...]
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
EXAG, LONG, SMALL, GRID = 1.3, 1792, 512, 128
SUN_ALT = math.radians(33)
WARM, COOL = np.array([1.30, 1.17, 0.98], np.float32), np.array([0.40, 0.50, 0.66], np.float32)


def shadows(h, dx, dz, az):
    """1 where the sun reaches the ground, 0 in cast shadow. h in km, cells dx by dz km, az a compass bearing."""
    H, W = h.shape
    step = min(dx, dz)
    sx, sz = math.sin(az) * step / dx, -math.cos(az) * step / dz      # one step toward the sun, in cells
    rise = math.tan(SUN_ALT) * step
    lit = np.full_like(h, 1e9)
    for k in range(1, int((h.max() - h.min()) / rise) + 2):
        ox, oz = round(sx * k), round(sz * k)
        if abs(ox) >= W or abs(oz) >= H: break
        far = np.full_like(h, -1e9)
        far[max(0, -oz):H - max(0, oz), max(0, -ox):W - max(0, ox)] = h[max(0, oz):H + min(0, oz), max(0, ox):W + min(0, ox)]
        np.minimum(lit, h + rise * k - far, out=lit)
    return np.clip(lit / (rise * 5) + 0.5, 0, 1)


def blur(a, r):
    lo, hi = a.min(), a.max()
    im = Image.fromarray(((a - lo) / (hi - lo + 1e-9) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    return np.asarray(im, np.float32) / 255 * (hi - lo) + lo


def bake(t, m):
    i, w, h = t["id"], m["w"], m["h"]
    metres = np.fromfile(f"{ROOT}/data/terrain/{i}.bin", "<u2").reshape(h, w)
    km = metres.astype(np.float32) / 1000 * EXAG
    dx, dz = m["widthKm"] / (w - 1), m["heightKm"] / (h - 1)
    az = math.radians((t.get("biome") or {}).get("sun", 210) + 50)
    sh = shadows(km, dx, dz, az)
    # valleys are darker than ridges: how far the ground sits below its surroundings
    cav = sum((blur(km, r) - km) / (r * max(dx, dz)) for r in (4, 12, 30)) / 3
    ao = np.clip(1 - cav * 1.5, 0.45, 1.15)

    k = LONG / max(w, h)
    size = (round(w * k), round(h * k))
    up = lambda a, s: np.asarray(Image.fromarray((np.clip(a / s, 0, 1) * 255).astype(np.uint8)).resize(size, Image.BICUBIC), np.float32) / 255 * s
    sh, ao = up(sh, 1.0), up(ao, 1.15)
    n = np.asarray(Image.open(f"{ROOT}/data/tex/{i}_normal.jpg").convert("RGB").resize(size, Image.LANCZOS), np.float32) / 127.5 - 1
    n /= np.linalg.norm(n, axis=2, keepdims=True) + 1e-6
    sun = np.array([math.sin(az) * math.cos(SUN_ALT), math.sin(SUN_ALT), -math.cos(az) * math.cos(SUN_ALT)], np.float32)
    ndl = np.clip(n @ sun, 0, 1) * sh
    c = np.asarray(Image.open(f"{ROOT}/data/tex/{i}_color.jpg").convert("RGB").resize(size, Image.LANCZOS), np.float32) / 255
    c = c ** 2.2 * 1.35
    light = ndl[..., None] * WARM * 1.7 + (ao * (0.55 + 0.45 * np.clip(n[..., 1], 0, 1)))[..., None] * COOL
    out = c * light
    out = out * (1 + out / 2.6) / (1 + out)                       # soft shoulder, so snow keeps its shape
    out = np.clip(out * 1.06, 0, 1) ** (1 / 2.2)
    im = Image.fromarray((out * 255).astype(np.uint8))
    os.makedirs(f"{ROOT}/data/land", exist_ok=True)
    im.save(f"{ROOT}/data/land/{i}.jpg", quality=74, progressive=True)
    s = im.copy(); s.thumbnail((SMALL, SMALL), Image.LANCZOS)
    s.save(f"{ROOT}/data/land/{i}-s.jpg", quality=72)
    g = GRID / max(w, h)
    small = Image.fromarray(metres.astype(np.float32), "F").resize((round(w * g), round(h * g)), Image.BICUBIC)
    np.clip(np.asarray(small), 0, 65535).astype("<u2").tofile(f"{ROOT}/data/land/{i}-s.bin")


if __name__ == "__main__":
    treks = json.load(open(f"{ROOT}/data/treks.json"))["treks"]
    man = json.load(open(f"{ROOT}/data/terrain/manifest.json"))
    only = sys.argv[1:]
    for t in treks:
        if only and t["id"] not in only: continue
        bake(t, man[t["id"]]); print(t["id"], flush=True)
