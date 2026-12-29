#!/usr/bin/env python3
"""Build the crawlable side of the site from data/treks.json.

Writes, for search engines and link previews:
  treks/index.html          every trail, grouped by region
  treks/<id>/index.html     one plain page per trail: intro, stats, acclimatisation, getting there, permits, gear, stops, and a link into the 3D view
  assets/og/<id>.jpg        a 1200x630 link-preview card per trail (top-down terrain, the route, the name)
  sitemap.xml, robots.txt, llms.txt
  index.html                the plain list of every trail in the 3D page's footer, between its trails markers

The 3D page stays the main experience; these pages are how people find it from Google, WhatsApp or Reddit.

  python3 tools/build_pages.py                       # pages, sitemap and preview cards
  python3 tools/build_pages.py --no-images           # pages and sitemap only
  SITE_URL=https://example.com/ python3 tools/build_pages.py

Preview cards need Pillow and numpy. Set FONT_SERIF / FONT_SANS to font files (ttf, otf or woff) to use the
site's own fonts (Fraunces, Inter); otherwise DejaVu is used.
"""
import html
import json
import math
import os
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = os.environ.get("SITE_URL", "https://mridhul1007.github.io/himalayan-treks-3d/").rstrip("/") + "/"
BRAND = "Social Himalayan Stoics"
TAGLINE = "Unshaken, together"
# the six pillars and the one-word value each stands for
VALUES = {"Weather and footsteps": "Steadiness", "Slowly, slowly": "Patience", "Carry only what matters": "Simplicity",
          "The rope team": "Togetherness", "Prayer flags fade": "Clarity", "Choose the cold morning": "Courage"}
MARK = '<svg class="mark" viewBox="0 0 32 24" aria-hidden="true"><circle cx="22.5" cy="6" r="3.2" class="mark-sun"/><path d="M1 22 11.5 5.5l5.2 8.2 3.3-4.7L31 22Z" class="mark-hill"/><path d="m11.5 5.5-3 4.7 1.8-.6 1.2 1.4 1.4-1.6 1.6.9Z" class="mark-snow"/></svg>'
GROUPS = ["India", "Nepal", "Around the world"]
FONTS = "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300;9..144,500;9..144,700&family=Inter:wght@400;500;600&display=swap"

e = lambda s: html.escape(str(s), quote=True)


def lessons():
    """the one-pillar-per-trail lessons kept in js/main.js (LESSON), as {id: (title, text)}"""
    src = (ROOT / "js/main.js").read_text()
    block = re.search(r"const LESSON = \{(.*?)\n\};", src, re.S)
    out = {}
    if block:
        for m in re.finditer(r'^\s*(\w+):\s*\["(.*?)",\s*"(.*?)"\],?\s*$', block.group(1), re.M):
            out[m.group(1)] = (m.group(2), m.group(3))
    return out


def load_plan():
    """getting there, permits and the gear bag per trail (data/plan.json), or None"""
    f = ROOT / "data/plan.json"
    return json.loads(f.read_text()) if f.exists() else None


def gear_bag(P, kit):
    """the shared kits stack up to a trail's level, each adding items and dropping the ones it replaces
    (same rules as gearBag in js/main.js); the expedition kit stands alone"""
    levels = P["order"][: P["order"].index(kit) + 1] if kit in P["order"] else [kit]
    groups = {}
    for k in levels:
        K = P["kits"][k]
        for d in K.get("drop", []):
            for g in groups.values():
                if d in g:
                    g.remove(d)
        for g, items in K["groups"].items():
            groups.setdefault(g, []).extend(items)
    return {**P["kits"][kit], "groups": groups}


def plan_html(t, P):
    p = P and P["treks"].get(t["id"])
    if not p:
        return ""
    bag = gear_bag(P, p["kit"])
    lst = lambda name, items, cls="": f'<div class="{cls}"><h3>{e(name)}</h3><ul>{"".join(f"<li>{e(i)}</li>" for i in items)}</ul></div>'
    cols = (lst("For this trail", p["add"], "extra") if p["add"] else "") + "".join(lst(g, i) for g, i in bag["groups"].items())
    return f"""<h2>Before you go</h2>
  <dl class="plan">
    <div><dt>Getting there</dt><dd>{e(p['reach'])}</dd></div>
    <div><dt>Permits</dt><dd>{e(p['permits'])}</dd></div>
  </dl>
  <h3 class="gear-title">Gear bag <small>{e(bag['label'])} kit · {e(bag['pack'])} · {e(bag['weight'])}</small></h3>
  <div class="gear">{cols}</div>
  <p class="plan-note">{e(P['note'])}</p>"""


