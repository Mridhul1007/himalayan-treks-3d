// relative paths rather than an import map, so older iOS Safari (before 16.4) can load the page too
import * as THREE from "../vendor/three/three.module.min.js";
import { Line2 } from "../vendor/three/lines/Line2.js";
import { LineGeometry } from "../vendor/three/lines/LineGeometry.js";
import { LineMaterial } from "../vendor/three/lines/LineMaterial.js";
import { paint, backdrop, groundMaterial, tint, flock, fly, light, css } from "./paint.js";
import { flags } from "./flags.js";

const EXAG = 1.3;                 // vertical exaggeration
const SUMMIT_COLOR = "#ff6b5a";
const ROUTE = 0xffcf00;             // the walked route: yellow on a dark edge, so it reads at every hour

// Look and feel per trek: snowline (m), arid tint (0..1), sun azimuth (deg)
const BIOME = {
  annapurna:   { snow: 4900, arid: 0.0, sun: 210 },
  everest:     { snow: 5300, arid: 0.15, sun: 200 },
  dolpo:       { snow: 5600, arid: 0.85, sun: 220 },
  kedarkantha: { snow: 2900, arid: 0.0, sun: 200 },
  hampta:      { snow: 4700, arid: 0.35, sun: 215 },
  roopkund:    { snow: 4700, arid: 0.0, sun: 205 },
  vof:         { snow: 4700, arid: 0.0, sun: 200 },
  kgl:         { snow: 4400, arid: 0.05, sun: 210 },
};

// Named peaks shown as labels (snapped to the local high point of the terrain)
const PEAKS = {
  annapurna: [["Annapurna I", 28.5961, 83.8203, 8091], ["Annapurna South", 28.518, 83.807, 7219], ["Hiunchuli", 28.4986, 83.8306, 6441], ["Machhapuchhre", 28.495, 83.949, 6993], ["Gangapurna", 28.6056, 83.9611, 7455]],
  everest: [["Everest", 27.9881, 86.925, 8849], ["Lhotse", 27.9617, 86.9333, 8516], ["Nuptse", 27.9672, 86.8867, 7861], ["Ama Dablam", 27.8617, 86.8614, 6812], ["Pumori", 28.015, 86.8286, 7161], ["Thamserku", 27.7911, 86.7883, 6608], ["Cholatse", 27.918, 86.7672, 6440], ["Island Peak", 27.9225, 86.9358, 6189]],
  dolpo: [["Crystal Mountain", 29.355, 83.04, 5566], ["Kanjirowa range", 29.19, 82.87, 6612]],
  kedarkantha: [],
  hampta: [["Indrasan", 32.218, 77.383, 6221]],
  roopkund: [["Trishul", 30.3106, 79.7741, 7120], ["Nanda Ghunti", 30.282, 79.705, 6309]],
  vof: [["Rataban", 30.74, 79.655, 6166]],
  kgl: [["Harmukh", 34.4167, 74.8833, 5142]],
};

// Lakes: painted on flat terrain cells near the lake surface. [name, lat, lon, radius km, colour]
const LAKES = {
  dolpo: [["Phoksundo", 29.198, 82.948, 3.2, "#1fb5b0"]],
  kgl: [["Vishansar", 34.345, 75.13, 0.8, "#2f86b8"], ["Kishansar", 34.352, 75.118, 0.6, "#2f86b8"], ["Gadsar", 34.39, 75.082, 0.6, "#2f86b8"], ["Gangabal", 34.43, 74.94, 1.4, "#2f7fb0"]],
  vof: [["Hemkund", 30.698, 79.62, 0.4, "#3a8fb5"]],
  roopkund: [["Roopkund", 30.2622, 79.7314, 0.2, "#4a90a8"]],
  kedarkantha: [],
};

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const $ = (s, el = document) => el.querySelector(s);
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);

/* ------------------------------------------------------------------ data */
// where the heavy per-trail files (data/tex and data/terrain) are served from. Empty means this site itself;
// set it to another origin's base URL, ending in "/", once those files move to separate storage (see docs/SCALING.md).
const HEAVY_BASE = "";
async function loadJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return r.json(); }
async function loadBin(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return new Uint16Array(await r.arrayBuffer()); }

