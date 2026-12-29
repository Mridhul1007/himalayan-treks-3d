#!/usr/bin/env python3
"""Find freely licensed photos of every landmark on a trek and write data/photos/<id>.json.

Photos come from Wikimedia Commons, where every file carries a free licence. For each
stop marked "landmark": true in data/treks.json the script asks Commons search for
bitmaps near the stop (nearcoord) that mention its name, then for anything shot close
to it, and keeps up to PER_STOP landscape-friendly photos that aren't maps, logos,
diagrams or people shots. Nothing is downloaded: the page loads the images from
Commons' own thumbnail server, and each one is shown with its author and licence and
a link back to its file page, as the licences ask.

Output, per trek:  { "<stop name>": [ { "f": file name, "p": "c/c3", "w": width,
                                        "a": author, "l": licence }, ... ], ... }
Stops with nothing good are left out, and the page shows no button for them.

Raw API answers are cached in .tilecache/photos/ (pass --refresh to ask again).
Usage: python3 tools/fetch_photos.py [trek ids...] [--refresh]
"""
import hashlib, html, json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://commons.wikimedia.org/w/api.php"
CACHE = os.path.join(ROOT, ".tilecache", "photos")
OUT = os.path.join(ROOT, "data", "photos")
UA = "trail-photo-fetch/1.0 (static site build script)"
PER_STOP = 6
MIN_W, MIN_H = 1000, 640
# file names that are almost never a picture of the place itself
SKIP = re.compile(r"\b(map|karte|carte|logo|diagram|chart|plan|sketch|svg|pdf|stamp|coin|flag|coat of arms|emblem|poster|"
                  r"ticket|permit|sign ?board|signboard|signpost|selfie|portrait|passport|document|screenshot|graph|"
                  r"profile|elevation|route|gpx|topo|satellite|landsat|sentinel|nasa|iss0|astronaut|mapillary|panorama|360|equirectangular)\b", re.I)
# space-station shots of the region, and species photos (iNaturalist uploads named "Genus species 123456789.jpg")
SPECIES = re.compile(r"^[A-Z][a-z]+ [a-z]+ (- .* - )?\d{6,}\.")
NOT_PLACE = re.compile(r"^ISS\d|View of Earth|windows xp|during climbing|selfie|^me at |myself|statue", re.I)
GENERIC = re.compile(r"^(camp \d|camp|base camp|high camp|summit|.* summit|.*\(.*\))$", re.I)


def get(params, refresh=False):
    params = {"action": "query", "format": "json", "formatversion": "2", **params}
    key = hashlib.sha1(json.dumps(params, sort_keys=True).encode()).hexdigest()[:20]
    path = os.path.join(CACHE, key + ".json")
    if os.path.exists(path) and not refresh:
        return json.load(open(path))
    url = API + "?" + urllib.parse.urlencode(params)
    for attempt in range(20):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40) as r:
                d = json.load(r)
            break
        except Exception as e:   # rate limited or a network hiccup: back off and try again
            asked = (getattr(e, "headers", None) or {}).get("Retry-After", "")
            wait = int(asked) + 2 if asked.isdigit() else min(120, 10 * 2 ** attempt)   # Commons says how long to wait
            print(f"    retry in {wait}s ({e})", file=sys.stderr)
            time.sleep(wait)
    else:
        raise SystemExit("Commons kept refusing; try again later")
    os.makedirs(CACHE, exist_ok=True)
    json.dump(d, open(path, "w"))
    time.sleep(2.0)   # one request every two seconds keeps inside Commons' limits
    return d


def search(q, refresh):
    d = get({"generator": "search", "gsrnamespace": 6, "gsrlimit": 40, "gsrsearch": q,
             "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata",
             "iiextmetadatafilter": "Artist|LicenseShortName|Categories"}, refresh)
    pages = (d.get("query") or {}).get("pages") or []
    return sorted(pages, key=lambda p: p.get("index", 0))


def plain(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s or ""))).strip()


def keep(p):
    ii = (p.get("imageinfo") or [None])[0]
    if not ii or ii.get("mime") != "image/jpeg":
        return None
    w, h = ii["width"], ii["height"]
    if w < MIN_W or h < MIN_H or h > w * 1.6 or w > h * 3.2:   # no tiny, very tall or panorama strips
        return None
    title = p["title"][5:]
    meta = ii.get("extmetadata") or {}
    cats = (meta.get("Categories") or {}).get("value", "")
    if SPECIES.search(title) or NOT_PLACE.search(title) or SKIP.search(title.rsplit(".", 1)[0].replace("_", " ")) or re.search(r"portrait|people of|selfie|maps of", cats, re.I):
        return None
    lic = plain((meta.get("LicenseShortName") or {}).get("value"))
    if not lic:
        return None
    m = re.search(r"/commons/([0-9a-f]/[0-9a-f]{2})/", ii["url"])
    if not m:
        return None
    author = plain((meta.get("Artist") or {}).get("value"))[:80] or "Unknown author"
    t, a = re.sub(r"[^a-z]", "", title.rsplit(".", 1)[0].lower()), re.sub(r"[^a-z]", "", author.lower())
    if len(a) > 3 and t.startswith(a) and len(t) < len(a) + 6:   # a file named after its uploader is usually a person shot
        return None
    return {"f": title, "p": m.group(1), "w": w, "a": author, "l": lic}


def stop_photos(name, lat, lon, trek_name, seen, refresh):
    out = []
    base = re.sub(r"\s*\(.*?\)", "", name).strip()
    queries = []
    if not GENERIC.match(name):
        queries.append(f'"{base}" filetype:bitmap nearcoord:15km,{lat},{lon}')
        queries.append(f"{base} filetype:bitmap nearcoord:30km,{lat},{lon}")
    queries.append(f"filetype:bitmap nearcoord:3km,{lat},{lon}")
    queries.append(f"{trek_name} filetype:bitmap nearcoord:8km,{lat},{lon}")
    for q in queries:
        for p in search(q, refresh):
            ph = keep(p)
            if ph and ph["f"] not in seen:
                seen.add(ph["f"]); out.append(ph)
                if len(out) >= PER_STOP:
                    return out
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    refresh = "--refresh" in sys.argv
    treks = json.load(open(os.path.join(ROOT, "data", "treks.json")))["treks"]
    os.makedirs(OUT, exist_ok=True)
    for t in treks:
        if args and t["id"] not in args:
            continue
        seen, res = set(), {}
        for s in t["segments"]:
            for p in s["points"]:
                if p.get("landmark") and p["name"] not in res:
                    ph = stop_photos(p["name"], p["lat"], p["lon"], t["name"], seen, refresh)
                    if ph:
                        res[p["name"]] = ph
        json.dump(res, open(os.path.join(OUT, t["id"] + ".json"), "w"), ensure_ascii=False, separators=(",", ":"))
        print(f'{t["id"]}: {sum(map(len, res.values()))} photos for {len(res)} stops')


if __name__ == "__main__":
    main()
