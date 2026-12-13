# Social Himalayan Stoics

*Unshaken, together.* The website of Social Himalayan Stoics, a community that brings Stoic philosophy and the steadiness of Himalayan life together.

The page scrolls through:
1. **The brand**, over a 3D model of the Everest region.
2. **The core idea**: who we are.
3. **Six pillars**: what the mountain teaches.
4. **Trail picker**: choose a country, then a trail. Moving through either dropdown swaps the background to a silhouette of that trail's start, seen at dusk.
5. **The journey**: the chosen trek on 3D terrain from real elevation data. The camera flies camp to camp, the route draws itself in, and cards cascade in with each landmark and what the trail teaches.

## Treks

**Nepal**
- Annapurna Base Camp, plus the Annapurna I (8,091 m) summit route from North Base Camp
- Everest Base Camp and Kala Patthar, plus the South Col route to the summit (8,849 m)
- Shey Phoksundo Lake and the Upper Dolpo circuit (Kang La, Shey Gompa, Saldang, Dho Tarap)

**India**
- Kedarkantha
- Hampta Pass
- Roopkund
- Valley of Flowers and Hemkund Sahib
- Kashmir Great Lakes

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

- `index.html`, `css/style.css`, `js/main.js`: the page. three.js (vendored in `vendor/three`, MIT) renders one terrain model per trek on a fixed `<canvas>`. Each story card is a camera keyframe; scroll position interpolates between them.
- `data/treks.json`: all the content. Trek stats, intros, and waypoints (name, lat/lon, altitude, description). Edit this to add or change treks.
- `data/terrain/*.bin`: baked heightmaps (uint16 metres, row-major, north to south), described by `data/terrain/manifest.json`.
- `data/routes.json`: trail polylines traced over the terrain.
- `data/tex/<id>_color.jpg` and `_normal.jpg`: the surface texture (vegetation by altitude, snow, rock, glaciers, rivers from a flow-accumulation model, lakes) and a high-resolution normal map, baked from a 2048 px DEM.
- `data/details.json`: real map detail around each trek from [OpenStreetMap](https://www.openstreetmap.org/copyright): villages and hamlets, passes, viewpoints, camps, peaks, lake and glacier outlines, terraced fields and every mapped footpath, plus a short hand-curated list of gompas, temples and landmarks. `tools/fetch_osm.py` writes it. `data/context.json` is the baked version, snapped to the terrain. Villages are drawn as house clusters, forests as instanced trees below the treeline, other footpaths as faint dashed lines; lakes, glaciers, fields and paths are also painted into the surface texture. Main routes follow the mapped OSM footpaths wherever they exist.

### Adding or changing a trek

1. Add it to `data/treks.json`. Mark the stops that should get their own scroll card with `"landmark": true` and a `"text"`.
2. Re-bake terrain and trails (needs Python 3 with `numpy` and `Pillow`, and internet access to download tiles):
   ```sh
   python3 tools/bake_terrain.py   # downloads AWS Terrain Tiles, writes data/terrain/
   python3 tools/fetch_osm.py      # OpenStreetMap detail for each bbox, writes data/details.json
                                   # (needs: pip install duckdb==2.0.0 duckdb-extension-httpfs shapely)
   python3 tools/build_routes.py   # snaps waypoints, traces trails, writes data/routes.json and data/context.json
   python3 tools/bake_textures.py  # bakes data/tex/ (surface texture and normal map)
   ```
3. Optionally add a biome (snowline, aridity), named peaks and lakes for it at the top of `js/main.js`.

## Data and accuracy

Map detail (villages, paths, lakes, glaciers, passes and peaks) is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL; it is read from the OSM-sourced layers of the [Overture Maps](https://overturemaps.org) open release on AWS. Elevation comes from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS (SRTM, ASTER and other sources). Waypoints are hand-placed and then snapped to terrain, and trails are traced as a least-cost path over the DEM, so routes are approximate and **not for navigation**. Summit routes are schematic.