/* --------------------------------------------------------------- renderer */
const canvas = $("#scene");
// Phones and small tablets: fewer pixels, smaller shadows and fewer trees, so the GPU, battery and memory hold up
const TOUCH = matchMedia("(pointer: coarse)").matches;
const LITE = TOUCH && Math.min(screen.width, screen.height) < 900;
// The canvas is sized by CSS to the largest viewport (100lvh), so the mobile address bar showing
// and hiding doesn't resize it. VW/VH are its size in CSS pixels.
let VW = canvas.clientWidth || innerWidth, VH = canvas.clientHeight || innerHeight;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, LITE ? 1.5 : 2));
renderer.setSize(VW, VH, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.add(backdrop());
const birds = flock(); scene.add(...birds);
const camera = new THREE.PerspectiveCamera(42, VW / VH, 0.05, 400);

const hemi = new THREE.HemisphereLight(0xc4d8ff, 0x4a3f30, 1.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e6, 2.6);
scene.add(sun, sun.target);

/* ---------------------------------------------------------------- terrain */
class Trek {
  constructor(info, meta, routes, heights, ctx) {
    this.ctx = ctx || { villages: [], sights: [], trails: [] };
    this.info = info; this.meta = meta; this.routes = routes; this.h = heights;
    this.W = meta.widthKm; this.H = meta.heightKm;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.biome = { ...(BIOME[info.id] || {}), ...(info.biome || {}) };
    if (this.biome.tree == null) this.biome.tree = this.biome.snow - 2000;
    this.peaks = info.peaks || PEAKS[info.id] || [];
    this.buildTerrain();
    this.buildRoutes();
    this.buildLabels();
    this.buildProfile();
    this.buildContext();
  }

  // lon/lat -> world (km); y from metres
  xz(lon, lat) {
    const m = this.meta;
    return [(lon - m.west) / (m.east - m.west) * this.W - this.W / 2,
            (m.north - lat) / (m.north - m.south) * this.H - this.H / 2];
  }
  heightAt(x, z) {   // world -> terrain height (world units)
    const m = this.meta;
    const c = clamp((x + this.W / 2) / this.W * (m.w - 1), 0, m.w - 1.001);
    const r = clamp((z + this.H / 2) / this.H * (m.h - 1), 0, m.h - 1.001);
    const c0 = c | 0, r0 = r | 0, fc = c - c0, fr = r - r0, w = m.w, h = this.h;
    const v = h[r0 * w + c0] * (1 - fc) * (1 - fr) + h[r0 * w + c0 + 1] * fc * (1 - fr)
            + h[(r0 + 1) * w + c0] * (1 - fc) * fr + h[(r0 + 1) * w + c0 + 1] * fc * fr;
    return v / 1000 * EXAG;
  }
  // inside the part of the model that is not yet dissolving into mist
  inside(x, z) { return (Math.abs(x / this.W * 2) ** 4 + Math.abs(z / this.H * 2) ** 4) ** 0.25 < 0.74; }
  world(lon, lat, lift = 0) {
    const [x, z] = this.xz(lon, lat);
    return new THREE.Vector3(x, this.heightAt(x, z) + lift, z);
  }

  buildTerrain() {
    const { w, h } = this.meta;
    const pos = new Float32Array(w * h * 3);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const i = r * w + c;
      pos[i * 3] = c / (w - 1) * this.W - this.W / 2;
      pos[i * 3 + 1] = this.h[i] / 1000 * EXAG;
      pos[i * 3 + 2] = r / (h - 1) * this.H - this.H / 2;
    }
    const idx = new Uint32Array((w - 1) * (h - 1) * 6);
    let k = 0;
    for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
      const a = r * w + c, b = a + 1, d = a + w, e = d + 1;
      idx[k++] = a; idx[k++] = d; idx[k++] = b; idx[k++] = b; idx[k++] = d; idx[k++] = e;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const uv = new Float32Array(w * h * 2);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const i = r * w + c; uv[i * 2] = c / (w - 1); uv[i * 2 + 1] = 1 - r / (h - 1); }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals();

    // colour by altitude, slope and biome
    const nrm = g.attributes.normal.array;
    const col = new Float32Array(w * h * 3);
    const B = this.biome;
    const C = (hex) => new THREE.Color(hex);
    const forest = C("#2e4a2b"), meadow = C("#6b7a44"), tundra = C("#8a7b5c"), rock = C("#6e655d"),
          rockLight = C("#958c83"), snow = C("#f3f6fb"), tan = C("#b39a74"), dust = C("#a58e6d");
    const tmp = new THREE.Color(), tmp2 = new THREE.Color();
    for (let i = 0; i < w * h; i++) {
      const alt = this.h[i];
      const ny = nrm[i * 3 + 1];
      const steep = clamp((0.92 - ny) / 0.35, 0, 1);       // 0 flat .. 1 cliff
      const tree = B.tree;
      // base vegetation ramp
      if (alt < tree - 600) tmp.copy(forest);
      else if (alt < tree + 300) tmp.copy(forest).lerp(meadow, smooth(clamp((alt - (tree - 600)) / 900, 0, 1)));
      else if (alt < B.snow - 400) tmp.copy(meadow).lerp(tundra, smooth(clamp((alt - tree - 300) / 1100, 0, 1)));
      else tmp.copy(tundra).lerp(rockLight, smooth(clamp((alt - B.snow + 400) / 600, 0, 1)));
      // arid regions: replace greens with tans
      if (B.arid > 0) { tmp2.copy(alt < B.snow - 800 ? tan : dust); tmp.lerp(tmp2, B.arid); }
      // cliffs are bare rock
      tmp.lerp(rock, steep * 0.85);
      // snow: above the snowline, holding on gentler slopes
      const s = smooth(clamp((alt - B.snow) / 450, 0, 1)) * (1 - smooth(clamp((0.62 - ny) / 0.25, 0, 1)) * 0.9);
      tmp.lerp(snow, s);
      // a little noise so it doesn't look plastic
      const n = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      tmp.multiplyScalar(0.94 + Math.abs(n) * 0.1);
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    }
    // lakes
    for (const [, lat, lon, rKm, hex] of LAKES[this.info.id] || []) {
      const lc = C(hex), m = this.meta;
      const c0 = Math.round((lon - m.west) / (m.east - m.west) * (w - 1)), r0 = Math.round((m.north - lat) / (m.north - m.south) * (h - 1));
      let surf = 1e9;
      for (let r = r0 - 2; r <= r0 + 2; r++) for (let c = c0 - 2; c <= c0 + 2; c++) surf = Math.min(surf, this.h[r * w + c]);
      const rc = Math.ceil(rKm / this.W * (w - 1)), rr = Math.ceil(rKm / this.H * (h - 1));
      for (let r = Math.max(1, r0 - rr); r < Math.min(h - 1, r0 + rr); r++) for (let c = Math.max(1, c0 - rc); c < Math.min(w - 1, c0 + rc); c++) {
        const i = r * w + c;
        if (Math.abs(this.h[i] - surf) < 14 && nrm[i * 3 + 1] > 0.985) { col[i * 3] = lc.r; col[i * 3 + 1] = lc.g; col[i * 3 + 2] = lc.b; }
      }
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));

    const lo = this.lo = this.meta.minAlt / 1000 * EXAG; let top = 0;
    for (let i = 0; i < w * h; i++) if (this.h[i] > this.h[top]) top = i;
    this.top = new THREE.Vector3(pos[top * 3], pos[top * 3 + 1], pos[top * 3 + 2]);
    this.material = groundMaterial(lo, Math.max(this.top.y - lo, 0.01), Math.max(this.W, this.H) / 20);
    this.group.add(new THREE.Mesh(g, this.material));
  }

  // the lit surface (baked by tools/bake_light.py), loaded when the trek is first shown
  loadTextures() {
    if (this.texLoading) return; this.texLoading = true;
    const id = this.info.id;
    new THREE.TextureLoader().loadAsync(`${HEAVY_BASE}data/land/${id}.jpg`).then((map) => {
      map.colorSpace = THREE.NoColorSpace; map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      this.material.uniforms.map.value = map; this.material.uniforms.has.value = 1;
    }).catch((e) => console.warn("texture", id, e));
  }

  buildContext() {
    this.ctxGroup = new THREE.Group(); this.group.add(this.ctxGroup);
    const { villages, sights, trails } = this.ctx;
    const rnd = mulberry(this.info.id.length * 9973 + this.W * 1000);
    const host = $("#labels");
    const known = new Set(this.labels.map((l) => l.name));
    this.ctxMats = [];

    // villages: clusters of stone houses with coloured tin roofs
    const houses = [];
    villages.forEach(([name, lon, lat, , cls]) => {
      const c = this.world(lon, lat);
      const hamlet = cls === "hamlet" || cls === "isolated_dwelling", town = cls === "town";
      const n = hamlet ? 3 + Math.floor(rnd() * 4) : town ? 20 + Math.floor(rnd() * 12) : 8 + Math.floor(rnd() * 10);
      const spread = hamlet ? 0.12 : town ? 0.36 : 0.26;
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * spread;
        const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        if (this.inside(x, z)) houses.push([x, this.heightAt(x, z), z, rnd() * Math.PI, 1.15 + rnd() * 0.6]);
      }
      if (name && !known.has(name)) {
        this.addLabel(host, name, "", c.clone().add(new THREE.Vector3(0, 0.12, 0)), "village");
        if (hamlet) this.labels[this.labels.length - 1].minor = true;
        known.add(name);
      }
    });
    if (houses.length) {
      const wall = new THREE.BoxGeometry(0.05, 0.03, 0.036); wall.translate(0, 0.015, 0);
      const roof = new THREE.ConeGeometry(0.042, 0.022, 4, 1); roof.rotateY(Math.PI / 4); roof.scale(1, 1, 0.75); roof.translate(0, 0.041, 0);
      const wm = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9, transparent: true });
      const rm = new THREE.MeshStandardMaterial({ roughness: 0.6, transparent: true });
      const W = new THREE.InstancedMesh(wall, wm, houses.length), R = new THREE.InstancedMesh(roof, rm, houses.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const roofs = [0x3d6fa8, 0x2f8a6a, 0xb8453a, 0x3d6fa8, 0x7a5a3a].map((h) => new THREE.Color(h));
      houses.forEach(([x, y, z, rot, sc], i) => {
        M.compose(P.set(x, y - 0.004, z), Q.setFromAxisAngle(up, rot), S.set(sc, sc, sc));
        W.setMatrixAt(i, M); R.setMatrixAt(i, M); R.setColorAt(i, roofs[i % roofs.length]);
      });
      this.ctxGroup.add(W, R); this.ctxMats.push(wm, rm); this.walls = wm;
    }

    // sights: small markers coloured by kind
    const KIND = { gompa: [0x9c2a2a, "Gompa"], temple: [0xe08a2a, "Temple"], pass: [0xf2d34a, "Pass"], viewpoint: [0xffffff, "Viewpoint"],
      lake: [0x3aa7d8, "Lake"], camp: [0xf2a63a, "Camp"], landmark: [0xd9c7a1, ""], meadow: [0x9ccf6b, "Meadow"], glacier: [0xcfe3f0, "Glacier"], peak: [0xffffff, ""] };
    const NOPIN = new Set(["glacier", "lake", "peak"]);
    const bigPeaks = this.peaks.map(([, la, lo]) => this.xz(lo, la));
    const MINOR = new Set(["viewpoint", "camp", "lake"]);
    const placed = this.labels.map((l) => l.pos).concat(villages.filter((v) => v[0]).map(([, lo, la]) => this.world(lo, la)));
    const crowded = (p) => placed.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.35);
    const pin = new THREE.CylinderGeometry(0.006, 0.006, 0.16, 6); pin.translate(0, 0.08, 0);
    const head = new THREE.OctahedronGeometry(0.03); head.translate(0, 0.18, 0);
    sights.forEach(([name, kind, lon, lat, , ele]) => {
      const [color, word] = KIND[kind] || KIND.landmark;
      const p = this.world(lon, lat);
      if (kind === "peak") {   // OSM summits: a label like the named peaks, unless one is already there
        if (known.has(name) || bigPeaks.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 1.5)) return;
        this.addLabel(host, name, ele ? `${fmt(ele)} m` : "", p.clone().add(new THREE.Vector3(0, 0.05, 0)), "peak");
        Object.assign(this.labels[this.labels.length - 1], { kind: "sight", minor: true }); known.add(name);
        return;
      }
      if (!NOPIN.has(kind)) {
        const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, transparent: true });
        const g1 = new THREE.Mesh(pin, mat), g2 = new THREE.Mesh(head, mat);
        g1.position.copy(p); g2.position.copy(p); this.ctxGroup.add(g1, g2); this.ctxMats.push(mat);
      }
      if (!known.has(name) && !(MINOR.has(kind) && crowded(p))) {
        this.addLabel(host, name, word, p.clone().add(new THREE.Vector3(0, NOPIN.has(kind) ? 0.1 : 0.24, 0)), "sight");
        if (MINOR.has(kind)) this.labels[this.labels.length - 1].minor = true;
        placed.push(p);
      }
      known.add(name);
    });

    // other trails: thin dashed lines over the terrain
    const res = new THREE.Vector2(VW, VH);
    // (real footpaths from OpenStreetMap; named ones are drawn a little stronger and labelled)
    const named = new LineMaterial({ color: 0xf1e6cc, linewidth: 2, transparent: true, opacity: 0.75, dashed: true, dashSize: 0.08, gapSize: 0.06, resolution: res });
    const minor = new LineMaterial({ color: 0xf1e6cc, linewidth: 1.3, transparent: true, opacity: 0.5, dashed: true, dashSize: 0.06, gapSize: 0.06, resolution: res });
    named.userData.base = 0.75; minor.userData.base = 0.5;
    const labelled = new Set();
    trails.forEach((t) => {
      const pts = t.line.map(([lo, la]) => this.world(lo, la, 0.03)).filter((p) => this.inside(p.x, p.z));
      if (pts.length < 2) return;
      const g = new LineGeometry(); g.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
      const line = new Line2(g, t.name ? named : minor); line.computeLineDistances(); this.ctxGroup.add(line);
      if (t.name && !labelled.has(t.name)) {
        labelled.add(t.name);
        this.addLabel(host, t.name, "Other trail", pts[Math.floor(pts.length / 2)].clone().add(new THREE.Vector3(0, 0.1, 0)), "trail");
      }
    });
    this.extraTrails = [named, minor];

    // forests: instanced conifers below the treeline, on ground that isn't too steep
    const tree = this.biome.tree, trees = [];
    const area = this.W * this.H, target = Math.min(LITE ? 10000 : 26000, area * (LITE ? 12 : 30));
    for (let k = 0; k < target * 4 && trees.length < target; k++) {
      const x = (rnd() - 0.5) * this.W, z = (rnd() - 0.5) * this.H;
      const y = this.heightAt(x, z), alt = y / EXAG * 1000;
      const line = tree + (rnd() - 0.5) * 300;
      if (alt > line || alt < 900 || !this.inside(x, z)) continue;
      const sl = Math.hypot(this.heightAt(x + 0.05, z) - this.heightAt(x - 0.05, z), this.heightAt(x, z + 0.05) - this.heightAt(x, z - 0.05)) / 0.1;
      if (sl > 1.1 || rnd() < 0.25) continue;
      trees.push([x, y, z, 0.7 + rnd() * 0.6]);
    }
    if (trees.length) {
      const cone = new THREE.ConeGeometry(0.016, 0.06, 5); cone.translate(0, 0.03, 0);
      const tm = new THREE.MeshStandardMaterial({ roughness: 1, transparent: true });
      const T = new THREE.InstancedMesh(cone, tm, trees.length);
      const M = new THREE.Matrix4(), C = new THREE.Color();
      const greens = [0x1f3a22, 0x27462a, 0x2f4f2c, 0x1b331f];
      trees.forEach(([x, y, z, s], i) => {
        M.makeScale(s, s * (0.9 + rnd() * 0.4), s).setPosition(x, y - 0.003, z); T.setMatrixAt(i, M);
        T.setColorAt(i, C.set(greens[i % 4]));
      });
      this.ctxGroup.add(T); this.ctxMats.push(tm);
    }
    this.ctxMats.forEach((m) => tint(m, this.lo, this.top.y - this.lo));
  }

  dispose() {
    scene.remove(this.group);
    this.material.uniforms.map.value?.dispose();
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      ms.forEach((m) => { ["map", "normalMap"].forEach((k) => m[k] && m[k].dispose()); m.dispose(); });
    });
    this.labels.forEach((l) => l.el.remove());
  }

  addLabel(host, name, sub, pos, kind) {
    const el = document.createElement("div");
    el.className = `label ${kind}`; el.innerHTML = sub ? `${esc(name)}<small>${esc(sub)}</small>` : esc(name);
    el.style.opacity = 0; el.style.display = this.group.visible ? "" : "none"; host.appendChild(el);
    this.labels.push({ el, name, pos, kind });
  }

  buildRoutes() {
    this.segs = [];
    const res = new THREE.Vector2(VW, VH);
    this.info.segments.forEach((seg, si) => {
      const R = this.routes[si];
      const pts = R.line.map(([lo, la]) => this.world(lo, la, 0.045));
      const flat = pts.flatMap((p) => [p.x, p.y, p.z]);
      const color = seg.type === "summit" ? SUMMIT_COLOR : this.info.accent;

      // ghost: the whole route, faint
      const gg = new LineGeometry(); gg.setPositions(flat);
      const ghost = new Line2(gg, new LineMaterial({ color: 0xfffaf0, linewidth: 2, transparent: true, opacity: 0.8, dashed: true, dashSize: 0.12, gapSize: 0.1, resolution: res, worldUnits: false, depthWrite: false }));
      ghost.computeLineDistances();
      // live: revealed progressively
      const lg = new LineGeometry(); lg.setPositions(flat);
      const live = new Line2(lg, new LineMaterial({ color: seg.type === "summit" ? SUMMIT_COLOR : ROUTE, linewidth: 5, transparent: true, opacity: 1, resolution: res, worldUnits: false, depthWrite: false }));
      live.computeLineDistances();
      const casing = new Line2(lg, new LineMaterial({ color: 0x1d1638, linewidth: 9, transparent: true, opacity: 1, resolution: res, worldUnits: false, depthWrite: false }));
      casing.renderOrder = 1; live.renderOrder = 2;
      lg.instanceCount = 0;
      this.group.add(ghost, casing, live);

      // distances along the line
      const cum = [0];
      for (let i = 1; i < pts.length; i++) {
        const a = R.line[i - 1], b = R.line[i];
        const dx = (b[0] - a[0]) * 111.32 * Math.cos(a[1] * Math.PI / 180), dy = (b[1] - a[1]) * 110.57;
        cum.push(cum[i - 1] + Math.hypot(dx, dy, (b[2] - a[2]) / 1000));
      }
      // waypoint markers
      const dots = [];
      seg.points.forEach((p, wi) => {
        const wp = R.waypoints[wi];
        const pos = pts[wp.i];
        const m = new THREE.Mesh(new THREE.SphereGeometry(p.landmark ? 0.07 : 0.045, 16, 12),
          new THREE.MeshBasicMaterial({ color: p.landmark ? 0xffffff : color, transparent: true, opacity: 0 }));
        m.position.copy(pos);
        this.group.add(m);
        dots.push(m);
      });
      this.segs.push({ seg, R, pts, ghost, live, casing, cum, dots, color, mats: [ghost.material, live.material, casing.material] });
    });

    // hiker beacon at the head of the line
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), new THREE.MeshBasicMaterial({ color: this.info.accent, transparent: true, opacity: 0.35, depthWrite: false }));
    this.beacon.add(halo); this.halo = halo;
    this.group.add(this.beacon);
  }

  buildLabels() {
    this.labels = [];
    const host = $("#labels");
    this.info.segments.forEach((seg, si) => seg.points.forEach((p, wi) => {
      if (!p.landmark) return;
      const S = this.segs[si];
      // avoid duplicate labels for the same place across segments
      if (this.labels.some((l) => l.name === p.name)) return;
      const el = document.createElement("div");
      el.className = "label"; el.innerHTML = `${p.name}<small>${p.day ? `Day ${p.day} · ` : ""}${fmt(p.alt)} m</small>`;
      el.style.opacity = 0; host.appendChild(el);
      this.labels.push({ el, name: p.name, pos: S.pts[S.R.waypoints[wi].i].clone().add(new THREE.Vector3(0, 0.08, 0)), si, wi, kind: "wp" });
    }));
    for (const [name, lat, lon, alt] of this.peaks) {
      const m = this.meta;
      if (lat > m.north || lat < m.south || lon < m.west || lon > m.east) continue;
      // snap to local maximum within ~1 km
      let [bx, bz] = this.xz(lon, lat), by = this.heightAt(bx, bz);
      for (let dx = -1; dx <= 1; dx += 0.1) for (let dz = -1; dz <= 1; dz += 0.1) {
        const [x, z] = this.xz(lon, lat); const y = this.heightAt(x + dx, z + dz);
        if (y > by) { by = y; bx = x + dx; bz = z + dz; }
      }
      const el = document.createElement("div");
      el.className = "label peak"; el.innerHTML = `${name}<small>${fmt(alt)} m</small>`;
      el.style.opacity = 0; host.appendChild(el);
      this.labels.push({ el, name, pos: new THREE.Vector3(bx, by + 0.05, bz), kind: "peak" });
    }
  }

  buildProfile() {
    // concatenated altitude profile across segments for the HUD
    this.profile = []; let off = 0;
    this.segs.forEach((S, si) => {
      S.offset = off;
      S.R.line.forEach((p, i) => this.profile.push({ d: off + S.cum[i], a: p[2], si }));
      off += S.cum[S.cum.length - 1];
    });
    this.totalKm = off;
  }

  // progress P: integer part = segment, fraction = share of that segment's line
  setProgress(P, opacity) {
    let head = null;
    this.segs.forEach((S, si) => {
      const n = S.pts.length;
      const f = clamp(P - si, 0, 1);
      const count = Math.round(f * (n - 1));
      S.live.geometry.instanceCount = count;
      S.mats[0].opacity = 0.8 * opacity; S.mats[1].opacity = S.mats[2].opacity = opacity;
      S.ghost.visible = S.live.visible = S.casing.visible = opacity > 0.02;
      S.dots.forEach((d, wi) => {
        const reached = S.R.waypoints[wi].i <= count + 1 && P > si - 0.001;
        d.material.opacity = (reached ? 1 : 0.35) * opacity;
        d.visible = opacity > 0.02;
      });
      if (P >= si && (P < si + 1 || si === this.segs.length - 1)) {
        const fi = f * (n - 1), i0 = Math.min(n - 2, Math.floor(fi));
        head = S.pts[i0].clone().lerp(S.pts[i0 + 1], fi - i0);
        this.headSeg = si; this.headIndex = Math.round(fi);
      }
    });
    (this.extraTrails || []).forEach((m) => { m.opacity = m.userData.base * opacity; });
    if (head) this.beacon.position.copy(head);
    this.beacon.visible = !!head && opacity > 0.05;
    this.halo.material.opacity = 0.35 * opacity; this.beacon.material.opacity = opacity; this.beacon.material.transparent = true;
  }

  // behind the brand sections (k near 1) the houses, pins and trees are left out
  setSilhouette(k) { this.ctxGroup.visible = k < 0.5; }

  // camera states
  overview(focusSeg = null) {
    let pts = focusSeg == null ? this.segs.flatMap((s) => s.pts) : this.segs[focusSeg].pts;
    const box = new THREE.Box3().setFromPoints(pts);
    const c = box.getCenter(new THREE.Vector3()); const s = box.getSize(new THREE.Vector3());
    const size = Math.max(s.x, s.z, 4);
    const az = THREE.MathUtils.degToRad(this.biome.sun - 180 + 20);
    const d = focusSeg == null ? size * 1.25 + 4 : size * 1.6 + 7;
    const cam = new THREE.Vector3(c.x + Math.sin(az) * d, c.y + d * 0.78, c.z + Math.cos(az) * d);
    return { cam, tgt: c };
  }
  // the whole route from high above, nearly straight down, for the trail's end
  routeView() {
    const o = this.overview(), v = o.cam.clone().sub(o.tgt);
    const flat = v.clone().setY(0).normalize(), d = v.length();
    const cam = o.tgt.clone().addScaledVector(flat, d * 0.38).add(new THREE.Vector3(0, d * 0.95, 0));
    return { cam, tgt: o.tgt.clone().addScaledVector(flat, -d * 0.04) };
  }
  at(si, wi) {
    const S = this.segs[si];
    const i = S.R.waypoints[wi].i;
    const tgt = S.pts[i].clone();
    const back = S.pts[Math.max(0, i - 30)], fwd = S.pts[Math.min(S.pts.length - 1, i + 30)];
    const dir = new THREE.Vector3().subVectors(fwd, back).setY(0);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.6);
    const summit = S.seg.type === "summit";
    const D = clamp(Math.max(this.W, this.H) * (summit ? 0.34 : 0.3), 5.5, 13);
    const cam = tgt.clone().addScaledVector(dir, -D).add(new THREE.Vector3(0, D * (summit ? 0.55 : 0.72), 0));
    // keep the camera over the model so we never look at its cut edge
    cam.x = clamp(cam.x, -this.W / 2 + 1, this.W / 2 - 1); cam.z = clamp(cam.z, -this.H / 2 + 1, this.H / 2 - 1);
    cam.y = Math.max(cam.y, this.heightAt(cam.x, cam.z) + 1.5, tgt.y + 2.5);
    return { cam, tgt };
  }
  // low view from the trailhead, looking up-valley at the high ground
  silhouette() {
    const pts = this.segs[0].pts;
    let hi = 0;
    pts.forEach((p, i) => { if (p.y > pts[hi].y) hi = i; });
    const start = pts[0], goal = pts[hi];
    const dir = new THREE.Vector3().subVectors(goal, start).setY(0).normalize();
    const cam = start.clone().addScaledVector(dir, -2.2);
    cam.x = clamp(cam.x, -this.W / 2 + 0.5, this.W / 2 - 0.5); cam.z = clamp(cam.z, -this.H / 2 + 0.5, this.H / 2 - 0.5);
    cam.y = this.heightAt(cam.x, cam.z) + 1.5;
    const tgt = goal.clone().add(new THREE.Vector3(0, 2.2, 0));
    return { cam, tgt };
  }
  hero() {
    const o = this.overview(); const v = o.cam.clone().sub(o.tgt);
    v.applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.7).multiplyScalar(0.8).setY(v.y * 0.42);
    return { cam: o.tgt.clone().add(v), tgt: o.tgt.clone().add(new THREE.Vector3(0, 0.8, 0)) };
  }
}