def acclim_of(t, P):
    """the trail's recommended acclimatisation (days, note, advice by stop name), or {}"""
    return ((P and P["treks"].get(t["id"])) or {}).get("acclim", {})


def acclim_html(t, P):
    a = acclim_of(t, P)
    if not a:
        return ""
    R = P["acclim"]
    return f"""<h2>Recommended acclimatisation</h2>
  <div class="acclim"><strong>{e(a['days'])}</strong><p>{e(a['note'])}</p></div>
  <p class="plan-note">{e(R['rule'])} <a href="{e(R['url'])}">{e(R['source'])}</a></p>"""


def group_of(t):
    return t["country"] if t["country"] in ("India", "Nepal") else "Around the world"


def route_km(t):
    """km along the traced route at each waypoint, by (segment, waypoint), measured as the 3D page does"""
    f = ROOT / f"data/trek/{t['id']}.json"
    if not f.exists():
        return {}
    out, off = {}, 0.0
    for si, R in enumerate(json.loads(f.read_text())["routes"]):
        line, cum = R["line"], [0.0]
        for a, b in zip(line, line[1:]):
            dx = (b[0] - a[0]) * 111.32 * math.cos(math.radians(a[1]))
            dy = (b[1] - a[1]) * 110.57
            cum.append(cum[-1] + math.sqrt(dx * dx + dy * dy + ((b[2] - a[2]) / 1000) ** 2))
        for wi, w in enumerate(R["waypoints"]):
            out[(si, wi)] = off + cum[w["i"]]
        off += cum[-1]
    return out


def stops(t):
    """landmarks in walking order, each place once"""
    seen, out = set(), []
    km = route_km(t)
    for si, s in enumerate(t["segments"]):
        for wi, p in enumerate(s["points"]):
            if p.get("landmark") and p["name"] not in seen:
                seen.add(p["name"])
                out.append({**p, "summit": s["type"] == "summit", "km": km.get((si, wi))})
    return out


def day_km(t, p):
    """'Day 3 · 24 km': the day of a usual itinerary a stop is reached, and how far along the trail it is"""
    parts = []
    if p.get("day"):
        parts.append(f"Day {p['day']}" + (f" of {t['dayOf']}" if t.get("dayOf") else ""))
    if p.get("km") is not None and p["km"] >= 0.05:
        k = p["km"]
        parts.append(f"{k:.1f}".removesuffix(".0") + " km" if k < 9.95 else f"{k:.0f} km")
    return " · ".join(parts)


def first_num(s):
    m = re.search(r"[\d,]+", s or "")
    return m.group(0) if m else ""


def trek_name(t, word="trek"):
    """The trail's name with "trek" added, unless the name already says what it is (Inca Trail, Salkantay Trek)."""
    n = t["name"]
    return n if n.lower().split()[-1] in ("trek", "trail", "way", "route") else f"{n} {word}"


def describe(t):
    st = t["stats"]
    d = f"{trek_name(t)} in {t['region']}: {t['subtitle'].rstrip('.')}. {st['duration']}, highest point {st['maxAlt'].split(' (')[0].split(' /')[0]}, best season {st['season']}."
    return d if len(d) <= 165 else d[:162].rsplit(" ", 1)[0] + "…"


