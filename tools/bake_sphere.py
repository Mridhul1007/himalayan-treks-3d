#!/usr/bin/env python3
"""Bake the texture for the sphere of trails: soft land, thin country borders, nothing else.

Borders are Natural Earth's 1:10m admin-0 countries, India point-of-view edition (public domain),
from github.com/nvkelso/natural-earth-vector. Countries with a trail are drawn a touch lighter.
Writes data/sphere.jpg, an equirectangular map (lon -180..180, lat 90..-90).

Usage: python3 tools/bake_sphere.py
"""
import json, os, urllib.request
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries_ind.geojson"
CACHE = os.path.join(ROOT, ".tilecache", "ne_10m_admin_0_countries_ind.geojson")
W, H, SS = 4096, 2048, 2
OCEAN, LAND, LAND_HI, BORDER, COAST = (17, 26, 46), (36, 50, 76), (50, 68, 100), (104, 126, 165), (122, 145, 186)
# country names in treks.json -> Natural Earth ADMIN names
ALIAS = {"France, Italy and Switzerland": ["France", "Italy", "Switzerland"], "Tanzania": ["United Republic of Tanzania"]}


def main():
    if not os.path.exists(CACHE):
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        urllib.request.urlretrieve(URL, CACHE)
    geo = json.load(open(CACHE))
    treks = json.load(open(os.path.join(ROOT, "data", "treks.json")))["treks"]
    hi = set()
    for t in treks:
        hi.update(ALIAS.get(t["country"], [t["country"]]))

    px = lambda lon, lat: ((lon + 180) / 360 * W * SS, (90 - lat) / 180 * H * SS)
    land = Image.new("RGB", (W * SS, H * SS), OCEAN); dl = ImageDraw.Draw(land)
    lines = Image.new("L", (W * SS, H * SS), 0); dn = ImageDraw.Draw(lines)
    found = set()
    for f in geo["features"]:
        p = f["properties"]; name = p.get("ADMIN") or p.get("NAME")
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        fill = LAND_HI if name in hi else LAND
        if name in hi:
            found.add(name)
        for poly in polys:
            for k, ring in enumerate(poly):
                pts = [px(lo, la) for lo, la in ring]
                if len(pts) > 2:
                    dl.polygon(pts, fill=OCEAN if k else fill)
                    dn.line(pts + [pts[0]], fill=255, width=SS)
    print("trail countries found:", sorted(found), "missing:", sorted(hi - found))
    img = land.resize((W, H), Image.LANCZOS)
    a = lines.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.4))
    border = Image.new("RGB", (W, H), BORDER)
    img = Image.composite(border, img, a.point(lambda v: int(v * 0.85)))
    img.save(os.path.join(ROOT, "data", "sphere.jpg"), quality=86, optimize=True, progressive=True)
    print("data/sphere.jpg", os.path.getsize(os.path.join(ROOT, "data", "sphere.jpg")) // 1024, "KB")


if __name__ == "__main__":
    main()