/* ----------------------------------------------------------------- sphere */
// A plain dusk-blue sphere with a faint graticule, showing only where our trails are.
class Globe {
  constructor(list, areas) {
    this.info = { id: "globe", name: "All trails", region: "", accent: "#e8a35c", segments: [] };
    this.biome = { sun: 210 }; this.W = this.H = 30; this.R = 5;
    this.segs = []; this.labels = []; this.list = list; this.areas = areas;
    this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);

    // country outlines only (data/sphere.jpg, baked by tools/bake_sphere.py from Natural Earth)
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x070c18, roughness: 0.85, metalness: 0.0, transparent: true });
    this.baseColor = new THREE.Color(0xffffff);
    new THREE.TextureLoader().loadAsync("data/sphere.jpg").then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      this.material.map = tex; this.material.needsUpdate = true;
    }).catch((e) => console.warn("sphere", e));
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(this.R, 96, 64), this.material));
    // soft rim, so the sphere reads against the night sky
    const rim = new THREE.Mesh(new THREE.SphereGeometry(this.R * 1.025, 64, 48), new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Color(0x6f8fc7) }, k: { value: 1 } },
      vertexShader: "varying vec3 n; varying vec3 v; void main(){ n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position,1.); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }",
      fragmentShader: "uniform vec3 c; uniform float k; varying vec3 n; varying vec3 v; void main(){ float f = pow(1. - abs(dot(n, v)), 3.); gl_FragColor = vec4(c, f * .4 * k); }",
    }));
    this.rim = rim.material; this.group.add(rim);
    // graticule every 30 degrees
    const g = [];
    const push = (a, b) => { g.push(a.x, a.y, a.z, b.x, b.y, b.z); };
    for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 4) push(this.pos(lat, lon, 1.002), this.pos(lat, lon + 4, 1.002));
    for (let lon = -180; lon < 180; lon += 30) for (let lat = -84; lat < 84; lat += 4) push(this.pos(lat, lon, 1.002), this.pos(lat + 4, lon, 1.002));
    const gg = new THREE.BufferGeometry(); gg.setAttribute("position", new THREE.Float32BufferAttribute(g, 3));
    this.grid = new THREE.LineBasicMaterial({ color: 0x9fb2d4, transparent: true, opacity: 0.05 });
    this.group.add(new THREE.LineSegments(gg, this.grid));

    // one glowing pin per trail
    const dot = new THREE.SphereGeometry(0.055, 12, 8);
    this.pinMat = new THREE.MeshBasicMaterial({ transparent: true });
    this.pins = new THREE.InstancedMesh(dot, this.pinMat, list.length);
    this.pinPos = list.map((t) => { const p = t.segments[0].points[0]; return this.pos(p.lat, p.lon, 1.004); });
    const C = new THREE.Color();
    list.forEach((t, i) => this.pins.setColorAt(i, C.set(t.accent)));
    this.group.add(this.pins);

    // labels: one per country (or per region abroad), plus the highlighted region
    const host = $("#labels");
    const clusters = [];
    areas.forEach((a) => {
      const key = a.group === "Around the world" ? a.name : a.group;
      let c = clusters.find((x) => x.key === key);
      if (!c) clusters.push(c = { key, n: 0, lat: 0, lon: 0 });
      c.n += a.treks.length; c.lat += a.lat * a.treks.length; c.lon += a.lon * a.treks.length;
    });
    clusters.forEach((c) => {
      const el = document.createElement("div");
      el.className = "label region"; el.innerHTML = `${esc(c.key)}<small>${c.n} ${c.n === 1 ? "trail" : "trails"}</small>`;
      el.style.opacity = 0; el.style.display = "none"; host.appendChild(el);
      this.labels.push({ el, name: c.key, pos: this.pos(c.lat / c.n, c.lon / c.n, 1.03), kind: "region", prio: c.n });
    });
    areas.forEach((a) => {
      const el = document.createElement("div");
      el.className = "label region area"; el.innerHTML = `${esc(a.name)}<small>${a.treks.length} ${a.treks.length === 1 ? "trail" : "trails"}</small>`;
      el.style.opacity = 0; el.style.display = "none"; host.appendChild(el);
      this.labels.push({ el, name: a.name, pos: this.pos(a.lat, a.lon, 1.03), kind: "region", area: true, prio: 100 });
    });

    // the "beacon" marks the trail being previewed
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
    this.beacon.add(this.halo); this.group.add(this.beacon);
    this.highlight(null, null);
  }
  // lat/lon on the sphere, matching three.js SphereGeometry's UV layout
  pos(lat, lon, k = 1) {
    const phi = (lon + 180) / 180 * Math.PI, th = lat * Math.PI / 180, r = this.R * k;
    return new THREE.Vector3(-Math.cos(phi) * Math.cos(th) * r, Math.sin(th) * r, Math.sin(phi) * Math.cos(th) * r);
  }
  highlight(area, id) {
    this.hiArea = area; this.hiId = id ?? this.hiId;
    const M = new THREE.Matrix4();
    this.list.forEach((t, i) => {
      const s = t.area === area ? 1.7 : 1;
      M.makeScale(s, s, s).setPosition(this.pinPos[i]); this.pins.setMatrixAt(i, M);
    });
    this.pins.instanceMatrix.needsUpdate = true;
    const i = this.list.findIndex((t) => t.id === this.hiId);
    if (i >= 0) { this.beacon.position.copy(this.pinPos[i]); this.halo.material.color.set(this.list[i].accent); }
    this.labels.forEach((L) => { L.hi = L.area ? L.name === area : false; });
  }
  view(focus) {
    const [lat, lon] = focus || [24, 74];
    const d = this.pos(lat, lon, 1).normalize();
    const cam = d.clone().multiplyScalar(this.R * (portrait() ? 5.6 : 4.1)).add(new THREE.Vector3(0, this.R * 0.3, 0));   // further back on a phone, so the whole sphere fits above the card
    return { cam, tgt: d.multiplyScalar(this.R * 0.25) };
  }
  heightAt() { return -1e9; }
  loadTextures() {}
  setProgress(P, opacity) {
    this.beacon.visible = this.hiId != null;
  }
  setSilhouette() {}
  dispose() {}
}