def head(title, desc, url, image, extra="", R="../../"):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#3a7fd0" />
  <title>{e(title)}</title>
  <meta name="description" content="{e(desc)}" />
  <link rel="canonical" href="{e(url)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="{BRAND}" />
  <meta property="og:title" content="{e(title)}" />
  <meta property="og:description" content="{e(desc)}" />
  <meta property="og:url" content="{e(url)}" />
  <meta property="og:image" content="{e(image)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" href="{R}favicon.svg" type="image/svg+xml" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="{FONTS}" rel="stylesheet" />
  <link rel="stylesheet" href="{R}css/page.css" />
  <script data-goatcounter="https://himalayanstoics.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
{extra}</head>
"""


def topbar(R):
    return f"""<header class="bar"><a class="brand" href="{R}">{MARK}<span class="brand-text"><span class="brand-name">{BRAND}</span><span class="brand-tag">{TAGLINE}</span></span></a><nav><a href="{R}treks/">All trails</a><a href="{R}#idea">Philosophy</a></nav></header>"""


def footer(R):
    return f"""<footer class="foot">
  <p class="brand-big">{MARK}{BRAND}</p>
  <p class="brand-tag">{TAGLINE}</p>
  <p class="sign">The mountain doesn't hurry.</p>
  <ul class="values" aria-label="Our values">{"".join(f"<li>{v}</li>" for v in VALUES.values())}</ul>
  <p><a href="{R}">{BRAND}</a> · <a href="{R}treks/">All trails</a></p>
  <p class="fine">Routes, camps and altitudes are approximate and not for navigation. Terrain from the AWS Terrain Tiles open dataset; map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>
</footer>"""


def trek_page(t, L, by_area, has_img, P=None, cols=()):
    st = t["stats"]
    url = f"{SITE}treks/{t['id']}/"
    img = f"{SITE}assets/og/{t['id']}.jpg" if has_img else f"{SITE}assets/og.jpg"
    title = f"{trek_name(t, 'Trek')}: route, altitude and best season · {BRAND}"
    desc = describe(t)
    walk = f"../../?trek={t['id']}"
    ss = stops(t)
    les = t.get("lesson") or L.get(t["id"])
    ld = {
        "@context": "https://schema.org",
        "@type": "TouristTrip",
        "name": trek_name(t),
        "description": t["intro"],
        "url": url,
        "image": img,
        "touristType": "Trekkers",
        "provider": {"@type": "Organization", "name": BRAND, "url": SITE},
        "itinerary": {
            "@type": "ItemList",
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "item": {
                    "@type": "Place", "name": p["name"],
                    "geo": {"@type": "GeoCoordinates", "latitude": p["lat"], "longitude": p["lon"], "elevation": p["alt"]}}}
                for i, p in enumerate(ss)],
        },
    }
    crumbs = {
        "@context": "https://schema.org", "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Trails", "item": f"{SITE}treks/"},
            {"@type": "ListItem", "position": 2, "name": t["area"], "item": f"{SITE}treks/region/{slug(t['area'])}/" if any(p == f"region/{slug(t['area'])}" for p, *_ in cols) else f"{SITE}treks/#{slug(t['area'])}"},
            {"@type": "ListItem", "position": 3, "name": t["name"], "item": url},
        ],
    }
    extra = f'  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n  <script type="application/ld+json">{json.dumps(crumbs, ensure_ascii=False)}</script>\n'
    rest = acclim_of(t, P).get("stops", {})
    stop_html = "".join(
        f'<li class="{"summit" if p["summit"] else ""}"><h3>{e(p["name"])} <small>{int(p["alt"]):,} m</small></h3>{f'<p class="when">{e(day_km(t, p))}</p>' if day_km(t, p) else ""}<p>{e(p.get("text", ""))}</p>{f'<p class="acclim-stop"><b>Acclimatisation</b>{e(rest[p["name"]])}</p>' if p["name"] in rest else ""}</li>'
        for p in ss)
    seg_notes = "".join(f'<p class="note"><strong>{e(s["name"])}.</strong> {e(s["note"])}</p>' for s in t["segments"] if s.get("note"))
    near = [x for x in by_area[t["area"]] if x["id"] != t["id"]][:6]
    near_html = "".join(f'<li><a href="../{x["id"]}/"><strong>{e(x["name"])}</strong><small>{e(x["subtitle"])}</small></a></li>' for x in near)
    R = "../../"
    has_region = any(p == f"region/{slug(t['area'])}" for p, *_ in cols)
    area_href = f"{R}treks/region/{slug(t['area'])}/" if has_region else f"{R}treks/#{slug(t['area'])}"
    return head(title, desc, url, img, extra, R) + f"""<body style="--c:{e(t['accent'])}">
{topbar(R)}
<main class="page">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="{R}treks/">Trails</a> / <a href="{area_href}">{e(t['area'])}</a></nav>
  <p class="kicker">{e(t['region'])}</p>
  <h1>{e(t['name'])} trek</h1>
  <p class="sub">{e(t['subtitle'])}</p>
  <a class="hero-link" href="{walk}"><img src="{R}assets/og/{t['id']}.jpg" width="1200" height="630" alt="Top-down terrain map of the {e(t['name'])} route" /><span class="btn">Walk it in 3D</span></a>
  <p class="intro">{e(t['intro'])}</p>
  <dl class="stats">
    <div><dt>Duration</dt><dd>{e(st['duration'])}</dd></div>
    <div><dt>Difficulty</dt><dd>{e(st['difficulty'])}</dd></div>
    <div><dt>Highest point</dt><dd>{e(st['maxAlt'])}</dd></div>
    <div><dt>Distance</dt><dd>{e(st['distance'])}</dd></div>
    <div><dt>Best season</dt><dd>{e(st['season'])}</dd></div>
  </dl>
  {f'<aside class="lesson"><span>What this trail teaches{f" · <b>{VALUES[les[0]]}</b>" if les[0] in VALUES else ""}</span><strong>{e(les[0])}</strong><p>{e(les[1])}</p></aside>' if les else ''}
  {acclim_html(t, P)}
  {plan_html(t, P)}
  <h2>The route, stop by stop</h2>
  <ol class="stops">{stop_html}</ol>
  {seg_notes}
  <p class="cta"><a class="btn" href="{walk}">Walk the {e(t['name'])} route in 3D</a></p>
  {f'<h2>More trails in {e(t["area"])}</h2><ul class="near">{near_html}</ul>' if near else ''}
  {browse_html(cols, R, only={p for p, *_, ts in cols if t in ts}) if cols else ''}
