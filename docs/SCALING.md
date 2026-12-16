# Growing to hundreds of trails

Measured on 16 December 2026 with 54 trails. Re-run `python3 tools/site_size.py` for current numbers.

## Where the site stands

| | Now | Limit |
|---|---|---|
| Published site (what Pages serves) | 83.7 MB | 1 GB, hard ([GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)) |
| Repository, with its history | 81 MB packed | about 1 GB, recommended |
| Visitor traffic | about 4.3 MB a visit that opens one trail | 100 GB a month, soft |

The published site used to include `data/osm` (12 MB of raw OpenStreetMap input that only `tools/build_routes.py` reads). The deploy now leaves it out.

## What one trail adds

About **1.5 MB** to the site, almost all of it in three files baked per trail:

| File | Per trail |
|---|---|
| `data/tex/<id>_normal.jpg` | 544 KB |
| `data/terrain/<id>.bin` | 404 KB |
| `data/tex/<id>_color.jpg` | 372 KB |
| `assets/og/<id>.jpg` (preview card) | 104 KB |
| `data/trek/<id>.json` (route and map detail) | 90 KB |
| trail page, and its share of `data/treks.json` | about 10 KB |

The largest trails (Poon Hill, Tour du Mont Blanc, Dolpo) are about 2.2 MB.

## How many trails fit

- **Pages site limit:** about **650 trails** (600 more than today).
- **Repository size:** also about **650 trails**, but this one shrinks every time a trail is re-baked, because git keeps the old textures and heightmaps forever. Re-baking all 54 trails once costs about 70 MB of history. With a few rounds of re-baking, plan on the repository being the first limit, at roughly **400 to 500 trails**.
- **Traffic:** a visit downloads about 4.3 MB (three.js, the hero terrain and one trail), and that does not grow with the number of trails. 100 GB a month is about **23,000 such visits a month**. Only `data/treks.json` grows (about 2.4 KB a trail, loaded on every visit); at 500 trails it would be about 1.2 MB, or about 300 KB compressed, so it is worth splitting into a small index plus per-trail files somewhere past 300 trails.

So nothing needs to move yet. Start the move below when the site passes about 600 MB (around 350 trails), or the repository passes about 700 MB, whichever comes first.

## Plan for moving terrain to separate storage

The heavy files are `data/tex/*` and `data/terrain/*.bin` (about 1.3 of the 1.5 MB per trail). The page already reads them through one setting, `HEAVY_BASE` at the top of `js/main.js`, so moving them is: upload the files, set `HEAVY_BASE` to the new address, and stop committing them here. Routes, trail pages, preview cards and `treks.json` stay on Pages.

Nothing has been moved. Each option below needs Mridhul's go-ahead.

### Option A: a second GitHub repository on Pages (free, recommended first step)

A new public repo, for example `himalayan-treks-data`, holding only `data/tex` and `data/terrain`, published with GitHub Pages.

- **Cost:** free.
- **Capacity:** another 1 GB site and its own 100 GB a month of traffic, so about **750 more trails** on top of the 650 here.
- **Why it's easy:** it is served from the same `mridhul1007.github.io` address as the main site, so the browser treats it as the same site and there is nothing to configure for cross-site loading. Same tools, same account, no new service.
- **Catch:** it has the same history problem. Squash its history now and then (one commit with the current files), which is fine for a repo that only holds generated files.

### Option B: Cloudflare R2 (cheapest for unlimited growth)

Object storage with no charge for downloads ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)).

- **Cost:** free up to 10 GB stored, 1 million uploads and 10 million downloads a month. Beyond that, $0.015 per GB a month stored and $0.36 per million downloads. Each trail view is 3 downloads, so 10 million is about 3 million trail views a month. **500 trails (about 0.7 GB) costs $0.**
- **Setup:** a Cloudflare account, a bucket, a CORS rule allowing the site's address, and a public address for the bucket. The free `r2.dev` address is rate-limited and meant for testing, so for real traffic the bucket needs a custom domain on Cloudflare (a domain costs about $10 a year).
- **Catch:** a new account and a payment method on file, and uploads move to a script (`rclone` or `wrangler`).

### Option C: Amazon S3 with CloudFront

- **Cost:** storage about $0.023 per GB a month; CloudFront's free tier covers 1 TB of downloads a month, then about $0.085 per GB.
- **Catch:** the most setup of the three, and the bill grows with traffic once past the free tier. Only worth it if the site already uses AWS.

### Not suitable

- **Git LFS:** keeps the repository small, but GitHub Pages does not serve LFS files and the free LFS allowance is small, so it fixes the repo limit without fixing the site one.
- **GitHub Release files:** free, but browsers cannot fetch them from another site's page (no CORS), so three.js can't load them.

### Recommended order

1. Now: nothing. The deploy already drops `data/osm`.
2. Around 350 trails or a 700 MB repo: Option A, moving `data/tex` and `data/terrain` to a second Pages repo. Free, and about doubles capacity.
3. If the site ever needs more than about 1,300 trails, or heavy traffic: Option B, Cloudflare R2.

## Also worth doing as the list grows

- **Picker:** search (trail names, regions, countries and every stop on a route) and Where / Difficulty filters are in. With a filter on, the region list starts with "All regions", listing every match.
- **`data/treks.json`:** past about 300 trails, split it into a small index (id, name, region, difficulty, start point) loaded on every visit, with the full stops loaded when a trail is opened.
- **The sphere:** with hundreds of pins, show pins only for the highlighted region, or cluster them.
- **`treks/` index page:** add the same search there.