/* --------------------------------------------------------------- content */
// one pillar per trail: what this walk teaches
const LESSON = {
  annapurna: ["Slowly, slowly", "The Sanctuary only opens to those who climb thousands of stone steps at the pace their lungs allow. Hurry here and the altitude sends you back down."],
  everest: ["The rope team", "No one reaches the top of Everest alone. Sherpa guides, cooks, Icefall Doctors and climbing partners carry each other up, one rope length at a time."],
  dolpo: ["Carry only what matters", "Weeks from the nearest road, everything you have is on your back or a yak's. Upper Dolpo shows you how little a good life actually needs."],
  kedarkantha: ["Choose the cold morning", "The summit push starts in the dark, in the snow, at minus ten. Nobody enjoys leaving the sleeping bag. Everybody is glad they did."],
  hampta: ["Weather and footsteps", "The pass decides whether you cross today. You decide your gear, your pace and whether you turn back in time."],
  roopkund: ["Prayer flags fade", "A lake of bones beneath Trishul. Travellers from different centuries who never came home. Not a gloomy place: a clarifying one."],
  vof: ["Prayer flags fade", "The valley blooms for a few weeks of monsoon and then it's gone. You came at the right time, and that is the whole point."],
  kgl: ["The rope team", "Seven lakes, four passes and long days in shared tents. Most people who walk this trail remember the company as much as the views."],
};

// each pillar stands for one of the brand's six values
const VALUE = { "Weather and footsteps": "Steadiness", "Slowly, slowly": "Patience", "Carry only what matters": "Simplicity",
  "The rope team": "Togetherness", "Prayer flags fade": "Clarity", "Choose the cold morning": "Courage" };

const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function card(html, cls = "") { return `<div class="card ${cls}">${html}</div>`; }

// every landmark along the trail in walking order, each place once
function landmarks(t) {
  const out = [];
  t.segments.forEach((s, si) => s.points.forEach((p, wi) => {
    if (!p.landmark || out.some((o) => o.name === p.name)) return;
    out.push({ name: p.name, alt: p.alt, lon: p.lon, lat: p.lat, day: p.day, si, wi, summit: s.type === "summit" });
  }));
  return out;
}

// kilometres walked from the start to waypoint wi of segment si, along the traced line
function kmAt(T, si, wi) {
  const S = T && T.segs[si], w = S && S.R.waypoints[wi];
  return w ? S.offset + S.cum[w.i] : null;
}
const fmtKm = (km) => (km < 9.95 ? km.toFixed(1).replace(/\.0$/, "") : km.toFixed(0));
// "Day 3 · 24 km": which day of a usual itinerary you reach a stop, and how far along the trail it is
function dayKm(t, p, km, long) {
  const day = p.day ? `Day ${p.day}${long && t.dayOf ? ` of ${t.dayOf}` : ""}` : "";
  const dist = km == null ? "" : km < 0.05 ? (long ? "start of the trail" : "") : `${fmtKm(km)} km${long ? ` from ${landmarks(t)[0].name}` : ""}`;
  return [day, dist].filter(Boolean).join(" · ");
}

// a static, north-up map of the whole route: every stage, numbered stops and a scale bar
function routeMap(t, T, stops) {
  const lines = T.routes.map((R, si) => ({ line: R.line, summit: t.segments[si].type === "summit" }));
  const all = lines.flatMap((l) => l.line);
  const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length, kx = Math.cos(lat0 * Math.PI / 180);
  const xs = all.map((p) => p[0] * kx), ys = all.map((p) => -p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const W = 340, pad = 22, span = Math.max(x1 - x0, (y1 - y0) * 0.5, 1e-4);
  const sc = (W - pad * 2) / span;
  const H = Math.round(clamp((y1 - y0) * sc + pad * 2, 140, 200));
  const s = Math.min(sc, (H - pad * 2) / Math.max(y1 - y0, 1e-4));
  const ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
  const X = (lon) => ox + (lon * kx - x0) * s, Y = (lat) => oy + (-lat - y0) * s;
  const path = (line) => line.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  // scale bar: a round number of km close to a quarter of the width
  const kmPerPx = 111.32 / s, want = kmPerPx * W * 0.22;
  const km = [0.5, 1, 2, 5, 10, 20, 50, 100].reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  const bar = km / kmPerPx;
  let g = "";
  lines.forEach((l) => { g += `<path class="rm-glow" d="${path(l.line)}"/>`; });
  lines.forEach((l) => { g += `<path class="rm-line${l.summit ? " summit" : ""}" d="${path(l.line)}"/>`; });
  stops.forEach((p, i) => {
    const R = T.routes[p.si], q = R.line[R.waypoints[p.wi].i];   // the stop as it sits on the traced line
    const cx = X(q[0]).toFixed(1), cy = Y(q[1]).toFixed(1);
    g += `<g class="rm-stop${p.summit ? " summit" : ""}${i === 0 ? " first" : ""}${i === stops.length - 1 ? " last" : ""}"><circle cx="${cx}" cy="${cy}" r="7"/><text x="${cx}" y="${cy}" dy="3.2">${i + 1}</text></g>`;
  });
  g += `<g class="rm-north" transform="translate(${W - 16},18)"><path d="M0,-9L4,3L0,0L-4,3Z"/><text y="14">N</text></g>`;
  g += `<g class="rm-scale" transform="translate(12,${H - 12})"><path d="M0,-4V0H${bar.toFixed(1)}V-4"/><text x="${(bar + 6).toFixed(1)}" y="0">${km} km</text></g>`;
  return `<svg class="route-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of the whole ${esc(t.name)} route, from ${esc(stops[0].name)} to ${esc(stops.at(-1).name)}">${g}</svg>`;
}

// a trail's gear bag: the shared kits stack up to its level (day < lodge < camp < high), each
// adding items and dropping the ones it replaces; the expedition kit stands alone
function gearBag(P, kit) {
  const levels = kit in P.kits && P.order.includes(kit) ? P.order.slice(0, P.order.indexOf(kit) + 1) : [kit];
  const groups = {};
  levels.forEach((k) => {
    const K = P.kits[k];
    (K.drop || []).forEach((d) => Object.values(groups).forEach((g) => { const i = g.indexOf(d); if (i >= 0) g.splice(i, 1); }));
    Object.entries(K.groups).forEach(([g, items]) => { (groups[g] ||= []).push(...items); });
  });
  return { ...P.kits[kit], groups };
}

function planCard(t) {
  const p = PLAN && PLAN.treks[t.id];
  if (!p) return "";
  const bag = gearBag(PLAN, p.kit);
  const list = (name, items, cls = "") => `<div class="${cls}"><h4>${esc(name)}</h4><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></div>`;
  return `<section class="step" data-kind="overview" style="--c:${t.accent}">${card(`
    <p class="kicker">Before you go</p>
    <h3>Plan the trip</h3>
    <dl class="plan">
      <div><dt>Getting there</dt><dd>${esc(p.reach)}</dd></div>
      <div><dt>Permits</dt><dd>${esc(p.permits)}</dd></div>
      <div><dt>Gear bag</dt><dd>${esc(bag.label)} kit · ${esc(bag.pack)} · ${esc(bag.weight)}</dd></div>
    </dl>
    <details class="gear"><summary>See the packing list</summary><div class="gear-grid">
      ${p.add.length ? list("For this trail", p.add, "extra") : ""}${Object.entries(bag.groups).map(([g, items]) => list(g, items)).join("")}
    </div></details>
    <p class="plan-note">${esc(PLAN.note)}</p>`, "plan-card")}</section>`;
}

function buildJourney(t) {
  const st = t.stats;
  const [lt, lx] = t.lesson || LESSON[t.id] || ["", ""];
  let html = `<section class="step" id="journey-start" data-kind="overview" style="--c:${t.accent}">${card(`
    <p class="kicker">${esc(t.region)}</p>
    <h2>${esc(t.name)}</h2>
    <p class="sub">${esc(t.subtitle)}</p>
    <p>${esc(t.intro)}</p>
    <dl class="stats">
      <div><dt>Duration</dt><dd>${esc(st.duration)}</dd></div>
      <div><dt>Difficulty</dt><dd>${esc(st.difficulty)}</dd></div>
      <div class="wide"><dt>Highest point</dt><dd>${esc(st.maxAlt)}</dd></div>
      <div><dt>Distance</dt><dd>${esc(st.distance)}</dd></div>
      <div><dt>Best season</dt><dd>${esc(st.season)}</dd></div>
    </dl>
    ${lt ? `<div class="lesson"><span>What this trail teaches${VALUE[lt] ? ` · <b>${VALUE[lt]}</b>` : ""}</span><strong>${esc(lt)}</strong><p>${esc(lx)}</p></div>` : ""}`)}</section>`;
  html += planCard(t);
  const T = treks[t.id];
  t.segments.forEach((s, si) => {
    const summit = s.type === "summit";
    if (si > 0 || s.note) {
      html += `<section class="step tight pin" data-kind="segment" data-seg="${si}" style="--c:${t.accent}">${card(`
        <p class="kicker">${si === 0 ? "The route" : summit ? "Beyond the trek" : "Next stage"}</p>
        <h3>${esc(s.name)}</h3>
        ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}`, summit ? "summit-card" : "")}</section>`;
    }
    let n = 0;
    s.points.forEach((p, wi) => {
      if (!p.landmark) return;
      if (si > 0 && wi === 0 && t.segments[si - 1].points.at(-1).name === p.name) return;
      n++;
      html += `<section class="step tight pin" data-kind="wp" data-seg="${si}" data-wp="${wi}" data-stop="${esc(p.name)}" data-n="${n}" style="--c:${summit ? SUMMIT_COLOR : t.accent}">${card(`
        <p class="kicker">${summit ? "Summit route · " : ""}Stop ${n}</p>
        <h3>${esc(p.name)}</h3>
        <p class="alt">${fmt(p.alt)} m <span>above sea level</span></p>
        ${p.day || T ? `<p class="when">${esc(dayKm(t, p, kmAt(T, si, wi), true))}</p>` : ""}
        <p>${esc(p.text)}</p>`, summit ? "summit-card" : "")}</section>`;
    });
  });
  const stops = landmarks(t);
  const walk = stops.filter((p) => !p.summit).length ? stops.filter((p) => !p.summit) : stops;   // summit pushes are extra
  const hi = walk.reduce((a, b) => (b.alt > a.alt ? b : a), walk[0]);
  html += `<section class="step tight route-step" data-kind="end" style="--c:${t.accent}"><div class="flags" aria-hidden="true"></div>${card(`
    <p class="kicker">Trail's end · The whole route</p>
    <h3>You walked ${esc(t.name)}</h3>
    <p class="route-sum">${esc(walk[0].name)} to ${esc(walk.at(-1).name)} · ${stops.length} stops${T ? ` · ${T.totalKm.toFixed(0)} km traced` : ""} · highest ${esc(hi.name)}, ${fmt(hi.alt)} m</p>
    ${T ? routeMap(t, T, stops) : ""}
    <ol class="route-stops">${stops.map((p) => `<li class="${p.summit ? "summit" : ""}"><span>${esc(p.name)}<em>${esc(dayKm(t, p, kmAt(T, p.si, p.wi)))}</em></span><small>${fmt(p.alt)} m</small></li>`).join("")}</ol>
    <div class="route-actions"><button type="button" class="btn ghost" data-replay>Replay the trek</button><button type="button" class="btn ghost" data-share>Share this trail</button><a class="btn" href="#trails">Choose another trail</a></div>`, "route-card")}</section>`;
  $("#journey").innerHTML = html;
  // on a phone each note gets a small button to put the notes away and look at the route alone
  $$("#journey .card").forEach((c) => c.insertAdjacentHTML("afterbegin",
    `<button type="button" class="card-hide" aria-label="Hide the notes and look at the map">Hide<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg></button>`));
  addPhotoButtons(t);
}

