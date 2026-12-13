# High Trails: the Himalaya in 3D

A scroll-driven website that shows Himalayan trek routes on 3D terrain built from real elevation data. As you scroll, the camera flies along each trail, the route draws itself camp by camp, and cards cascade in with information about each landmark.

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

### Adding or changing a trek

1. Add it to `data/treks.json`. Mark the stops that should get their own scroll card with `"landmark": true` and a `"text"`.
2. Re-bake terrain and trails (needs Python 3 with `numpy` and `Pillow`, and internet access to download tiles):
   ```sh
   python3 tools/bake_terrain.py   # downloads AWS Terrain Tiles, writes data/terrain/
   python3 tools/build_routes.py   # snaps waypoints and traces trails, writes data/routes.json
   ```
3. Optionally add a biome (snowline, aridity), named peaks and lakes for it at the top of `js/main.js`.

## Data and accuracy

Elevation comes from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS (SRTM, ASTER and other sources). Waypoints are hand-placed and then snapped to terrain, and trails are traced as a least-cost path over the DEM, so routes are approximate and **not for navigation**. Summit routes are schematic.