</main>
{footer(R)}
</body>
</html>
"""


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def index_page(treks, by_area, cols=()):
    url = f"{SITE}treks/"
    title = f"{len(treks)} treks of India, Nepal and beyond, in 3D · {BRAND}"
    desc = f"Kedarkantha, Hampta Pass, Kashmir Great Lakes, Everest Base Camp, Annapurna and {len(treks) - 5} more treks: routes, altitudes, seasons and a 3D fly-through of each."
    ld = {"@context": "https://schema.org", "@type": "ItemList", "name": "Trails",
          "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{SITE}treks/{t['id']}/", "name": t["name"]} for i, t in enumerate(treks)]}
    body = ""
    for g in GROUPS:
        body += f"<h2>{g}</h2>"
        for area, ts in by_area.items():
            if group_of(ts[0]) != g:
                continue
            body += f'<section id="{slug(area)}"><h3>{e(area)}</h3><ul class="trek-list">' + "".join(
                f'<li><a href="{t["id"]}/"><strong>{e(t["name"])}</strong><small>{e(t["subtitle"])}</small>'
                f'<span>{e(t["stats"]["duration"])} · {e(t["stats"]["maxAlt"].split(" (")[0].split(" /")[0])} · {e(t["stats"]["difficulty"])}</span></a></li>'
                for t in ts) + "</ul></section>"
    R = "../"
    return head(title, desc, url, f"{SITE}assets/og.jpg", f'  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n', R) + f"""<body>
{topbar(R)}
<main class="page">
  <p class="kicker">The trails</p>
  <h1>{len(treks)} trails, one practice</h1>
  <p class="intro">From the shola grasslands of the Western Ghats to the Khumbu, and a few further afield. Open any trail for its route, stops and best season, then walk it on 3D terrain built from real elevation data.</p>
  {browse_html(cols, R) if cols else ''}
  {body}