/* ------------------------------------------------------------- the picker */
function dropdown(root, onPreview, onPick) {
  const btn = root.querySelector("button"), list = root.querySelector("ul");
  let items = [], value = null, active = -1;
  const label = root.querySelector(".dd-value");
  function render(opts, val) {
    items = opts; value = val;
    list.innerHTML = opts.map((o, i) => `<li role="option" id="${root.id}-o${i}" data-i="${i}" aria-selected="${o.value === val}">
      <span>${esc(o.label)}</span>${o.meta ? `<small>${esc(o.meta)}</small>` : ""}</li>`).join("");
    const cur = opts.find((o) => o.value === val);
    label.textContent = cur ? cur.label : "";
  }
  function open() {
    // on a short screen the page moves up to make room for the list (keeping the button clear of the brand bar),
    // and the list is never taller than the room left, so all of it can be reached and scrolled
    const want = Math.min(320, list.scrollHeight + 2), r = btn.getBoundingClientRect();
    let room = innerHeight - r.bottom - 22;
    if (room < want) {
      const lift = Math.max(0, Math.min(want - room, r.top - 90));
      if (lift) { scrollBy({ top: lift, behavior: "smooth" }); room += lift; }
    }
    root.style.setProperty("--dd-max", `${Math.max(150, Math.round(room))}px`);
    root.classList.add("open"); btn.setAttribute("aria-expanded", "true");
    setActive(Math.max(0, items.findIndex((o) => o.value === value)));
    list.focus({ preventScroll: true });
  }
  function close(revert = true) { root.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); if (revert) onPreview(value, true); btn.focus({ preventScroll: true }); }
  function setActive(i) {
    active = clamp(i, 0, items.length - 1);
    [...list.children].forEach((li, k) => li.classList.toggle("active", k === active));
    const li = list.children[active]; if (!li) return;
    list.setAttribute("aria-activedescendant", li.id);
    // keep the row in view inside the list only (scrollIntoView would also move the page)
    if (li.offsetTop < list.scrollTop) list.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = li.offsetTop + li.offsetHeight - list.clientHeight;
    onPreview(items[active].value, false);
  }
  function pick(i) { value = items[i].value; label.textContent = items[i].label; [...list.children].forEach((li, k) => li.setAttribute("aria-selected", k === i)); close(false); onPick(value); }
  btn.addEventListener("click", () => (root.classList.contains("open") ? close() : open()));
  // hover follows a mouse only: on a phone a tap would otherwise count as a hover first, and need a second tap
  list.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; const li = e.target.closest("li"); if (li && +li.dataset.i !== active) setActive(+li.dataset.i); });
  list.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) pick(+li.dataset.i); });
  list.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape" || e.key === "Tab") close();
  });
  document.addEventListener("click", (e) => { if (root.classList.contains("open") && !root.contains(e.target)) close(); });
  return { render, get value() { return value; } };
}

/* ------------------------------------------------------------------- HUD */
function drawProfile(trek) {
  const svg = $("#hud-profile");
  const P = trek.profile, max = Math.max(...P.map((p) => p.a)), min = Math.min(...P.map((p) => p.a));
  // fit the scale to the trail's own climb (to the nearest 100 m, at least 400 m tall), so a gentle valley walk
  // still shows its ups and downs instead of a flat line pressed against the top
  let lo = Math.floor(min / 100) * 100, hi = Math.ceil(max / 100) * 100;
  if (hi - lo < 400) { const pad = (400 - (hi - lo)) / 2; lo = Math.max(0, Math.floor((lo - pad) / 100) * 100); hi = lo + Math.max(400, Math.ceil((max - lo) / 100) * 100); }
  const X = (d) => d / trek.totalKm * 300, Y = (a) => 66 - (a - lo) / (hi - lo) * 60;
  trek.px = X; trek.py = Y;
  let body = `<defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${trek.info.accent}" stop-opacity=".35"/><stop offset="1" stop-color="${trek.info.accent}" stop-opacity="0"/></linearGradient></defs>`;
  trek.segs.forEach((S, si) => {
    const pts = P.filter((p) => p.si === si);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.d).toFixed(1)},${Y(p.a).toFixed(1)}`).join("");
    body += `<path class="area" d="${d}L${X(pts.at(-1).d).toFixed(1)},66L${X(pts[0].d).toFixed(1)},66Z"/>`;
    body += `<path class="ln" stroke="${S.color}" d="${d}"/>`;
  });
  // the dot is a zero-length line with round caps and an unscaled stroke, so it stays round however far
  // the profile is stretched to fit the panel (a circle would turn into a flat ellipse on a phone)
  body += `<path class="dot-ring" d="M0,66h0"/><path class="dot" stroke="${trek.info.accent}" d="M0,66h0"/>`;
  svg.innerHTML = body;
  // the scale sits above the profile as text, so the line never runs through it and it is never stretched
  $("#hud-axis").innerHTML = `<span>${fmt(lo)} to ${fmt(hi)} m</span><span>${trek.totalKm.toFixed(0)} km traced</span>`;
}

/* ------------------------------------------------------------------ state */
const treks = {};              // built Trek objects, by id (loaded on demand)
const loading = {};            // id -> Promise<Trek>
let DATA = null, INFO = {}, MANIFEST = null, GLOBE = null, PLAN = null;
const BRAND = "everest";      // trek behind the brand sections
let chosen = "annapurna";     // trek picked in the picker (its journey is built only once "Begin the trail" is clicked)
let preview = chosen;         // trek shown as a silhouette behind the picker
let shown = chosen;           // last previewed trek that has finished loading
let journeyId = null;         // trek the journey sections are currently built for (none until a trail is begun)
let globeFocus = null;        // [lat, lon] the sphere turns towards
let steps = [], current = null, pending = null, hudStep = null;
const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
const want = { cam: new THREE.Vector3(), tgt: new THREE.Vector3() };
let wantHour = 0, curHour = 0;   // the time of day on the map (js/hours.js); the page opens before dawn
let wantP = 0, curP = 0, fadeWant = 0, fadeCur = 1;
let wantSil = 0, curSil = 0, wantRoute = 0, curRoute = 0;
let wantLift = 0, curLift = 0, lastLift = NaN;
let wantLiftX = 0, curLiftX = 0, lastLiftX = NaN;   // the same sideways: the scene moves right of the notes on a computer or a phone held sideways
let notesHidden = false;      // the journey notes are put away, leaving the map and the route
let wantYaw = 0, curYaw = 0;  // how far the user has turned the map around the current view (radians)
let wantTilt = 0, curTilt = 0; // how far the user has tilted it: + lowers the camera toward the peaks, - looks down more steeply
const TILT_MIN = -0.25, TILT_MAX = 0.55, MIN_ELEV = 0.14;   // never below ~8 degrees, so the underside never shows

// On a portrait phone the text covers part of the screen, so move the scene to the part left clear:
// up above the sphere's card, down below the journey cards. (fraction of the screen height)
const LIFT = { globe: 0.22, overview: -0.2, segment: -0.18, wp: -0.18, end: -0.15 };
const portrait = () => VW <= 820 && VW / VH < 0.8;
// where the scene should sit for a step, as [right, up] fractions of the screen. On a phone each stop's note
// is pinned at the top (on the left, held sideways), so the scene is centred in the room the note leaves:
// between the note and the altitude panel, or right of the note
function liftOf(st) {
  const c = st.el.classList.contains("pin") && phoneUI() && st.el.querySelector(".card");
  if (c) {
    const r = c.getBoundingClientRect();
    if (sideways()) return [(r.right + VW) / 2 / VW - 0.5, 0];
    const floor = Math.min(VH, $("#hud").getBoundingClientRect().top);
    return [0, 0.5 - (r.bottom + floor) / 2 / VH];
  }
  return [!portrait() && VW > 820 ? 0.14 : 0, portrait() ? LIFT[st.kind] || 0 : 0];
}

// fetch a trek's heightmap, route and map detail, and build it (once)
function loadTrek(id) {
  if (!loading[id]) {
    loading[id] = Promise.all([loadBin(`${HEAVY_BASE}data/terrain/${id}.bin`), loadJSON(`data/trek/${id}.json`)]).then(([bin, d]) => {
      const T = new Trek(INFO[id], MANIFEST[id], d.routes, bin, d.context);
      treks[id] = T; prune(); return T;
    });
    loading[id].catch(() => { loading[id] = null; });
  }
  return loading[id];
}
// keep memory bounded: free treks nobody is looking at
function prune() {
  const keep = new Set([BRAND, chosen, preview, shown, journeyId, current && current.info.id]);
  const ids = Object.keys(treks).filter((id) => treks[id] && !keep.has(id));
  while (ids.length > 1) {
    const id = ids.shift();
    treks[id].dispose(); treks[id] = undefined; loading[id] = null;
  }
}

// camera keyframe for a step, computed on demand (the brand sections follow `preview`)
function stateOf(el) {
  const k = el.dataset.kind;
  if (k === "hero") { const T = treks[BRAND]; return { T, ...T.hero(), P: 0, sil: 0.15, hour: 0.13, route: 0 }; }
  if (k === "idea") { const T = treks[BRAND]; const o = T.overview(); return { T, ...o, P: 0, sil: 0.45, hour: 0.3, route: 0 }; }
  if (k === "pillars") { const T = treks[BRAND]; const o = T.hero(); return { T, cam: o.cam.clone().lerp(T.silhouette().cam, 0.5), tgt: o.tgt, P: 0, sil: 0.75, hour: 0.68, route: 0 }; }
  if (k === "globe") { const T = GLOBE; return { T, ...T.view(globeFocus), P: 0, sil: 0, hour: 1, route: 0 }; }
  if (k === "picker") { const T = treks[preview] || treks[shown] || treks[journeyId] || treks[BRAND]; return { T, ...T.silhouette(), P: 0, sil: 1, hour: 0.84, route: 0 }; }
  const T = treks[journeyId];
  const day = (P) => 0.16 + 0.68 * P / T.segs.length;   // the walk is one long day: sunrise at the trailhead, last light at the end
  if (k === "overview") return { T, ...T.overview(), hour: 0.13, P: 0, sil: 0, route: 1 };
  if (k === "segment") return { T, ...T.overview(+el.dataset.seg), hour: day(+el.dataset.seg), P: +el.dataset.seg, sil: 0, route: 1 };
  if (k === "end") return { T, ...T.routeView(), hour: 0.88, P: T.segs.length, sil: 0, route: 1 };
  const si = +el.dataset.seg, wi = +el.dataset.wp, S = T.segs[si];
  const P = si + S.R.waypoints[wi].i / (S.pts.length - 1);
  return { T, ...T.at(si, wi), P, hour: day(P), sil: 0, route: 1 };
}

let io;
function collectSteps() {
  steps = $$(".step").map((el) => ({ el, kind: el.dataset.kind }));
  io && io.disconnect();
  io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add("in")), { threshold: 0.2 });
  steps.forEach((s) => io.observe(s.el));
  $$(".step > .flags:empty").forEach(flags);
}

// regions in display order: India, Nepal, then the rest of the world
const COUNTRY_ORDER = ["India", "Nepal"];
function areasOf(list) {
  const areas = [];
  for (const t of list) {
    let a = areas.find((x) => x.name === t.area);
    if (!a) areas.push(a = { name: t.area, country: t.country, treks: [] });
    a.treks.push(t);
  }
  const rank = (a) => { const i = COUNTRY_ORDER.indexOf(a.country); return i < 0 ? COUNTRY_ORDER.length : i; };
  areas.sort((x, y) => rank(x) - rank(y));
  areas.forEach((a) => {
    a.group = COUNTRY_ORDER.includes(a.country) ? a.country : "Around the world";
    // the countries a region spans, for its label abroad: "Peru, Chile and Argentina", or "5 countries" past three
    const cs = [...new Set(a.treks.flatMap((t) => t.country.split(/, | and /)))];
    a.countries = cs.length > 3 ? `${cs.length} countries` : cs.length > 1 ? `${cs.slice(0, -1).join(", ")} and ${cs.at(-1)}` : cs[0];
    const pts = a.treks.map((t) => t.segments[0].points[0]);
    a.lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length; a.lon = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
  });
  return areas;
}

// difficulty levels for the filter. A trek's free-text difficulty ("Easy to moderate", "Easy (Triund) / Hard (Indrahar)",
// "Extreme (8,000 m expedition)") counts for every level it names, and for those in between in an "X to Y" range.
const TIERS = ["Easy", "Moderate", "Hard", "Extreme"];
function tiersOf(text) {
  const t = String(text || "").toLowerCase(), out = new Set();
  TIERS.forEach((x) => { if (t.includes(x.toLowerCase())) out.add(x); });
  for (const m of t.matchAll(/(easy|moderate|hard|extreme) to (easy|moderate|hard|extreme)/g)) {
    const a = TIERS.findIndex((x) => x.toLowerCase() === m[1]), b = TIERS.findIndex((x) => x.toLowerCase() === m[2]);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(TIERS[i]);
  }
  return [...out];
}
// lower case without accents, so "tour du mont blanc" finds "Tour du Mont Blanc" and "lukla" finds a stop on the route
const fold = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;

// count an event in GoatCounter (once its script has loaded; a blocked counter just counts nothing)
function track(name) {
  const go = () => window.goatcounter && window.goatcounter.count && window.goatcounter.count({ path: name, title: name, event: true });
  if (window.goatcounter && window.goatcounter.count) go(); else addEventListener("load", go, { once: true });
}

async function init() {
  const [data, manifest, plan] = await Promise.all([loadJSON("data/treks.json"), loadJSON("data/terrain/manifest.json"), loadJSON("data/plan.json").catch(() => null)]);
  DATA = data; MANIFEST = manifest; PLAN = plan;
  data.treks.forEach((t) => { INFO[t.id] = t; });
  // a shared link (?trek=<id>, as the trail pages use) opens straight on that trail's journey
  const linked = new URLSearchParams(location.search).get("trek");
  if (linked && INFO[linked]) { chosen = preview = shown = journeyId = linked; track(`trail-link/${linked}`); }
  const areas = areasOf(data.treks);
  await Promise.all([loadTrek(BRAND), loadTrek(chosen)]);
  GLOBE = new Globe(data.treks, areas);

  // picker: search and filters narrow the trails, then region, then trail
  const ALL = "*";                                        // the "All regions" entry, shown while a filter is on
  const groups = [...new Set(areas.map((a) => a.group))];
  const filter = { q: "", group: "", tier: "" };
  const filtering = () => !!(filter.q || filter.group || filter.tier);
  const groupOf = {}; areas.forEach((a) => { groupOf[a.name] = a.group; });
  const matches = (t) => (!filter.group || groupOf[t.area] === filter.group) && (!filter.tier || t._tiers.includes(filter.tier)) &&
    (!filter.q || filter.q.split(" ").every((w) => t._hay.includes(w)));
  data.treks.forEach((t) => {
    t._tiers = tiersOf(t.stats.difficulty);
    t._hay = fold([t.name, t.subtitle, t.area, t.country, t.region, ...t.segments.flatMap((s) => s.points.map((p) => p.name))].join(" "));
  });
  let visible = areas;                                    // regions with at least one matching trail, each with .m = its matches
  const inArea = (a) => a === ALL ? visible.flatMap((x) => x.m) : (visible.find((x) => x.name === a) || { m: [] }).m;
  let area = INFO[chosen].area;
  const trekDD = dropdown($("#dd-trek"), (id, done) => setPreview(id ?? chosen), (id) => { chosen = id; setPreview(id); updateGo(); });
  const areaDD = dropdown($("#dd-country"),
    (a, done) => { if (!done) setPreview(inArea(a)[0]?.id); else setPreview(trekDD.value || chosen); },
    (a) => pickArea(a));
  function pickArea(a, trekId) {
    area = a; chosen = trekId || inArea(a)[0].id; renderAreas(); renderTreks(); setPreview(chosen); updateGo();
  }
  const altOf = (t) => t.stats.maxAlt.split(" (")[0].split(" /")[0];
  const renderAreas = () => areaDD.render([
    ...(filtering() ? [{ value: ALL, label: "All regions", meta: plural(inArea(ALL).length, "trail") }] : []),
    ...visible.map((a) => ({ value: a.name, label: a.name, meta: `${a.group === "Around the world" ? a.countries : a.group} · ${plural(a.m.length, "trail")}` }))], area);
  const renderTreks = () => trekDD.render(inArea(area).map((t) => ({ value: t.id, label: t.name, meta: area === ALL ? `${t.area} · ${altOf(t)}` : altOf(t) })), chosen);
  let goTimer = 0;
  function updateGo(wait = 0) {
    const t = INFO[chosen];
    $("#pick-meta").innerHTML = `${esc(t.subtitle)} · ${esc(t.stats.duration)} · ${esc(t.stats.difficulty)}`;
    $("#trails").style.setProperty("--c", t.accent);
    clearTimeout(goTimer);
    goTimer = setTimeout(() => loadTrek(chosen).catch((e) => console.warn("trail", chosen, e)), wait);
  }
  // re-run the filters: keep the region and trail if they still match, otherwise move to the first that does
  function applyFilters(fromSearch) {
    visible = areas.map((a) => ({ ...a, m: a.treks.filter(matches) })).filter((a) => a.m.length);
    const n = visible.reduce((s, a) => s + a.m.length, 0);
    if (fromSearch && filter.q) area = ALL;
    if (area === ALL && !filtering()) area = INFO[chosen].area;          // filters cleared: back to the chosen trail's region
    else if (area !== ALL && !visible.some((a) => a.name === area)) area = ALL;
    const none = n === 0;
    $("#trails").classList.toggle("empty", none);
    $("#go").disabled = none;
    $$("#trails .dd > button").forEach((b) => { b.disabled = none; });
    $("#pick-count").innerHTML = filtering()
      ? (none ? "No trails match. " : `${n} of ${plural(data.treks.length, "trail")}. `) + `<button type="button" id="pick-clear">Clear filters</button>`
      : "";
    if (none) {
      $("#pick-meta").textContent = "Try another word, or clear the filters.";
      areaDD.render([], null); trekDD.render([], null);
      return;
    }
    if (!inArea(area).some((t) => t.id === chosen)) chosen = inArea(area)[0].id;
    renderAreas(); renderTreks(); setPreview(chosen); updateGo(fromSearch ? 400 : 0);
  }
  const chips = (el, opts, key) => {
    el.innerHTML = opts.map(([v, l]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${filter[key] === v}">${esc(l)}</button>`).join("");
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      filter[key] = b.dataset.v; [...el.querySelectorAll("button")].forEach((x) => x.setAttribute("aria-pressed", x === b));
      applyFilters(); track(`filter/${key}/${b.dataset.v || "all"}`);
    };
  };
  const renderChips = () => {
    chips($("#f-group"), [["", "Everywhere"], ...groups.map((g) => [g, g])], "group");
    chips($("#f-tier"), [["", "Any level"], ...TIERS.map((x) => [x, x])], "tier");
  };
  renderChips();
  const readQ = () => fold($("#pick-q").value).trim().replace(/\s+/g, " ");
  let qTimer = 0;
  $("#pick-q").addEventListener("input", () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { filter.q = readQ(); applyFilters(true); }, 120);
  });
  $("#pick-q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); clearTimeout(qTimer); filter.q = readQ(); applyFilters(true); if (inArea(area).length) $("#dd-trek button").focus(); }
    else if (e.key === "Escape" && e.target.value) { e.preventDefault(); e.target.value = ""; filter.q = ""; applyFilters(); }
  });
  function clearFilters() { filter.q = filter.group = filter.tier = ""; $("#pick-q").value = ""; renderChips(); applyFilters(); }
  $("#pick-count").addEventListener("click", (e) => { if (e.target.closest("#pick-clear")) { clearFilters(); $("#pick-q").focus(); } });
  applyFilters();

  // the sphere: region chips beside it
  $("#world-count").textContent = data.treks.length;
  $("#world-regions").innerHTML = ["India", "Nepal", "Around the world"].map((g) => `<div class="rg"><h4>${g}</h4><ul>${
    areas.filter((a) => a.group === g).map((a) => `<li><button type="button" data-area="${esc(a.name)}">${esc(a.name)}<small>${a.treks.length}</small></button></li>`).join("")}</ul></div>`).join("");
  const focusArea = (name) => { const a = areas.find((x) => x.name === name); globeFocus = a ? [a.lat, a.lon] : null; GLOBE.highlight(name); onScroll(); };
  $("#world-regions").addEventListener("mouseover", (e) => { const b = e.target.closest("button"); if (b) focusArea(b.dataset.area); });
  $("#world-regions").addEventListener("focusin", (e) => { const b = e.target.closest("button"); if (b) focusArea(b.dataset.area); });
  $("#world-regions").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (filtering()) clearFilters();
    pickArea(b.dataset.area);
    $("#trails").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  $("#go").addEventListener("click", async () => {
    const btn = $("#go"); btn.disabled = true;
    try { await loadTrek(chosen); } finally { btn.disabled = false; }
    journeyId = chosen; buildJourney(INFO[chosen]); collectSteps(); onScroll();
    history.replaceState(null, "", `?trek=${encodeURIComponent(chosen)}`);
    track(`begin/${chosen}`);
    $("#journey-start").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-replay]")) { startReplay(); return; }
    const ph = e.target.closest("[data-photos]"); if (ph) { openGallery(ph); return; }
    const sh = e.target.closest("[data-share]"); if (sh) { shareTrail(sh); return; }
    if (e.target.closest(".card-hide")) { setNotesHidden(true); return; }
    if (e.target.closest("#notes-show")) { setNotesHidden(false); return; }
    if (e.target.closest("#view-reset")) { wantYaw = wantTilt = 0; updateViewTools(); return; }
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    let href = a.getAttribute("href");
    if (href === "#journey-start" && !$(href)) href = "#trails";   // no trail begun yet: go to the picker to choose one
    const el = $(href); if (!el) return;
    e.preventDefault(); el.scrollIntoView({ behavior: "smooth", block: href === "#trails" ? "center" : "start" });
  });

  if (journeyId) buildJourney(INFO[journeyId]);   // only a shared link opens on a journey; otherwise it waits for "Begin the trail"
  collectSteps();
  applyViewOffset(); camera.updateProjectionMatrix();
  activate(treks[BRAND]);
  onScroll();
  camPos.copy(want.cam); camTgt.copy(want.tgt); curP = wantP; curSil = wantSil; curRoute = wantRoute; curLift = wantLift; curLiftX = wantLiftX; fadeCur = 1;
  initLookAround();
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onResize);
  addEventListener("orientationchange", () => setTimeout(onResize, 300));
  document.body.classList.add("ready");
  renderer.setAnimationLoop(frame);
  if (linked && INFO[linked]) requestAnimationFrame(() => $("#journey-start").scrollIntoView({ block: "center" }));
}

