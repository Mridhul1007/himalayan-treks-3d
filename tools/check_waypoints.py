#!/usr/bin/env python3
"""Check trek waypoints against OpenStreetMap names nearby (via the Overture copy used by fetch_osm.py).

For every waypoint, looks for a mapped place, peak, pass, lake, camp or point of interest with a
matching name within 15 km and prints how far away it is. Use it to correct hand-entered
coordinates. Usage: python3 tools/check_waypoints.py [trek ids...] [--apply]
  --apply moves waypoints to a confident match (same name, 0.3 to 15 km away), except the
  pairs in SKIP (false friends such as a lake matching a peak of the same name), and shifts
  unmatched waypoints by the average move of their moved neighbours.
"""
import difflib, json, math, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_osm import connect, S3, ROOT  # noqa: E402

STOP = r"\b(lake|tal|tso|tsho|peak|top|camp|campsite|base|village|viewpoint|view point|temple|mandir|gompa|monastery|pass|la|gate|summit|station|refugio|campamento|mirador|the|of|hill|kund|sar|glacier|trailhead)\b"


SKIP = {("bhrigu", "Bhrigu Lake"), ("mustang", "Ghami"), ("brahmatal", "Brahmatal"), ("brahmatal", "Brahmatal Top"),
        ("brahmatal", "Lohajung"), ("chembra", "Chembra trailhead"), ("dzukou", "Viswema trailhead"),
        ("mardi", "Mardi Himal Base Camp"), ("kilimanjaro", "Barranco Camp"), ("fuji", "7th Station"), ("fuji", "8th Station"),
        ("wtrek", "Refugio Grey"), ("wtrek", "Paine Grande"), ("inca", "Km 82"), ("inca", "Llactapata"),
        ("goechala", "Goechala Viewpoint"), ("dayara", "Bakaria Top"),
        ("altavia1", "Rifugio Biella"), ("salkantay", "Humantay Lake"), ("fitzroy", "Mirador del Torre"), ("rim2rim", "Colorado River"),
        ("wonderland", "Carbon Glacier"), ("berglake", "Berg Lake Trailhead"), ("berglake", "Robson Pass")}
CACHE = os.path.join(ROOT, ".tilecache", "osm")


def norm(s):
    s = re.sub(r"[^a-z ]", " ", (s or "").lower())
    return re.sub(r"\s+", " ", re.sub(STOP, " ", s)).strip()


def main(args):
    apply = "--apply" in args; ids = [a for a in args if not a.startswith("--")]
    path = os.path.join(ROOT, "data", "treks.json"); data = json.load(open(path))
    c = None; changed = 0
    for t in data["treks"]:
        if ids and t["id"] not in ids:
            continue
        pts = [p for s in t["segments"] for p in s["points"]]
        la = [p["lat"] for p in pts]; lo = [p["lon"] for p in pts]
        pad = 0.15
        b = f"bbox.xmax >= {min(lo)-pad} and bbox.xmin <= {max(lo)+pad} and bbox.ymax >= {min(la)-pad} and bbox.ymin <= {max(la)+pad}"
        cf = os.path.join(CACHE, f"names_{t['id']}.json")
        if os.path.exists(cf):
            cand = json.load(open(cf))
        else:
            c = c or connect(); cand = []
        for th, ty, extra in ([] if os.path.exists(cf) else (("divisions", "division", ""), ("base", "land", ""), ("base", "water", ""), ("base", "infrastructure", ""), ("places", "place", ""))):
            q = (f"select names.primary, names.common['en'], (bbox.xmin+bbox.xmax)/2, (bbox.ymin+bbox.ymax)/2 "
                 f"from read_parquet('{S3}theme={th}/type={ty}/*') where {b} and names.primary is not null")
            cand += [list(r) for r in c.sql(q).fetchall()]
        os.makedirs(CACHE, exist_ok=True); json.dump(cand, open(cf, "w"))
        print(f"\n{t['id']}  ({len(cand)} named features)")
        moved = {}
        for p in pts:
            n = norm(p["name"]) or p["name"].lower()
            best = None
            for pr, en, x, y in cand:
                for nm in (en, pr):
                    if not nm:
                        continue
                    m = norm(nm) or nm.lower()
                    r = difflib.SequenceMatcher(None, n, m).ratio()
                    if n and (n == m or (len(n) > 4 and (n in m.split() or m == n))):
                        r = max(r, 0.97)
                    dkm = math.hypot((y - p["lat"]) * 110.6, (x - p["lon"]) * 111.3 * math.cos(math.radians(p["lat"])))
                    if r >= 0.84 and dkm < 15:
                        score = r - dkm / 100
                        if not best or score > best[0]:
                            best = (score, r, dkm, nm, y, x)
            if best:
                flag = "  <-- move" if 0.3 < best[2] < 15 and best[1] >= 0.97 and (t["id"], p["name"]) not in SKIP else ""
                print(f"  {p['name'][:28]:28s} ~ {best[3][:30]:30s} r={best[1]:.2f} {best[2]:5.1f} km{flag}")
                if flag and apply:
                    moved[id(p)] = (best[4] - p["lat"], best[5] - p["lon"])
                    p["lat"], p["lon"] = round(best[4], 4), round(best[5], 4); changed += 1
                elif best[2] <= 0.3 or (best[1] >= 0.97 and best[2] < 15 and (t["id"], p["name"]) not in SKIP):
                    moved[id(p)] = (0.0, 0.0)
            else:
                print(f"  {p['name'][:28]:28s}   (no match)")
        if apply:  # unmatched waypoints follow their neighbours
            for s_ in t["segments"]:
                ps = s_["points"]
                for i, p in enumerate(ps):
                    if id(p) in moved:
                        continue
                    near = [moved[id(q)] for q in (ps[i - 1] if i else None, ps[i + 1] if i + 1 < len(ps) else None) if q is not None and id(q) in moved]
                    if near:
                        dl = sum(d[0] for d in near) / len(near); dn = sum(d[1] for d in near) / len(near)
                        p["lat"], p["lon"] = round(p["lat"] + dl, 4), round(p["lon"] + dn, 4)
                        print(f"  {p['name'][:28]:28s}   shifted with neighbours by {math.hypot(dl * 110.6, dn * 111.3):.1f} km")
    if apply:
        json.dump(data, open(path, "w"), indent=1, ensure_ascii=False); print("moved", changed)


if __name__ == "__main__":
    main(sys.argv[1:])
