# Social Himalayan Stoics

*Unshaken, together.* The website of Social Himalayan Stoics, a community that brings Stoic philosophy and the steadiness of Himalayan life together.

**Live site: [mridhul1007.github.io/himalayan-treks-3d](https://mridhul1007.github.io/himalayan-treks-3d/)**, 66 Himalayan and world treks on an interactive 3D map. Every trail in plain text: [all trails](https://mridhul1007.github.io/himalayan-treks-3d/treks/).

## The design

The site is one day in the mountains. The home page opens before dawn, sunlight runs down the peak, the trail finder is a stack of painted ridges, prayer flags blow at dusk and it ends at a fire under stars. Opening a trail does the same: you set out at sunrise and read the packing list at night. `js/hours.js` holds the colours of every hour; `js/scenes.js` draws the flags, the fire and the mist. Lettering is Yatra One, drawn after India's hand-painted signs, with Kalam for handwritten notes (both SIL OFL).

- **The road.** The first screen is a road with one milestone per trail, lowest to highest. Sliding along it (swipe, drag, arrows, keyboard) makes the ground behind rise and fall into that trail's mountain. The cap colour is the difficulty: green easy, yellow moderate, orange hard, black expedition.
- **The finder.** All 66 trails filtered by name or village, month, days, place and difficulty, each with its height profile drawn to one common scale.
- **Six signs.** The six pillars as painted boards. Each links to the trails that teach it.
- **A trail** (`#everest`; older `?trek=everest` links still work). Words and mountain never share space: map beside the text on a computer, above it on a phone. The page's own scroll is the only clock: it moves a walker along the route, stop by stop. Dragging the height profile or pressing play scrolls the page for you. Each stop has its day, height, distance, what body and mind usually feel there (`data/feel.json`) and photos. At the end come the lesson, how to get there, permits and a packing list that remembers what you ticked.

## Before you go

Every trail ends with *Before you go* (and a *Before you go* section on its trail page): how to reach the trailhead, the permits it needs, and a gear bag with a packing list. They come from `data/plan.json`. Gear is not written per trail: four shared kits stack up (day hike, then teahouse/hut, camping, high pass above about 5,000 m), each adding items and dropping the ones it replaces, with a separate expedition kit for the 8,000 m summits. Each trail names its kit and adds a few items of its own (microspikes for winter snow, leech socks in the monsoon). Permit rules change often, so re-check them now and then and update the note's date.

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

66 trails, grouped by region.

**India**
- Uttarakhand: Kedarkantha, Roopkund, Valley of Flowers and Hemkund Sahib, Har Ki Dun, Brahmatal, Kuari Pass, Kedarnath, Tungnath and Chandrashila, Gaumukh and Tapovan, Pindari Glacier, Darma Valley, Dayara Bugyal
- Himachal Pradesh: Hampta Pass, Triund and Indrahar Pass, Bhrigu Lake, Beas Kund, Kheerganga, Prashar Lake, Chandratal Lake, Miyar Valley
- Kashmir and Ladakh: Kashmir Great Lakes, Tarsar Marsar, Markha Valley
- Sikkim and the Northeast: Goechala, Sandakphu and Phalut, Dzukou Valley
- Western Ghats: Netravati Peak, Tadiandamol, Kudremukh, Kumara Parvatha, Mullayanagiri
- Kerala and Tamil Nadu: Chembra Peak, Meesapulimala, Agasthyarkoodam
- Sahyadri (Maharashtra): Kalsubai, Harishchandragad

**Nepal**
- Annapurna region: Annapurna Base Camp, Annapurna I Summit, Annapurna Circuit, Ghorepani Poon Hill, Mardi Himal
- Everest region: Everest Base Camp, Everest Summit, Gokyo Lakes
- Mustang and Dolpo: Shey Phoksundo and Upper Dolpo, Upper Mustang
- Langtang and Manaslu: Langtang Valley, Manaslu Circuit

**Around the world**
- Bhutan: Druk Path
- Europe: Tour du Mont Blanc, Alta Via 1, GR20, Laugavegur Trail, West Highland Way, Walker's Haute Route
- Africa: Kilimanjaro
- South America: Inca Trail, Torres del Paine W Trek, Salkantay Trek, Santa Cruz Trek, Fitz Roy and Laguna Torre
- North America: Grand Canyon Rim to Rim, Half Dome, Wonderland Trail, Berg Lake Trail
- East Asia: Mount Fuji

## Room to grow

`python3 tools/site_size.py` prints the current numbers, and [docs/SCALING.md](docs/SCALING.md) has the projection and the plan for moving terrain to separate storage when it's needed.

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

- `index.html`, `css/site.css`: the page. `js/app.js` is the interface; `js/land.js` is the 3D ground (three.js, vendored in `vendor/three`, MIT).
- `data/treks.json`: all the content. Trek stats, intros, lessons, names in local script and waypoints. `data/index.json` is the small summary the home page loads, written by `python3 tools/build_index.py`.
- `data/terrain/*.bin`: baked heightmaps (uint16 metres, row-major, north to south), described by `data/terrain/manifest.json`.
- `data/trek/<id>.json`: the trail polylines traced over the terrain and the map detail snapped to it, fetched only when that trek is opened.
- `data/land/<id>.jpg`: the surface with sunlight, cast shadows and valley shade baked in by `tools/bake_light.py`, so phones draw it without lights, shadow maps or normal maps. The `-s` files are small versions for the road.
- `data/tex/`: the unlit colours and normals that `bake_light.py` reads. They are not deployed.
- `data/osm/<id>.json`: real map detail around each trek from [OpenStreetMap](https://www.openstreetmap.org/copyright): villages and hamlets, passes, viewpoints, camps, peaks, lake and glacier outlines, terraced fields and every mapped footpath, plus a short hand-curated list of gompas, temples and landmarks. `tools/fetch_osm.py` writes it; `tools/build_routes.py` snaps it to the terrain. Villages are drawn as house clusters, forests as instanced trees below the treeline, other footpaths as faint dashed lines; lakes, glaciers, fields and paths are also painted into the surface texture. Main routes follow the mapped OSM footpaths wherever they exist.

### Adding or changing a trek

1. Add it to `data/treks.json` with its `country`, `area` (the region it is grouped under), `biome` (`snow` line, `arid` 0..1, `sun` azimuth, optional `tree` line), `peaks` and `lesson`. Mark the stops that should get their own scroll card with `"landmark": true` and a `"text"`. `python3 tools/check_waypoints.py <id>` compares the waypoints with OpenStreetMap names nearby (`--apply` moves them to confident matches).
2. Re-bake terrain and trails (needs Python 3 with `numpy` and `Pillow`, and internet access to download tiles):
   ```sh
   python3 tools/bake_terrain.py <id>   # downloads AWS Terrain Tiles, writes data/terrain/ (no id: all treks)
   python3 tools/fetch_osm.py <id>      # OpenStreetMap detail for the bbox, writes data/osm/<id>.json
                                   # (needs: pip install duckdb==2.0.0 duckdb-extension-httpfs shapely)
   python3 tools/build_routes.py <id>   # snaps waypoints, traces trails, writes data/trek/<id>.json
   python3 tools/bake_textures.py <id>  # bakes data/tex/ (surface texture and normal map)
   python3 tools/bake_light.py <id>     # adds the sunlight, writes data/land/
   python3 tools/build_index.py         # refreshes the home page summary
   ```


## Data and accuracy

Map detail (villages, paths, lakes, glaciers, passes and peaks) is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL; it is read from the OSM-sourced layers of the [Overture Maps](https://overturemaps.org) open release on AWS. Elevation comes from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS (SRTM, ASTER and other sources). Waypoints are hand-placed, checked against OpenStreetMap names, and then snapped to terrain, and trails are traced as a least-cost path over the DEM, so routes are approximate and **not for navigation**. Summit routes are schematic.