// share the trail's own page, which carries a preview card for WhatsApp, Instagram, X and Reddit
async function shareTrail(btn) {
  track(`share/${journeyId}`);
  const t = INFO[journeyId], url = new URL(`treks/${journeyId}/`, location.href).href;
  try {
    if (navigator.share) { await navigator.share({ title: `${t.name} trek`, text: `${t.name}: ${t.subtitle}. Walk it in 3D.`, url }); return; }
    await navigator.clipboard.writeText(url);
    btn.textContent = "Link copied";
  } catch (err) {
    if (err && err.name === "AbortError") return;   // closed the share sheet
    location.href = url;   // no share sheet or clipboard: open the page to copy its address
  }
  setTimeout(() => { btn.textContent = "Share this trail"; }, 2200);
}

// replay: redraw the whole route from the start, at walking pace along the trail, seen from the end view
const REPLAY_S = 9;
let replayAt = -1;
function startReplay() {
  replayAt = clock.elapsedTime;
  $$("[data-replay]").forEach((b) => { b.textContent = "Replaying…"; b.disabled = true; });
}
function stopReplay() {
  if (replayAt < 0) return;
  replayAt = -1;
  $$("[data-replay]").forEach((b) => { b.textContent = "Replay the trek"; b.disabled = false; });
}
// progress P (segment + fraction) at a share of the total distance
function progressAt(T, f) {
  const d = f * T.totalKm;
  for (let si = 0; si < T.segs.length; si++) {
    const S = T.segs[si], len = S.cum.at(-1);
    if (d <= S.offset + len || si === T.segs.length - 1) {
      const x = clamp(d - S.offset, 0, len);
      let i = 1; while (i < S.cum.length - 1 && S.cum[i] < x) i++;
      const a = S.cum[i - 1], b = S.cum[i];
      return si + (i - 1 + (b > a ? (x - a) / (b - a) : 0)) / (S.pts.length - 1);
    }
  }
  return T.segs.length;
}

/* -------------------------------------------- photos of each landmark */
// data/photos/<id>.json lists freely licensed Wikimedia Commons photos per stop (tools/fetch_photos.py);
// the images load from Commons' own servers and each is shown with its author and licence
const photoSets = {};
let galleryOpen = false;
function photosFor(id) {
  return (photoSets[id] ||= loadJSON(`data/photos/${id}.json`).catch(() => ({})));
}
const commonsName = (f) => f.replace(/ /g, "_");
function photoURL(ph, want) {
  const n = encodeURIComponent(commonsName(ph.f));
  return ph.w > want ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${ph.p}/${n}/${want}px-${n}`
    : `https://upload.wikimedia.org/wikipedia/commons/${ph.p}/${n}`;
}
async function addPhotoButtons(t) {
  const P = await photosFor(t.id);
  if (journeyId !== t.id) return;
  $$("#journey [data-stop]").forEach((sec) => {
    const set = P[sec.dataset.stop], c = sec.querySelector(".card");
    if (!set || !set.length || c.querySelector("[data-photos]")) return;
    c.insertAdjacentHTML("beforeend", `<button type="button" class="photo-btn" data-photos>
      <span class="photo-peek" aria-hidden="true">${set.slice(0, 3).map((ph) => `<img src="${photoURL(ph, 330)}" alt="" loading="lazy" decoding="async">`).join("")}</span>
      View photos<small>${set.length}</small></button>`);
  });
}