</main>
{footer(R)}
</body>
</html>
"""


# ------------------------------------------------------------------ collections: pages for the way people search
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
MON = {m[:3].lower(): i for i, m in enumerate(MONTHS)}


def season_months(season):
    """months a trail is in season, from text like "Mar to May, Oct to Nov" or "Year round" (0 = January)"""
    s = season.lower()
    if "year round" in s:
        return set(range(12))
    out = set()
    for a, b in re.findall(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+to\s+(?:early |mid |late )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", s):
        i, j = MON[a], MON[b]
        while True:
            out.add(i)
            if i == j:
                break
            i = (i + 1) % 12
    if not out:
        out = {MON[m] for m in re.findall(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", s)}
    return out


def level(t):
    d = t["stats"]["difficulty"].lower()
    if d.startswith("extreme"):
        return "expedition"
    if d.startswith("easy"):
        return "easy"
    if d.startswith("hard") or d.startswith("moderate to hard"):
        return "hard"
    return "moderate"


def alt_m(t):
    n = first_num(t["stats"]["maxAlt"]).replace(",", "")
    return int(n) if n else 0


def collections(treks, by_area):
    """(path, h1, title, description, intro, trails) for every list page worth having"""
    treks_ = [t for t in treks if level(t) != "expedition"]   # 8,000 m climbs are not treks to plan from a list
    out = []
    for i, m in enumerate(MONTHS):
        ts = [t for t in treks_ if i in season_months(t["stats"]["season"])]
        if len(ts) < 3:
            continue
        india = sum(group_of(t) == "India" for t in ts)
        out.append((f"month/{m.lower()}", f"Best treks in {m}",
                    f"Best treks in {m}: {len(ts)} trails in India, Nepal and beyond",
                    f"{len(ts)} treks that are in season in {m}, {india} of them in India, with altitude, duration, difficulty and a 3D view of every route.",
                    f"These {len(ts)} trails are in season in {m}. Each one has its route, stops, permits and gear, and you can walk it on 3D terrain before you go.", ts))
    for area, ts in by_area.items():
        ts = [t for t in ts if level(t) != "expedition"]
        if len(ts) < 2:
            continue
        out.append((f"region/{slug(area)}", f"Treks in {area}",
                    f"Treks in {area}: {len(ts)} trails with routes, altitude and best season",
                    f"The best treks in {area}: " + ", ".join(t["name"] for t in ts[:5]) + (" and more" if len(ts) > 5 else "") + ". Routes, altitudes, seasons and 3D fly-throughs.",
                    f"{len(ts)} trails in {area}, from the easiest to the hardest. Open any of them for the route stop by stop, how to get there and the permits you need.", ts))
    for key, h1, intro in (
            ("easy", "Easy treks for beginners", "Good first treks: short days, modest altitude and well-used trails. Fitness still helps, and so does a slow pace."),
            ("moderate", "Moderate treks", "Treks for people with a trail or two behind them: longer days, higher camps and the odd steep pass."),
            ("hard", "Hard and high-altitude treks", "Long, high and remote: these need fitness, acclimatisation days and good judgement about when to turn back.")):
        ts = [t for t in treks_ if level(t) == key]
        out.append((f"level/{key}", h1, f"{h1}: {len(ts)} trails in India, Nepal and beyond",
                    f"{len(ts)} {h1.lower()} with route maps, altitude, best season and a 3D view of each.", intro, ts))
    snow = [t for t in treks_ if "snow" in t["stats"]["season"].lower()]
    out.append(("snow", "Snow treks for winter", f"Snow treks for winter: {len(snow)} trails in India",
                f"{len(snow)} winter snow treks such as " + ", ".join(t["name"] for t in snow[:4]) + ", with best months, altitude and difficulty.",
                "Trails that are walked in snow between December and March. Expect cold nights, short days and the clearest views of the year.", snow))
    mon = [t for t in treks_ if group_of(t) in ("India", "Nepal") and {6, 7} <= season_months(t["stats"]["season"])]
    out.append(("monsoon", "Monsoon treks in India and Nepal", f"Monsoon treks in India and Nepal: {len(mon)} trails for July and August",
                f"{len(mon)} treks that are at their best in July and August, including rain-shadow valleys and monsoon meadows.",
                "Most of the Himalaya is wet in July and August, but these trails are in season then: rain-shadow valleys beyond the main range, meadows that only bloom in the monsoon, and Western Ghats peaks at their greenest. Check landslide and road news before you go.", mon))
    return out


def collection_page(path, h1, title, desc, intro, ts, all_cols):
    R = "../../../" if "/" in path else "../../"
    url = f"{SITE}treks/{path}/"
    ld = {"@context": "https://schema.org", "@type": "ItemList", "name": h1,
          "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": f"{SITE}treks/{t['id']}/", "name": t["name"]} for i, t in enumerate(ts)]}
    rows = "".join(
        f'<li><a href="{R}treks/{t["id"]}/"><strong>{e(t["name"])}</strong><small>{e(t["region"])} · {e(t["subtitle"])}</small>'
        f'<span>{e(t["stats"]["duration"])} · {e(t["stats"]["maxAlt"].split(" (")[0].split(" /")[0])} · {e(t["stats"]["difficulty"])} · {e(t["stats"]["season"])}</span></a></li>'
        for t in ts)
    return head(f"{title} · {BRAND}", desc, url, f"{SITE}assets/og.jpg", f'  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n', R) + f"""<body>
{topbar(R)}
<main class="page">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="{R}treks/">Trails</a></nav>
  <p class="kicker">Trails</p>
  <h1>{e(h1)}</h1>
  <p class="intro">{e(intro)}</p>
  <ul class="trek-list">{rows}</ul>
  {browse_html(all_cols, R)}
