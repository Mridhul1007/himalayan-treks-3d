# Social Himalayan Stoics

*Unshaken, together.* The website of Social Himalayan Stoics, a community that brings Stoic philosophy and the steadiness of Himalayan life together.

**Live site: [mridhul1007.github.io/himalayan-treks-3d](https://mridhul1007.github.io/himalayan-treks-3d/)**, 77 Himalayan and world treks on an interactive 3D map. Every trail in plain text: [all trails](https://mridhul1007.github.io/himalayan-treks-3d/treks/).

The page scrolls through:
1. **The brand**, over a 3D model of the Everest region.
2. **The core idea**: who we are.
3. **Six pillars**: what the mountain teaches.
4. **The trails**: the regions, with real painted mountains behind the list. Pointing at a region brings up its own landscape, and until then the view travels between a few of them; choosing one opens it in the picker.
5. **Trail picker**: search (trail names, regions, countries and every stop on a route) or filter by where (India, Nepal, around the world) and difficulty, then choose a region and a trail. While a filter is on, the region list starts with All regions, listing every match. Moving through either dropdown swaps the background to a silhouette of that trail's start, seen at dusk.
6. **The journey**: the chosen trek on 3D terrain from real elevation data. The camera flies camp to camp, the route draws itself in, and cards cascade in with each landmark and what the trail teaches. Each stop says which day of a usual itinerary you reach it and how far along the traced route it is ("Day 2 · 15 km from Lukla"), from the `day` on each landmark in `data/treks.json`; the map labels, the end card's stop list and the trail pages show the same. For the two expedition summits the days count the summit push from base camp. On a phone each note has a small Hide button (or swipe it sideways) to put the notes away and follow the route on the map alone, with a faint Show notes button to bring them back. Dragging sideways on the map turns the view around (and then up or down tilts it a little, toward the peaks or more overhead, never below the model), with every stop on the route still labelled, and Reset view straightens it. The + and − buttons above the altitude panel zoom in and out, as do a two-finger pinch, a trackpad pinch (or Ctrl and the wheel) and the + and − keys; plain scrolling still walks the trail, and the zoom is kept from stop to stop, until the trail's end opens on the whole route. Landmark cards with pictures carry a *View photos* button: the site fades back behind a dark veil and the photos fade in one by one, with thumbnails, arrows, keyboard and swipe to move between them, and each photo's author and licence. At the trail's end the camera rises over the whole route, and a card shows a static map of it with every stop numbered, plus a button to replay the walk.

## Before you go

Every trail has a *Plan the trip* card right after its overview (and a *Before you go* section on its trail page): the recommended acclimatisation, how to reach the trailhead, the permits it needs, and a gear bag with a packing list. They come from `data/plan.json`. Gear is not written per trail: four shared kits stack up (day hike, then teahouse/hut, camping, high pass above about 5,000 m), each adding items and dropping the ones it replaces, with a separate expedition kit for the 8,000 m summits. Each trail names its kit and adds a few items of its own (microspikes for winter snow, leech socks in the monsoon). Permit rules change often, so re-check them now and then and update the note's date.

Each trail's `acclim` in `data/plan.json` holds the recommended acclimatisation: `days` (the headline, such as "2 days on the trail"), a `note`, and `stops`, advice for particular landmarks by their exact name, shown on that stop's card and on the trail page. The shared altitude rule and its source are under `acclim` at the top of the file. When a stop's `day` changes in `data/treks.json`, check that the note still matches ("already in the days shown here").

## Landmark photos

`data/photos/<id>.json` lists up to six freely licensed photos for each landmark, picked from Wikimedia Commons by `python3 tools/fetch_photos.py [id ...]` (it searches near each stop for files that mention its name, then anything shot close by, and skips maps, logos, panoramas and people shots). Nothing is copied into the repo: the page loads each photo from Commons' own thumbnail server and shows its author, licence and a link to its file page, as the licences require. To drop a photo you don't like, delete its entry from the JSON; a stop with no entry shows no button. Commons rate-limits shared cloud IPs, so run the script from your own machine if it keeps backing off.

## Trail pages, links and previews

Besides the 3D page, every trail has a plain page at `treks/<id>/` (intro, stats, each stop, nearby trails) and `treks/` lists them all. These are what search engines index and what a shared link shows: each has its own title, description, structured data and a 1200×630 preview card (`assets/og/<id>.jpg`: the route on top-down terrain). `?trek=<id>` on the 3D page opens straight on that trail's journey, and the end card has a Share button.

They are built from `data/treks.json`, so re-run this after changing a trek:

```sh
FONT_SERIF=path/to/Fraunces.woff FONT_SANS=path/to/Inter.otf python3 tools/build_pages.py [id ...]
# --no-images skips the preview cards; SITE_URL=https://your.domain/ for a custom domain
```

It also writes `sitemap.xml`, `robots.txt`, `llms.txt` and the plain list of every trail in the 3D page's footer (between the `trails:start` and `trails:end` markers in `index.html`).

## Search engines and AI tools

- `index.html` has a keyword title and description, Open Graph and Twitter card tags, and JSON-LD for the organisation, the website and the 3D map as a `WebApplication`. Its footer lists every trail as a plain link, so a crawler that runs no JavaScript sees more than an empty canvas.
- `robots.txt` allows every crawler, and names the AI search and answer bots (OAI-SearchBot, GPTBot, PerplexityBot, ClaudeBot, Google-Extended and others) so it's clear they're welcome.
- `llms.txt` is a short Markdown summary of the site and every trail page, for AI tools.
- `sitemap.xml` lists the home page, the trail index, every list page and every trail page.

## Treks

77 trails, grouped by region.

**India**
- Uttarakhand: Kedarkantha, Roopkund, Valley of Flowers and Hemkund Sahib, Har Ki Dun, Brahmatal, Kuari Pass, Kedarnath, Tungnath and Chandrashila, Gaumukh and Tapovan, Pindari Glacier, Darma Valley, Dayara Bugyal, Ruinsara Valley, Sundardhunga Valley
- Himachal Pradesh: Hampta Pass, Triund and Indrahar Pass, Bhrigu Lake, Beas Kund, Kheerganga, Prashar Lake, Chandratal Lake, Miyar Valley, Pin Bhaba Valley, Tirthan Valley
- Kashmir and Ladakh: Kashmir Great Lakes, Tarsar Marsar, Markha Valley, Warwan Valley
- Sikkim and the Northeast: Goechala, Sandakphu and Phalut, Dzukou Valley, Zemu Valley and Green Lake
- Western Ghats: Netravati Peak, Tadiandamol, Kudremukh, Kumara Parvatha, Mullayanagiri
- Kerala and Tamil Nadu: Chembra Peak, Meesapulimala, Agasthyarkoodam
- Sahyadri (Maharashtra): Kalsubai, Harishchandragad

**Nepal**
- Annapurna region: Annapurna Base Camp, Annapurna I Summit, Annapurna Circuit, Ghorepani Poon Hill, Mardi Himal, Nar Phu Valley
- Everest region: Everest Base Camp, Everest Summit, Gokyo Lakes, Rolwaling Valley, Makalu Barun Valley
- Mustang and Dolpo: Shey Phoksundo and Upper Dolpo, Upper Mustang
- Langtang and Manaslu: Langtang Valley, Manaslu Circuit, Tsum Valley
- Humla: Limi Valley

**Around the world**
- Bhutan: Druk Path
- Europe: Tour du Mont Blanc, Alta Via 1, GR20, Laugavegur Trail, West Highland Way, Walker's Haute Route
- Africa: Kilimanjaro
- South America: Inca Trail, Torres del Paine W Trek, Salkantay Trek, Santa Cruz Trek, Fitz Roy and Laguna Torre
- North America: Grand Canyon Rim to Rim, Half Dome, Wonderland Trail, Berg Lake Trail
- East Asia: Mount Fuji

## Room to grow

About 1.5 MB per trail; the 1 GB GitHub Pages limit fits about 650 trails. `python3 tools/site_size.py` prints the current numbers, and [docs/SCALING.md](docs/SCALING.md) has the projection and the plan for moving terrain to separate storage when it's needed.

## Run it

It is a static site with no build step. Serve the folder with any static server:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk won't work, because the page fetches its data files.)

## Live site (GitHub Pages)

`.github/workflows/pages.yml` publishes the site on every push to `main`, at
https://mridhul1007.github.io/himalayan-treks-3d/

One-time setup: in the repo go to **Settings → Pages** and set **Source** to **GitHub Actions**. (GitHub Pages on a private repo needs a paid plan; on a free account, make the repo public first.)

## How it's built

- Phones and tablets: the page works in iOS Safari 15+ and Android Chrome. On touch devices with small screens it renders at a lower pixel ratio, with smaller shadows and fewer trees. The 3D canvas is sized to the largest viewport so the address bar sliding in and out doesn't resize it, and on a portrait phone the scene shifts to the part of the screen the text leaves clear. Notches and home indicators are respected through `env(safe-area-inset-*)`.

- `index.html`, `css/style.css`, `js/main.js`: the page. three.js (vendored in `vendor/three`, MIT) renders one terrain model per trek on a fixed `<canvas>`. Each story card is a camera keyframe; scroll position interpolates between them.
- `data/treks.json`: all the content. Trek stats, intros, and waypoints (name, lat/lon, altitude, description). Edit this to add or change treks.
- `data/terrain/*.bin`: baked heightmaps (uint16 metres, row-major, north to south), described by `data/terrain/manifest.json`.
- `data/trek/<id>.json`: the trail polylines traced over the terrain and the map detail snapped to it, fetched only when that trek is shown (so 54 treks don't slow the first load).
- `data/tex/<id>_color.jpg` and `_normal.jpg`: the surface texture (vegetation by altitude, snow, rock, glaciers, rivers from a flow-accumulation model, lakes) and a high-resolution normal map, baked from a 2048 px DEM.
- `data/osm/<id>.json`: real map detail around each trek from [OpenStreetMap](https://www.openstreetmap.org/copyright): villages and hamlets, passes, viewpoints, camps, peaks, lake and glacier outlines, terraced fields and every mapped footpath, plus a short hand-curated list of gompas, temples and landmarks. `tools/fetch_osm.py` writes it; `tools/build_routes.py` snaps it to the terrain. Villages are drawn as house clusters, forests as instanced trees below the treeline, other footpaths as faint dashed lines; lakes, glaciers, fields and paths are also painted into the surface texture. Main routes follow the mapped OSM footpaths wherever they exist.

### Adding or changing a trek

1. Add it to `data/treks.json` with its `country`, `area` (the region it is grouped under), `biome` (`snow` line, `arid` 0..1, `sun` azimuth, optional `tree` line), `peaks` and `lesson`. An optional `frame` (a list of `[lat, lon]` points) widens the map to take in something off the route, such as the peak a trail walks toward. Mark the stops that should get their own scroll card with `"landmark": true` and a `"text"`. `python3 tools/check_waypoints.py <id>` compares the waypoints with OpenStreetMap names nearby (`--apply` moves them to confident matches).
2. Re-bake terrain and trails (needs Python 3 with `numpy` and `Pillow`, and internet access to download tiles):
   ```sh
   python3 tools/bake_terrain.py <id>   # downloads AWS Terrain Tiles, writes data/terrain/ (no id: all treks)
   python3 tools/fetch_osm.py <id>      # OpenStreetMap detail for the bbox, writes data/osm/<id>.json
                                   # (needs: pip install duckdb==2.0.0 duckdb-extension-httpfs shapely)
   python3 tools/build_routes.py <id>   # snaps waypoints, traces trails, writes data/trek/<id>.json
   python3 tools/bake_textures.py <id>  # bakes data/tex/ (surface texture and normal map)
   python3 tools/bake_light.py <id>     # bakes data/land/ (the sunlit surface the page draws)
   ```


## Data and accuracy

Map detail (villages, paths, lakes, glaciers, passes and peaks) is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL; it is read from the OSM-sourced layers of the [Overture Maps](https://overturemaps.org) open release on AWS. Elevation comes from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS (SRTM, ASTER and other sources). Waypoints are hand-placed, checked against OpenStreetMap names, and then snapped to terrain, and trails are traced as a least-cost path over the DEM, so routes are approximate and **not for navigation**. Summit routes are schematic.