function openGallery(btn) {
  const sec = btn.closest("[data-stop]"), t = INFO[journeyId];
  photosFor(t.id).then((P) => {
    const set = P[sec.dataset.stop]; if (!set) return;
    const p = t.segments[+sec.dataset.seg].points[+sec.dataset.wp];
    showGallery({ name: p.name, kicker: `${t.name} · Stop ${sec.dataset.n} · ${fmt(p.alt)} m`, set, accent: t.accent, from: btn });
  });
}

function showGallery({ name, kicker, set, accent, from }) {
  if (galleryOpen) return;
  galleryOpen = true;
  const big = innerWidth * Math.min(devicePixelRatio || 1, 2) > 1400 ? 1920 : 1280;
  const g = document.createElement("div");
  g.id = "gallery"; g.setAttribute("role", "dialog"); g.setAttribute("aria-modal", "true"); g.setAttribute("aria-label", `Photos of ${name}`);
  g.style.setProperty("--c", accent);
  g.innerHTML = `
    <div class="g-stage" aria-live="polite">${set.map((ph, i) => `<figure class="g-slide" data-i="${i}"><img alt="${esc(name)}, photo ${i + 1} of ${set.length}" decoding="async"></figure>`).join("")}</div>
    <div class="g-shade" aria-hidden="true"></div>
    <header class="g-head"><p class="g-kicker">${esc(kicker)}</p><h2>${esc(name)}</h2></header>
    <button type="button" class="g-close" aria-label="Close the photos">Close<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg></button>
    ${set.length > 1 ? `<button type="button" class="g-nav prev" aria-label="Previous photo"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button>
    <button type="button" class="g-nav next" aria-label="Next photo"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button>` : ""}
    <footer class="g-foot">
      <p class="g-credit"></p>
      ${set.length > 1 ? `<div class="g-thumbs">${set.map((ph, i) => `<button type="button" style="--d:${i}" aria-label="Photo ${i + 1}"><img src="${photoURL(ph, 330)}" alt="" decoding="async"></button>`).join("")}</div>` : ""}
      <span class="g-count"></span>
    </footer>`;
  document.body.append(g);
  const slides = [...g.querySelectorAll(".g-slide")], thumbs = [...g.querySelectorAll(".g-thumbs button")];
  let cur = -1;
  const load = (i) => { const img = slides[i].querySelector("img"); if (!img.src) img.src = photoURL(set[i], big); return img; };
  function go(i) {
    i = (i + set.length) % set.length;
    if (i === cur) return;
    cur = i;
    const img = load(i);
    load((i + 1) % set.length);   // the next one is ready before it's asked for
    slides.forEach((s, k) => s.classList.toggle("on", k === i));
    // each photo fades in only once it has arrived, so it never draws in line by line
    const show = () => slides[i].classList.add("loaded");
    if (img.complete && img.naturalWidth) show(); else { img.onload = show; img.onerror = show; }
    thumbs.forEach((b, k) => b.setAttribute("aria-current", k === i));
    const ph = set[i];
    g.querySelector(".g-credit").innerHTML = `Photo: ${esc(ph.a)} · ${esc(ph.l)} · <a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(commonsName(ph.f))}" target="_blank" rel="noopener">Wikimedia Commons</a>`;
    g.querySelector(".g-count").textContent = `${i + 1} / ${set.length}`;
    thumbs[i]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }
  function close() {
    if (!g.classList.contains("in")) return;
    g.classList.remove("in"); document.body.classList.remove("gallery-open");
    clock.getDelta(); renderer.setAnimationLoop(frame); galleryOpen = false;
    removeEventListener("keydown", key, true);
    setTimeout(() => g.parentNode && g.parentNode.removeChild(g), 700);
    from?.focus({ preventScroll: true });
  }
  function key(e) {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(cur + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(cur - 1); }
    else if (e.key === "Tab") {   // keep focus inside the photos
      const f = [...g.querySelectorAll("button, a")], a = f.indexOf(document.activeElement);
      if (e.shiftKey && a <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && a === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  }
  g.addEventListener("click", (e) => {
    if (e.target.closest(".g-close")) close();
    else if (e.target.closest(".g-nav.prev")) go(cur - 1);
    else if (e.target.closest(".g-nav.next")) go(cur + 1);
    else { const b = e.target.closest(".g-thumbs button"); if (b) go(thumbs.indexOf(b)); }
  });
  // swipe between photos on a touch screen, or down to close; the page behind doesn't scroll
  let sx = null, sy = 0;
  g.addEventListener("pointerdown", (e) => { if (!e.target.closest("button, a")) { sx = e.clientX; sy = e.clientY; } });
  g.addEventListener("pointerup", (e) => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) go(cur + (dx < 0 ? 1 : -1));
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) close();
  });
  g.addEventListener("pointercancel", () => { sx = null; });
  g.addEventListener("touchmove", (e) => { if (!e.target.closest(".g-thumbs")) e.preventDefault(); }, { passive: false });
  g.addEventListener("wheel", (e) => { if (!e.target.closest(".g-thumbs")) e.preventDefault(); }, { passive: false });
  addEventListener("keydown", key, true);
  go(0);
  // the site fades back first, then the photos come forward
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.body.classList.add("gallery-open"); g.classList.add("in");
    g.querySelector(".g-close").focus({ preventScroll: true });
  }));
  // once the site has faded, stop drawing the 3D scene behind it
  setTimeout(() => { if (galleryOpen) renderer.setAnimationLoop(null); }, 900);
  track(`photos/${journeyId}/${name}`);
}

/* ------------------------------------------- looking around on the journey */
const phoneUI = () => matchMedia("(max-width: 820px), (max-height: 520px) and (orientation: landscape)").matches;
const sideways = () => matchMedia("(max-height: 520px) and (orientation: landscape)").matches;
let hintShown = false, hintTimer = 0, toolsInJourney = false;
function setNotesHidden(h, dir = -1) {
  if (h === notesHidden) return;
  notesHidden = h;
  document.body.style.setProperty("--off", dir > 0 ? "110%" : "-110%");
  document.body.classList.toggle("notes-hidden", h);
  if (h && !hintShown) {   // once: say what you can do now
    hintShown = true;
    const el = $("#view-hint");
    el.textContent = "Scroll to walk · drag sideways to turn, then up or down to tilt";
    el.classList.add("on"); clearTimeout(hintTimer);
    hintTimer = setTimeout(() => el.classList.remove("on"), 4500);
  }
  if (!h) $("#view-hint").classList.remove("on");
  onScroll();
}
function updateViewTools(inJ = toolsInJourney) {
  const hh = `${$("#hud").offsetHeight}px`;   // sit just above the altitude panel, whatever its size on this screen
  if (inJ && document.body.style.getPropertyValue("--hud-h") !== hh) document.body.style.setProperty("--hud-h", hh);
  toolsInJourney = inJ;
  const turned = Math.abs(wantYaw) > 0.05 || Math.abs(wantTilt) > 0.03;
  $("#notes-show").hidden = !notesHidden;
  $("#view-reset").hidden = !turned;
  $("#view-tools").classList.toggle("on", inJ && (notesHidden || turned));
}
// on the journey, a sideways drag turns the map around the view (vertical drags still scroll);
// on a phone, a sideways swipe on a note puts the notes away
function initLookAround() {
  let g = null;
  $("#journey").addEventListener("pointerdown", (e) => {
    if (g || e.button > 0 || e.target.closest("button, a, .route-map")) return;
    const card = e.target.closest(".card");
    if (card && !phoneUI()) return;   // on a computer the text stays selectable
    if (!card && e.pointerType === "mouse") e.preventDefault();   // no text selection while dragging the map
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, card, mode: null, yaw0: wantYaw, tilt0: wantTilt };
  });
  addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.mode) {
      if (e.pointerType === "mouse" && !g.card && Math.hypot(dx, dy) > 8) { g.mode = "turn"; g.x = e.clientX; g.y = e.clientY; return; }
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) { g = null; return; }   // a scroll
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      g.mode = g.card ? "swipe" : "turn"; g.x = e.clientX; g.y = e.clientY;   // start from here, so it doesn't jump
      if (g.mode === "swipe") g.card.style.transition = "none";
      return;
    }
    const d = e.clientX - g.x;
    if (g.mode === "turn") {   // sideways turns; once turning, up and down tilts (finger up = lower, toward the peaks)
      wantYaw = g.yaw0 - d / Math.min(VW, 900) * Math.PI;
      wantTilt = clamp(g.tilt0 - (e.clientY - g.y) / Math.min(VH, 900) * 1.6, TILT_MIN, TILT_MAX);
      updateViewTools();
    }
    else {
      g.card.style.transform = `translateX(${d.toFixed(1)}px)`;
      g.card.style.opacity = (1 - Math.min(0.8, Math.abs(d) / g.card.offsetWidth)).toFixed(2);
    }
  });
  const end = (e) => {
    if (!g || e.pointerId !== g.id) return;
    if (g.mode === "swipe") {
      const d = e.clientX - g.x, c = g.card;
      c.style.transition = c.style.transform = c.style.opacity = "";
      if (e.type === "pointerup" && Math.abs(d) > Math.min(80, c.offsetWidth * 0.25)) setNotesHidden(true, Math.sign(d));
    }
    g = null;
  };
  // while turning, a finger moving up or down tilts the map instead of scrolling the page
  // (a sideways start claims the whole gesture before the browser can begin scrolling; a vertical start scrolls as usual)
  // Only on the journey, so the rest of the page scrolls without waiting on this, and only for a clearly sideways
  // start: a finger's first wobble is often a few pixels sideways, and cancelling it would freeze the scroll in iOS Safari.
  $("#journey").addEventListener("touchmove", (e) => {
    if (!g || !e.cancelable) return;
    const t = e.touches[0], dx = Math.abs(t.clientX - g.x), dy = Math.abs(t.clientY - g.y);
    if (g.mode || (dx > 8 && dx > dy * 1.3)) e.preventDefault();
  }, { passive: false });
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}

let previewTimer = 0;
function setPreview(id) {
  if (!id || id === preview) return;
  preview = id; GLOBE && GLOBE.highlight(INFO[id].area, id);
  clearTimeout(previewTimer);
  // wait a beat so skimming the list doesn't download every trail
  previewTimer = setTimeout(() => loadTrek(id).then(() => { if (preview === id) { shown = id; onScroll(); } }, (e) => console.warn("trail", id, e)), treks[id] ? 0 : 160);
  onScroll();
}

function activate(T) {
  if (current === T) return;
  if (current) { current.group.visible = false; current.labels.forEach((l) => (l.el.style.display = "none")); }
  current = T; T.group.visible = true; T.loadTextures(); T.labels.forEach((l) => (l.el.style.display = ""));
  const az = THREE.MathUtils.degToRad(T.biome.sun);
  const span = Math.max(T.W, T.H);
  sun.position.set(Math.sin(az) * span, span * 0.85, Math.cos(az) * span);
  sun.target.position.set(0, 0, 0);
  $("#hud-trek").textContent = T.info.name;
  if (T.segs.length) drawProfile(T);
}

