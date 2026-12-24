"""Write data/index.json: the few facts per trail that the home page needs (the road of milestones, the trail
list and its filters), so data/treks.json is fetched only when someone opens a trail. Re-run after changing a trek."""
import json
import re
from build_pages import ROOT, alt_m, group_of, level, season_months, stops

PILLARS = ["Weather and footsteps", "Slowly, slowly", "Carry only what matters", "The rope team", "Prayer flags fade", "Choose the cold morning"]
EXTRA_MONTHS = {"kedarkantha": {9, 10}}        # "also autumn"


def days(s):
    s = s.lower()
    if "half" in s:
        return 0.5, 0.5
    n = [float(x) for x in re.findall(r"\d+", s.split("(")[0])]
    k = 7 if "week" in s else 30 if "month" in s else 1
    return min(n) * k, max(n) * k


def main():
    treks = json.loads((ROOT / "data/treks.json").read_text())["treks"]
    man = json.loads((ROOT / "data/terrain/manifest.json").read_text())
    out = []
    for t in treks:
        i, m = t["id"], man[t["id"]]
        line = [p for r in json.loads((ROOT / f"data/trek/{i}.json").read_text())["routes"] for p in r["line"]]
        prof = [line[round(k * (len(line) - 1) / 59)][2] for k in range(60)]
        a, b = days(t["stats"]["duration"])
        months = season_months(t["stats"]["season"]) | EXTRA_MONTHS.get(i, set())
        g = 128 / max(m["w"], m["h"])
        top = max(line, key=lambda p: p[2])
        title = t["lesson"][0]
        out.append({"id": i, "name": t["name"], "local": t.get("local"), "place": t["area"] if group_of(t) == "India" or "," in t["country"] or " and " in t["country"] else t["country"], "area": t["area"], "group": group_of(t), "days": [a, b],
                    "alt": alt_m(t), "level": level(t), "months": sum(1 << k for k in months),
                    "pillar": PILLARS.index(title) if title in PILLARS else None,
                    "size": [m["widthKm"], m["heightKm"]], "grid": [round(m["w"] * g), round(m["h"] * g)],
                    "box": [round(m[k], 5) for k in ("west", "east", "north", "south")],
                    "top": [top[0], top[1]], "line": [[round(p[0], 4), round(p[1], 4)] for p in line[::max(1, len(line) // 90)]] + [[round(v, 4) for v in line[-1][:2]]],
                    "prof": prof, "stops": [p["name"] for p in stops(t)]})
    out.sort(key=lambda t: t["alt"])
    (ROOT / "data/index.json").write_text("[\n" + ",\n".join(json.dumps(t, ensure_ascii=False, separators=(",", ":")) for t in out) + "\n]\n")
    print(len(out), "trails")


if __name__ == "__main__":
    main()