</main>
{footer(R)}
</body>
</html>
"""


def browse_html(cols, R, only=None):
    """links to the list pages, grouped: by month, by region, by level"""
    groups = [("By month", "month/"), ("By region", "region/"), ("By difficulty and season", "")]
    html_ = "<h2>Find a trail</h2>" if only is None else "<h2>Find similar trails</h2>"
    for name, pre in groups:
        links = [(p, h) for p, h, *_ in cols if (p.startswith(pre) if pre else not (p.startswith("month/") or p.startswith("region/"))) and (only is None or p in only)]
        if links:
            html_ += f'<h3>{name}</h3><ul class="chips">' + "".join(f'<li><a href="{R}treks/{p}/">{e(h)}</a></li>' for p, h in links) + "</ul>"
    return html_


# ------------------------------------------------------------------ preview cards
def font(env, fallback, size):
    from PIL import ImageFont
    for f in (os.environ.get(env), fallback):
        if f and Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default(size)


def card_image(t, out):
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
    W, H = 1200, 630
    man = json.loads((ROOT / "data/terrain/manifest.json").read_text())[t["id"]]
    tex = Image.open(ROOT / f"data/tex/{t['id']}_color.jpg").convert("RGB")
    nrm = Image.open(ROOT / f"data/tex/{t['id']}_normal.jpg").convert("RGB").resize(tex.size)
    # light the flat texture with its normal map, from the north-west, so the relief reads
    n = np.asarray(nrm, dtype=np.float32) / 127.5 - 1
    lx, ly, lz = -0.55, 0.55, 0.63
    shade = np.clip(n[..., 0] * lx + n[..., 1] * ly + n[..., 2] * lz, 0, 1)
    base = np.asarray(tex, dtype=np.float32) * (0.35 + 0.85 * shade[..., None])
    tex = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    tw, th = tex.size
    X = lambda lon: (lon - man["west"]) / (man["east"] - man["west"]) * tw
    Y = lambda lat: (man["north"] - lat) / (man["north"] - man["south"]) * th
    routes = json.loads((ROOT / f"data/trek/{t['id']}.json").read_text())["routes"]
    pts = [(X(p[0]), Y(p[1])) for r in routes for p in r["line"]]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    # the map takes the right of the card; the words sit on the dark panel to its left
    PX, PW, PAD = 470, W - 470, 46
    span_x, span_y = max(max(xs) - min(xs), 1), max(max(ys) - min(ys), 1)
    scale = min((PW - PAD * 2) / span_x, (H - PAD * 2) / span_y, 6.0)
    scale = max(scale, (H) / th * 0.6)        # never so small the texture is a postage stamp
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    ox, oy = PX + PW / 2 - cx * scale, H / 2 - cy * scale
    img = Image.new("RGB", (W, H), (10, 18, 32))
    big = tex.resize((max(1, round(tw * scale)), max(1, round(th * scale))), Image.LANCZOS)
    feather = Image.new("L", big.size, 0)
    f = 60
    ImageDraw.Draw(feather).rectangle((f // 2, f // 2, big.size[0] - f // 2, big.size[1] - f // 2), fill=255)
    img.paste(big, (round(ox), round(oy)), feather.filter(ImageFilter.GaussianBlur(f / 3)))
    # fade the map into the panel, and a little at the texture's own edges
    arr = np.asarray(img, dtype=np.float32)
    xx = np.arange(W, dtype=np.float32)
    a = np.clip((PX + 170 - xx) / 260, 0, 1)[None, :, None] * 0.97
    arr = arr * (1 - a) + np.array([10, 18, 32], dtype=np.float32) * a
    img = Image.fromarray(arr.astype(np.uint8))
    d = ImageDraw.Draw(img)
    acc = t["accent"]
    for r in routes:
        line = [(X(p[0]) * scale + ox, Y(p[1]) * scale + oy) for p in r["line"]]
        glow = Image.new("L", (W, H), 0)
        ImageDraw.Draw(glow).line(line, fill=255, width=14, joint="curve")
        img.paste(Image.new("RGB", (W, H), (10, 18, 32)), (0, 0), glow.filter(ImageFilter.GaussianBlur(5)).point(lambda v: v * 0.55))
        d = ImageDraw.Draw(img)
        d.line(line, fill=acc, width=5, joint="curve")
    for i, p in enumerate(s for s in stops(t) if not s["summit"]):
        x, y = X(p["lon"]) * scale + ox, Y(p["lat"]) * scale + oy
        d.ellipse((x - 7, y - 7, x + 7, y + 7), fill="#0a1220", outline=acc, width=3)
    serif = lambda s: font("FONT_SERIF", "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", s)
    sans = lambda s: font("FONT_SANS", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", s)
    rs = 21
    while sans(rs).getlength(t["region"].upper()) > 400 and rs > 13:
        rs -= 1
    d.text((64, 62), t["region"].upper(), font=sans(rs), fill=acc)
    def wrap(size):
        lines, cur = [], ""
        for w in t["name"].split():
            if serif(size).getlength((cur + " " + w).strip()) > 440 and cur:
                lines.append(cur); cur = w
            else:
                cur = (cur + " " + w).strip()
        return lines + [cur]
    size = 76
    while size > 42 and (len(wrap(size)) > 2 or max(serif(size).getlength(w) for w in wrap(size)) > 440):
        size -= 2
    lines = wrap(size)
    y = 104
    for ln in lines[:3]:
        d.text((60, y), ln, font=serif(size), fill="#eef2f7"); y += int(size * 1.12)
    st = t["stats"]
    y += 14
    for k, v in (("Highest", st["maxAlt"].split(" (")[0].split(" /")[0]), ("Duration", st["duration"].split(" (")[0]), ("Season", st["season"])):
        d.text((64, y), k.upper(), font=sans(15), fill="#a9b6c8")
        vs = 23
        while sans(vs).getlength(v) > 300 and vs > 15:
            vs -= 1
        d.text((165, y - 4), v, font=sans(vs), fill="#eef2f7"); y += 40
    d.text((64, H - 70), BRAND, font=serif(28), fill="#eef2f7")
    d.text((64, H - 36), "Walk it in 3D", font=sans(19), fill=acc)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, quality=84, optimize=False, progressive=True)


# crawlers named in robots.txt: search engines and the AI search and answer bots, all welcome
BOTS = ["OAI-SearchBot", "ChatGPT-User", "GPTBot", "PerplexityBot", "ClaudeBot", "Claude-SearchBot", "Claude-User",
        "Google-Extended", "Googlebot", "Bingbot", "Applebot", "Applebot-Extended"]


def robots_txt():
    named = "".join(f"User-agent: {b}\n" for b in BOTS)
    return f"User-agent: *\nAllow: /\n\n{named}Allow: /\n\nSitemap: {SITE}sitemap.xml\n"


def home_trails(treks, by_area):
    """every trail as plain links on the 3D page, so a crawler that runs no JavaScript still sees what the site holds"""
    rows = "".join(f'\n        <p><strong>{e(area)}</strong> ' + " · ".join(f'<a href="treks/{t["id"]}/">{e(t["name"])}</a>' for t in ts) + "</p>"
                   for g in GROUPS for area, ts in by_area.items() if group_of(ts[0]) == g)
    return (f'\n      <nav class="all-trails" aria-labelledby="all-trails-h">\n        <h2 id="all-trails-h">{len(treks)} Himalayan and world treks, mapped in 3D</h2>'
            f'{rows}\n      </nav>\n      ')


def llms_txt(treks, by_area, cols, P=None):
    out = [f"# {BRAND}: Himalayan treks in 3D", "",
           f"> {BRAND} is a community joining Stoic philosophy with Himalayan mountain life. Its website shows {len(treks)} treks "
           "of India, Nepal and around the world as interactive 3D maps built from real elevation data: pick a trail and the camera "
           "flies its route camp to camp, with each stop's altitude, trek day and distance, the best season, recommended acclimatisation, permits and a packing list.", "",
           "The 3D page needs JavaScript and WebGL. Every trail also has a plain HTML page with the same facts, listed below; those are the "
           "pages to read and cite. Routes and camps are approximate and not for navigation.", "",
           "## Main pages", "",
           f"- [3D trek map]({SITE}): the community's idea, its six values, the mountains of every region, and the 3D trail picker",
           f"- [All {len(treks)} trails]({SITE}treks/): every trail grouped by region, with duration, highest point and difficulty",
           f"- [Open a trail in 3D]({SITE}?trek=everest): add ?trek=<id> to the home page to open a trail's 3D journey directly", "",
           "## Trails", ""]
    for g in GROUPS:
        for area, ts in by_area.items():
            if group_of(ts[0]) != g:
                continue
            for t in ts:
                st = t["stats"]
                out.append(f'- [{t["name"]}]({SITE}treks/{t["id"]}/): {t["subtitle"]}. {area}, {t["country"]}; '
                           f'{st["duration"]}, up to {st["maxAlt"]}, {st["difficulty"].lower()}; season {st["season"]}'
                           + (f'; acclimatisation: {acclim_of(t, P)["days"].lower()}' if acclim_of(t, P) else ""))
    out += ["", "## Lists by month, region and level", ""]
    out += [f"- [{h1}]({SITE}treks/{path}/)" for path, h1, *_ in cols]
    out += ["", "## Optional", "",
            "- Terrain: AWS Terrain Tiles open dataset (SRTM, ASTER and others), shown with 1.3x vertical exaggeration",
            "- Map data: © OpenStreetMap contributors", ""]
    return "\n".join(out)


def main():
    images = "--no-images" not in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    treks = json.loads((ROOT / "data/treks.json").read_text())["treks"]
    L = lessons()
    P = load_plan()
    by_area = {}
    for t in treks:
        by_area.setdefault(t["area"], []).append(t)
    cols = collections(treks, by_area)
    for path, h1, title, desc, intro, ts in cols:
        page = ROOT / f"treks/{path}/index.html"
        page.parent.mkdir(parents=True, exist_ok=True)
        page.write_text(collection_page(path, h1, title, desc, intro, ts, cols))
    for t in treks:
        img = ROOT / f"assets/og/{t['id']}.jpg"
        if images and (not only or t["id"] in only):
            card_image(t, img)
        page = ROOT / f"treks/{t['id']}/index.html"
        page.parent.mkdir(parents=True, exist_ok=True)
        page.write_text(trek_page(t, L, by_area, img.exists(), P, cols))
    (ROOT / "treks/index.html").write_text(index_page(treks, by_area, cols))
    today = date.today().isoformat()
    urls = [SITE, f"{SITE}treks/"] + [f"{SITE}treks/{p}/" for p, *_ in cols] + [f"{SITE}treks/{t['id']}/" for t in treks]
    (ROOT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + "".join(f"  <url><loc>{u}</loc><lastmod>{today}</lastmod></url>\n" for u in urls) + "</urlset>\n")
    (ROOT / "robots.txt").write_text(robots_txt())
    (ROOT / "llms.txt").write_text(llms_txt(treks, by_area, cols, P))
    home = ROOT / "index.html"
    h = home.read_text()
    a, b = "<!-- trails:start -->", "<!-- trails:end -->"
    if a in h and b in h:
        home.write_text(h[:h.index(a) + len(a)] + home_trails(treks, by_area) + h[h.index(b):])
    print(f"{len(treks)} trail pages, {len(cols)} list pages, trail index, sitemap ({len(urls)} urls), robots.txt, llms.txt, home trail list" + (", preview cards" if images else ""))


if __name__ == "__main__":
    main()