function onScroll() {
  const y = innerHeight * 0.5;
  const centers = steps.map((s) => { const r = s.el.getBoundingClientRect(); return r.top + r.height / 2; });
  let i = 0;
  while (i < steps.length - 1 && centers[i + 1] <= y) i++;
  const A = steps[i], B = steps[Math.min(i + 1, steps.length - 1)];
  let t = A === B ? 0 : clamp((y - centers[i]) / (centers[i + 1] - centers[i]), 0, 1);
  if (centers[0] > y) t = 0;
  t = smooth(t);
  const a = stateOf(A.el), b = stateOf(B.el);
  if (a.T === b.T) {
    want.cam.lerpVectors(a.cam, b.cam, t); want.tgt.lerpVectors(a.tgt, b.tgt, t);
    wantP = a.P + (b.P - a.P) * t; wantSil = a.sil + (b.sil - a.sil) * t; wantRoute = a.route + (b.route - a.route) * t; wantHour = a.hour + (b.hour - a.hour) * t;
    const la = liftOf(A), lb = A === B ? la : liftOf(B);
    wantLiftX = la[0] + (lb[0] - la[0]) * t; wantLift = la[1] + (lb[1] - la[1]) * t;
    fadeWant = 0; pending = a.T;
  } else {
    // crossing between treks: fade out, swap terrain, fade in
    const S = t < 0.5 ? a : b;
    want.cam.copy(S.cam); want.tgt.copy(S.tgt); wantP = S.P; wantSil = S.sil; wantRoute = S.route; wantHour = S.hour;
    [wantLiftX, wantLift] = liftOf(t < 0.5 ? A : B);
    fadeWant = 1 - Math.abs(t - 0.5) * 2; pending = S.T;
  }
  const doc = document.documentElement;
  const inJ = ["overview", "segment", "wp", "end"].includes((t < 0.5 ? A : B).kind);
  if (notesHidden && inJ) wantLift = wantLiftX = 0;   // nothing covers the screen, so keep the scene centred
  if (!inJ) wantYaw = wantTilt = 0;                 // leaving the journey straightens the view again
  updateViewTools(inJ);
  $("#progress-bar").style.width = `${(scrollY / (doc.scrollHeight - innerHeight)) * 100}%`;
  hudStep = t < 0.5 ? A : B;
  steps.forEach((s) => s.el.classList.toggle("here", s === hudStep));   // on a phone only this step's note shows, pinned
  const inJourney = ["overview", "segment", "wp", "end"].includes(hudStep.kind);
  $("#hud").classList.toggle("hidden", !inJourney || hudCovers());
  $("#topbar").classList.toggle("solid", scrollY > innerHeight * 0.6);
  $$("#topbar nav a").forEach((n) => n.classList.toggle("active",
    (n.dataset.s === "idea" && ["idea", "pillars"].includes(hudStep.kind)) || (n.dataset.s === "world" && ["globe", "picker"].includes(hudStep.kind)) || (n.dataset.s === "journey" && inJourney)));
}

// the altitude panel steps aside wherever it would sit over text: a journey note that scrolls with the page
// (the overview, plan and trail's-end cards; a phone's pinned stop notes are already kept clear of it), or the footer
function hudCovers() {
  const h = $("#hud").getBoundingClientRect(), pad = 8;
  const over = (r) => r.bottom > h.top - pad && r.top < h.bottom + pad && r.right > h.left - pad && r.left < h.right + pad;
  if (over($("#credits .credits-inner").getBoundingClientRect())) return true;
  return $$("#journey .card").some((c) => getComputedStyle(c).position !== "fixed" && over(c.getBoundingClientRect()));
}

function applyViewOffset() {
  camera.fov = VW / VH < 0.8 ? 62 : 42;
  if (curLift || curLiftX) camera.setViewOffset(VW, VH, -curLiftX * VW, curLift * VH, VW, VH);
  else camera.clearViewOffset();
  lastLift = curLift; lastLiftX = curLiftX;
}
function onResize() {
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
  if (w !== VW || h !== VH) {   // a real size change (rotation, window resize), not the address bar sliding
    VW = w; VH = h;
    camera.aspect = VW / VH; applyViewOffset(); camera.updateProjectionMatrix();
    renderer.setSize(VW, VH, false);
    [...Object.values(treks), GLOBE].filter(Boolean).forEach((T) => {
      T.segs.forEach((S) => S.mats.forEach((m) => m.resolution.set(VW, VH)));
      (T.extraTrails || []).forEach((m) => m.resolution.set(VW, VH));
    });
  }
  onScroll();
}
// don't draw while the tab is in the background: saves battery, and mobile browsers are less likely to drop the page
document.addEventListener("visibilitychange", () => {
  if (!document.body.classList.contains("ready")) return;
  if (document.hidden) renderer.setAnimationLoop(null);
  else if (!galleryOpen) { clock.getDelta(); renderer.setAnimationLoop(frame); }
});

const v = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), time = clock.elapsedTime;
  const k = 1 - Math.exp(-dt * 4.5);

  // when the screen is dark, swap terrain and snap the camera
  if (pending && pending !== current && fadeCur > 0.85) {
    activate(pending); if (time > 4) curHour = wantHour; camPos.copy(want.cam); camTgt.copy(want.tgt); curP = wantP; curSil = wantSil; curRoute = wantRoute; curLift = wantLift; curLiftX = wantLiftX;
  }
  const crossing = pending && pending !== current;
  fadeCur += ((crossing ? 1 : fadeWant) - fadeCur) * (crossing ? 1 - Math.exp(-dt * 10) : k);
  $("#fade").style.opacity = fadeCur.toFixed(3);

  camPos.lerp(want.cam, k); camTgt.lerp(want.tgt, k);
  curP += (wantP - curP) * k; curSil += (wantSil - curSil) * k; curRoute += (wantRoute - curRoute) * k; curHour += (wantHour - curHour) * (1 - Math.exp(-dt * (time < 9 ? 0.7 : 2.2)));
  curLift += (wantLift - curLift) * k; curLiftX += (wantLiftX - curLiftX) * k;
  if (replayAt >= 0) {
    const e = (time - replayAt) / REPLAY_S;
    if (!hudStep || hudStep.kind !== "end" || current.info.id !== journeyId || e >= 1) stopReplay();
    else curP = progressAt(current, e < 0.05 ? 0 : (e - 0.05) / 0.95);   // a short beat on the empty map first
  }
  if (Math.abs(curLift - lastLift) > 1e-4 || Math.abs(curLiftX - lastLiftX) > 1e-4) { applyViewOffset(); camera.updateProjectionMatrix(); }
  const sway = new THREE.Vector3(Math.sin(time * 0.15) * 0.35, Math.sin(time * 0.11) * 0.12, Math.cos(time * 0.13) * 0.35);
  const kt = 1 - Math.exp(-dt * 12);
  curYaw += (wantYaw - curYaw) * kt; curTilt += (wantTilt - curTilt) * kt;
  // the user's turn and tilt: swing the camera around the point it looks at, never down below the horizon
  v.copy(camPos).sub(camTgt).applyAxisAngle(THREE.Object3D.DEFAULT_UP, curYaw);
  if (Math.abs(curTilt) > 1e-4) {
    const r = v.length(), flat = Math.hypot(v.x, v.z) || 1e-6;
    const el = clamp(Math.atan2(v.y, flat) - curTilt, MIN_ELEV, 1.4);
    const f = Math.cos(el) * r / flat;
    v.set(v.x * f, Math.sin(el) * r, v.z * f);
  }
  camera.position.copy(camTgt).add(v).add(sway);
  if (current === GLOBE) {   // light the sphere from over the viewer's shoulder, whichever side it is turned to
    sun.position.copy(camera.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP, 0.7).add(v2.set(0, 8, 0));
  }
  const floor = current.heightAt(camera.position.x, camera.position.z) + 0.6;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(camTgt);

  current.setProgress(curP, curRoute);
  current.setSilhouette(curSil * 0.92);
  const span = Math.max(current.W, current.H), sky = light(curHour, dt, camera, camTgt, span, curLift, renderer);
  paint.ridges.value = current === GLOBE ? 0 : 1;
  if (current.walls) current.walls.emissive.setRGB(1, 0.55, 0.16).multiplyScalar(sky.night[0] * 1.6);   // windows come on after dark
  fly(birds, current.top, camera, span / 20, sky.night[0] < 0.5);
  if (fadeCur > 0.01) $("#fade").style.background = css(sky.haze);
  const bs = clamp(camera.position.distanceTo(current.beacon.position) * 0.018, 0.4, 3);
  current.beacon.scale.setScalar(bs);
  current.halo.scale.setScalar(1 + Math.sin(time * 3) * 0.25);

  // HUD readout
  const S = current.segs[current.headSeg ?? 0];
  if (S) {
    const i = clamp(current.headIndex ?? 0, 0, S.R.line.length - 1);
    const alt = S.R.line[i][2];
    $("#hud-alt").textContent = `${fmt(alt)} m`;
    const dot = $("#hud-profile .dot");
    if (dot) {
      const d = `M${current.px(S.offset + S.cum[i]).toFixed(1)},${current.py(alt).toFixed(1)}h0`;
      dot.setAttribute("d", d); dot.setAttribute("stroke", S.color); $("#hud-profile .dot-ring").setAttribute("d", d);
    }
    const hs = hudStep;
    let place = current.info.region;
    if (hs && hs.kind === "wp") place = current.info.segments[+hs.el.dataset.seg].points[+hs.el.dataset.wp].name;
    else if (hs && hs.kind === "segment") place = current.info.segments[+hs.el.dataset.seg].name;
    $("#hud-place").textContent = place;
  }

  // labels: waypoints only on the journey, peaks fade out in silhouette
  const curName = hudStep && hudStep.kind === "wp" && current.info.id === journeyId
    ? current.info.segments[+hudStep.el.dataset.seg].points[+hudStep.el.dataset.wp].name : null;
  const atEnd = hudStep && hudStep.kind === "end" && current.info.id === journeyId;
  // looking around (notes away or the map turned): show every stop on the route clearly, wherever the view points
  const exploring = (notesHidden || Math.abs(curYaw) > 0.05 || Math.abs(curTilt) > 0.03) && current.info.id === journeyId && curRoute > 0.5;
  for (const L of current.labels) {
    v.copy(L.pos).project(camera);
    L.sx = (v.x + 1) / 2 * VW; L.sy = (1 - v.y) / 2 * VH;
    const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    const dist = camera.position.distanceTo(L.pos);
    let o = vis ? clamp(1.4 - dist / (Math.max(current.W, current.H) * 1.6), 0.55, 1) : 0;
    if (L.kind === "region") {
      const facing = v2.copy(L.pos).normalize().dot(v3.copy(camera.position).normalize());
      o = vis ? clamp((facing - 0.25) / 0.3, 0, 1) * (L.area ? (L.hi ? 1 : 0) : 1) : 0;
      L.sx = (v.x + 1) / 2 * VW; L.sy = (1 - v.y) / 2 * VH;
    } else if (L.kind === "village" || L.kind === "sight" || L.kind === "trail") {
      const near = Math.max(current.W, current.H) * (L.kind === "trail" ? 0.65 : 0.55) * (L.minor ? 0.45 : 1);
      o = vis ? clamp((near - dist) / (near * 0.35), 0, 0.9) * curRoute : 0;
    } else if (L.kind === "wp") {
      if (atEnd) o = vis ? 0.9 : 0;
      o *= curRoute;
      const S2 = current.segs[L.si];
      const reached = L.si < current.headSeg || (L.si === current.headSeg && S2.R.waypoints[L.wi].i <= (current.headIndex ?? 0) + 2);
      if (exploring) o = vis ? Math.max(o, 0.85 * curRoute) : 0;
      if (!reached) o *= exploring ? 0.75 : 0.35;
    } else o *= 1 - curSil;
    const isCur = L.name === curName;
    L.el.classList.toggle("current", isCur);
    if (isCur) o = vis ? curRoute : 0;
    o *= 1 - fadeCur;
    L.el.style.opacity = o.toFixed(2);
    L.el.style.transform = `translate(${((v.x + 1) / 2 * VW).toFixed(1)}px, ${((1 - v.y) / 2 * VH).toFixed(1)}px) translate(-50%, -100%)`;
    L.el.style.zIndex = isCur || L.hi ? 2 : 1;
    L.o = o;
  }
  if (atEnd || exploring) {   // stops can crowd together: keep the current one, then the first of any that overlap
    const shownL = [];
    current.labels.filter((L) => L.kind === "wp" && L.o > 0.05).sort((a, b) => (b.name === curName) - (a.name === curName)).forEach((L) => {
      if (shownL.some((S) => Math.abs(S.sx - L.sx) < 110 && Math.abs(S.sy - L.sy) < 30)) L.el.style.opacity = 0;
      else shownL.push(L);
    });
  }
  if (current === GLOBE) {   // hide sphere labels that would sit on top of a more important one
    const shownL = [];
    [...current.labels].filter((L) => L.o > 0.05).sort((a, b) => (b.hi ? 1e3 : b.prio) - (a.hi ? 1e3 : a.prio)).forEach((L) => {
      if (shownL.some((S) => Math.abs(S.sx - L.sx) < 120 && Math.abs(S.sy - L.sy) < 34)) L.el.style.opacity = 0;
      else shownL.push(L);
    });
  }

  renderer.render(scene, camera);
}

init().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML("beforeend", `<div id="error"><div><h2>Could not load the terrain</h2><p>${esc(err.message)}. If you opened index.html directly from disk, serve the folder instead, for example: <code>python3 -m http.server</code></p></div></div>`);
});
