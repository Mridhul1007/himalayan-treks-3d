"""Build a self-contained preview of the site in OUT, for hosts that block outside images and count files.

Each trail's files are packed into one JSON file (path to base64 bytes), because those hosts refuse .bin files, and photos come from PHOTOS, a folder
of <trail>-<stop number>-<photo number>.jpg thumbnails, because the preview cannot reach Wikimedia Commons.

    python3 tools/preview_bundle.py OUT PHOTOS
"""
import base64, json, os, re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
out, shots = Path(sys.argv[1]), Path(sys.argv[2])

HOOK = """
const packs = new Map();
function pack(name) {
  if (!packs.has(name)) packs.set(name, fetch(`packs/${name}.json`).then((r) => {
    if (!r.ok) throw new Error(name); return r.json();
  }).catch((e) => { packs.delete(name); throw e; }));
  return packs.get(name);
}
export async function packed(url) {
  const [, dir, id, small] = url.match(/^data\\/(\\w+)\\/([^/.]+?)(-s)?(?:\\/[\\w-]+)?\\.\\w+$/) || [];
  if (!dir || id === "manifest") return null;
  const f = (await pack(small ? `small-${GROUP[id]}` : id))[url]; if (!f) throw new Error(url);
  const s = atob(f), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new Response(b);
}
"""


def write(path, files):
    path.write_text(json.dumps({k: base64.b64encode(v).decode() for k, v in files}, separators=(",", ":")))


def swap(s, a, b):
    assert a in s, a
    return s.replace(a, b)


shutil.rmtree(out, ignore_errors=True)
(out / "packs").mkdir(parents=True)
road = [t["id"] for t in json.loads((ROOT / "data/index.json").read_text())]
group = {i: k // 6 for k, i in enumerate(road)}
for g in range(max(group.values()) + 1):
    write(out / f"packs/small-{g}.json", [(f"data/land/{i}-s.{x}", (ROOT / f"data/land/{i}-s.{x}").read_bytes()) for i in road if group[i] == g for x in ("bin", "jpg")])
for i in road:
    files = [(p, (ROOT / p).read_bytes()) for p in (f"data/terrain/{i}.bin", f"data/land/{i}.jpg", f"data/trek/{i}.json")]
    P = {}
    src = ROOT / f"data/photos/{i}.json"
    for n, (name, ps) in enumerate(json.loads(src.read_text()).items() if src.exists() else []):
        for k, ph in enumerate(ps):
            f = shots / f"{i}-{n}-{k}.jpg"
            if f.exists():
                key = f"data/shot/{i}/{n}-{k}.jpg"
                files.append((key, f.read_bytes())); P.setdefault(name, []).append({**ph, "src": key})
    files.append((f"data/photos/{i}.json", json.dumps(P, ensure_ascii=False).encode()))
    write(out / f"packs/{i}.json", files)

for d in ("css", "vendor", "assets/fonts"):
    shutil.copytree(ROOT / d, out / d, ignore=shutil.ignore_patterns("page.css"))
for f in ("data/index.json", "data/treks.json", "data/plan.json", "data/feel.json", "data/terrain/manifest.json", "favicon.svg"):
    (out / f).parent.mkdir(parents=True, exist_ok=True); shutil.copy(ROOT / f, out / f)
(out / "js").mkdir()
for f in ("hours.js", "scenes.js"): shutil.copy(ROOT / "js" / f, out / "js" / f)
(out / "js/pack.js").write_text(f"const GROUP = {json.dumps(group)};{HOOK}")
land = 'import { packed } from "./pack.js";\n' + (ROOT / "js/land.js").read_text()
land = swap(land, "const r = await fetch(url);", "const r = (await packed(url)) || await fetch(url);")
land = swap(land, "  image(url) {\n    return new THREE.TextureLoader().loadAsync(url)", "  async image(url) {\n    return new THREE.TextureLoader().loadAsync(URL.createObjectURL(await (await packed(url)).blob()))")
(out / "js/land.js").write_text(land)
app = 'import { packed } from "./pack.js";\n' + (ROOT / "js/app.js").read_text()
app = swap(app, "$(\"#share\").onclick", "$(\"#share\").hidden = true;\n$(\"#share\").onclick")
app = swap(app, "shown = await getJSON(`data/photos/${id}.json`).catch(() => ({}));",
           "shown = await getJSON(`data/photos/${id}.json`).catch(() => ({})); for (const ph of Object.values(shown).flat()) ph.src = URL.createObjectURL(await (await packed(ph.src)).blob());")
app = swap(app, "const pic = (ph, w) => {", "const pic = (ph, w) => { if (ph.src) return ph.src;")
(out / "js/app.js").write_text(app)
h = (ROOT / "index.html").read_text()
h = re.sub(r'  <!-- visit counts.*?</script>\n', "", h, flags=re.S)
h = re.sub(r'  <link rel="(alternate|sitemap|canonical)".*\n|  <meta (property|name)="(og|twitter):.*\n|  <script type="application/ld.*\n', "", h)
h = re.sub(r"<title>.*?</title>", "<title>Trail milestones redesign</title>", h)
h = swap(h, "The website of Social Himalayan Stoics: 66", "A redesign preview of the Social Himalayan Stoics site: 66")
(out / "index.html").write_text(h)
