// The mountains. One WebGL canvas that moves between two places: the road of milestones on the home page, where the
// ground morphs from one trail to the next, and the map pane of a trail, where a walker follows the route.
// All sunlight is baked into the surface images by tools/bake_light.py, so nothing here needs lights on the terrain.
import * as THREE from "../vendor/three/three.module.min.js";
import { Line2 } from "../vendor/three/lines/Line2.js";
import { LineGeometry } from "../vendor/three/lines/LineGeometry.js";
import { LineMaterial } from "../vendor/three/lines/LineMaterial.js";
import { hour } from "./hours.js";

const EXAG = 1.3, SPAN = 20;            // vertical exaggeration; every trail's longer side is 20 units
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const TOUCH = matchMedia("(pointer: coarse)").matches;

const get = async (url, how) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r[how](); };
export const getJSON = (url) => get(url, "json");
const getHeights = async (url) => new Uint16Array(await get(url, "arrayBuffer"));

/* ------------------------------------------------------------- the ground */
// The sky is the same function in the backdrop and in the far ground, so mountains dissolve into it without a seam.
// It is painted in layers: a graded sky with brush streaks, a sun or moon, and three far ridges, each paler than the last.
const SKY = `
  uniform vec2 res; uniform float horizon, time, night, pan; uniform vec3 top, mid, low, haze, light, shade; uniform vec2 sun;
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float grain(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ return grain(p) * .55 + grain(p * 2.1 + 7.) * .28 + grain(p * 4.3 + 3.) * .17; }
  vec3 sky(){
    vec2 u = gl_FragCoord.xy / res; float asp = res.x / res.y, x = u.x * asp;
    float y = (u.y - horizon) / (1. - horizon);
    float stroke = fbm(vec2(x * 1.6 + pan, u.y * 26.)) - .5;
    float g = y + stroke * .16;
    vec3 c = mix(low, mid, smoothstep(.0, .5, g)); c = mix(c, top, smoothstep(.36, 1., g));
    vec2 d = (u - vec2(sun.x, horizon + sun.y * (1. - horizon))) * vec2(asp, 1.); float r = length(d);
    float day = 1. - night;
    c += (light * .5) * exp(-r * 3.2) * day * .55;
    // long thin clouds, lit from below
    float k = smoothstep(.56, .8, fbm(vec2(x * 1.1 + pan + time * .006, u.y * 7. - time * .002))) * smoothstep(.02, .3, y) * smoothstep(1.1, .5, y);
    c = mix(c, mix(low, vec3(1.), .25) , k * .5 * (1. - night * .75));
    c = mix(c, mix(low, vec3(1., .96, .86), .82), smoothstep(.062, .056, r + stroke * .004) * day);
    vec2 md = (u - vec2(.8, .8)) * vec2(asp, 1.); c = mix(c, vec3(.96, .95, .88), smoothstep(.034, .031, length(md)) * smoothstep(.034, .040, length(md + vec2(.016, -.010))) * smoothstep(.6, 1., night));
    for (int i = 0; i < 3; i++) {
      float f = float(i), X = x * (1.5 + f * .7) + pan * (1. + f * .8) + f * 13.7;
      float peak = 1. - abs(grain(vec2(X, f)) * 2. - 1.); 
      float h = horizon + (.17 - f * .055) * (.35 + peak) * (1. - horizon) + (grain(vec2(X * 5., f)) - .5) * .022 + (grain(vec2(X * 19., f)) - .5) * .007;
      vec3 rc = mix(low, mix(haze * .75, shade * .62, .55), .30 + f * .17);
      rc = mix(rc, haze, smoothstep(0., .14, h - u.y) * .75);
      c = mix(c, rc, smoothstep(-.0016, .0016, h - u.y));
    }
    return c;
  }`;
// The ground is graded like gouache: a few flat tones with rough edges, warm where the sun reaches, blue-violet where it doesn't.
const GROUND = `
  uniform float near, far, line, mist;
  varying vec2 vUv; varying float vH; varying float vDist;
  ${SKY}
  vec3 ground(vec3 c){
    float close = 1. - smoothstep(4., 15., vDist);
    if (close > 0.) c *= 1. + ((grain(vUv * 900.) - .5) * .2 + (grain(vUv * 2300.) - .5) * .22) * close;
    float lum = dot(c, vec3(.3, .59, .11));
    float dab = grain(vUv * vec2(210., 150.)) * .6 + grain(vUv * vec2(520., 430.)) * .4 - .5;
    float L = clamp(lum + dab * .13, 0., .999) * 6., tone = (floor(L) + smoothstep(.25, .75, fract(L)) + .15) / 6.;
    c = mix(c, c * tone / max(lum, .04), .62);
    c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1.18);
    // the edge of sunlight on the slope
    float lit = smoothstep(line - .09, line + .09, vH + dab * .12), sunny = smoothstep(.14, .62, tone) * lit;
    vec3 dark = c * shade + shade * .035, warm = c * light;
    c = mix(dark, warm, sunny);
    c += light * vec3(.30, .10, .06) * lum * lit * (1. - smoothstep(.0, .35, vH - line)) * step(-.35, line);
    vec2 q = abs(vUv - .5) * 2.; float r = pow(pow(q.x, 4.) + pow(q.y, 4.), .25);
    // mist lies in the valleys and over the edges of the sheet, and drifts
    float drift = fbm(vUv * 7. + vec2(time * .018, -time * .007)) - .5;
    float edge = smoothstep(.66, .97, r + drift * .34);
    float low_ = mist * (1. - smoothstep(.02, .30, vH + drift * .5));
    vec3 cloud = mix(haze, low, .22 + drift * .5);
    c = mix(c, cloud, max(low_, 0.) * .85);
    float away = max(smoothstep(near, far, vDist), smoothstep(.90, 1., r + drift * .12));
    c = mix(c, cloud, edge);
    return away > .001 ? mix(c, sky(), away) : c;
  }`;

class Ground {
  constructor(meta, heights) {
    const { w, h } = meta;
    Object.assign(this, meta, { data: heights });
    this.S = SPAN / Math.max(this.W, this.H);
    this.sx = this.W * this.S; this.sz = this.H * this.S;
    let lo = 1e9; for (let i = 0; i < heights.length; i++) if (heights[i] < lo) lo = heights[i];
    this.lo = lo; this.k = EXAG * this.S / 1000; let hi = 0; for (let i = 0; i < heights.length; i++) if (heights[i] > hi) hi = heights[i]; this.high = Math.max((hi - lo) * this.k, .01);
    this.y = new Float32Array(w * h);
    for (let i = 0; i < this.y.length; i++) this.y[i] = (heights[i] - lo) * this.k;
  }
  xz(lon, lat) { return [((lon - this.west) / (this.east - this.west) - .5) * this.sx, ((this.north - lat) / (this.north - this.south) - .5) * this.sz]; }
  at(x, z) {
    const { w, h, y } = this, c = clamp((x / this.sx + .5) * (w - 1), 0, w - 1.001), r = clamp((z / this.sz + .5) * (h - 1), 0, h - 1.001);
    const c0 = c | 0, r0 = r | 0, fc = c - c0, fr = r - r0, i = r0 * w + c0;
    return (y[i] * (1 - fc) + y[i + 1] * fc) * (1 - fr) + (y[i + w] * (1 - fc) + y[i + w + 1] * fc) * fr;
  }
  point(lon, lat, lift = 0) { const [x, z] = this.xz(lon, lat); return V(x, this.at(x, z) + lift, z); }
  // 0 in the middle, 1 at the edge, the same shape the shader fades with
  edge(x, z) { return (Math.abs(x / this.sx * 2) ** 5 + Math.abs(z / this.sz * 2) ** 5) ** .2; }
}

/* --------------------------------------------------------------- the scene */
export class Land {
  constructor(labels) {
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    this.labelsEl = labels;
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.6 : 2));
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(36, 1, .1, 200);
    this.shared = { res: { value: new THREE.Vector2(1, 1) }, horizon: { value: .5 }, near: { value: 20 }, far: { value: 44 }, time: { value: 0 }, pan: { value: 0 }, line: { value: 1 }, mist: { value: 0 }, night: { value: 1 }, sun: { value: new THREE.Vector2() } };
    ["top", "mid", "low", "haze", "light", "shade"].forEach((k) => { this.shared[k] = { value: new THREE.Vector3() }; });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.shared, depthTest: false, depthWrite: false,
      vertexShader: "void main(){ gl_Position = vec4(position.xy, 1., 1.); }", fragmentShader: `${SKY} void main(){ vec3 c = sky(); vec2 p = gl_FragCoord.xy / res.y * 95., i = floor(p); float s = hash(i), y = gl_FragCoord.y / res.y;
        if (night > .05 && s > .955 && y > horizon + .17) { vec2 o = vec2(hash(i + 3.), hash(i + 9.)) * .7 + .15; c += vec3(1., .95, .85) * smoothstep(.16 * s, 0., length(fract(p) - o)) * night * (.55 + .45 * sin(time * 1.3 + s * 900.)) * smoothstep(horizon + .15, horizon + .4, y); }
        gl_FragColor = vec4(c, 1.); }` }));
    back.frustumCulled = false; back.renderOrder = -10; this.scene.add(back);
    this.soft = new THREE.HemisphereLight(0xffffff, 0x8a7a66, 2.2); this.scene.add(this.soft);
    this.sun = new THREE.DirectionalLight(0xffffff, 2); this.sun.position.set(-6, 6, 3); this.scene.add(this.sun);
    this.flock();

    this.small = new Map(); this.wanted = null; this.shown = null; this.queue = null;
    this.mode = "road"; this.labels = [];
    this.now = { p: 0, over: 1, yaw: 0, zoom: 1, hour: 0 }; this.goal = { p: 0, over: 1, yaw: 0, zoom: 1, hour: 0 }; this.pace = 3;
    this.head = 0; this.headGoal = 0; this.t = 0; this.visible = true; this.hold = false; this.dirty = 3;
    this.buildMorph();
    this.ro = new ResizeObserver(() => this.resize());
    this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    this.canvas.addEventListener("webglcontextrestored", () => { this.dirty = 3; });
    let last = performance.now();
    const loop = (t) => {
      requestAnimationFrame(loop); const gap = t - last, dt = Math.min(.05, gap / 1000); last = t;
      // a slow device gets a slightly softer picture instead of a stuttering one
      if (this.visible && gap < 400) { this.slow = (this.slow || 16) * .97 + gap * .03; if (this.slow > 30 && this.gl.getPixelRatio() > .9 && this.host && t > 6000) { this.gl.setPixelRatio(this.gl.getPixelRatio() * .82); this.resize(); this.slow = 16; } }
      if (this.visible && !this.hold && !document.hidden) this.tick(dt); };
    requestAnimationFrame(loop);
  }

  mount(el) { this.ro.disconnect(); el.prepend(this.canvas, this.labelsEl); this.ro.observe(el); this.host = el; this.resize(); }
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.w = w; this.h = h; this.gl.setSize(w, h, false);
    this.gl.getDrawingBufferSize(this.shared.res.value);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = 3;
    if (this.hold) this.settle();
  }

  /* ---- the home page: one sheet of ground that rises and falls into the next trail */
  buildMorph() {
    const n = TOUCH ? 150 : 210, g = new THREE.PlaneGeometry(1, 1, n, n);
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
    const flat = this.heightTexture(new Float32Array(4), 2, 2);
    this.mu = { ...this.shared, k: { value: 1 }, hA: { value: flat }, hB: { value: flat }, cA: { value: blank }, cB: { value: blank },
      sA: { value: new THREE.Vector2(SPAN, SPAN) }, sB: { value: new THREE.Vector2(SPAN, SPAN) }, mA: { value: new THREE.Vector2(1, 0) }, mB: { value: new THREE.Vector2(1, 0) } };
    const m = new THREE.ShaderMaterial({ uniforms: this.mu, vertexShader: `
      uniform sampler2D hA, hB; uniform vec2 sA, sB, mA, mB; uniform float k;
      varying vec2 vUv; varying float vH; varying float vDist;
      float H(sampler2D t, vec2 u){ ivec2 s = textureSize(t, 0); vec2 p = u * vec2(s - 1); ivec2 i = min(ivec2(p), s - 2); vec2 f = p - vec2(i);
        return mix(mix(texelFetch(t, i, 0).r, texelFetch(t, i + ivec2(1,0), 0).r, f.x), mix(texelFetch(t, i + ivec2(0,1), 0).r, texelFetch(t, i + ivec2(1,1), 0).r, f.x), f.y); }
      void main(){ vUv = uv; vec2 u = vec2(uv.x, 1. - uv.y);
        float a = H(hA, u), b = H(hB, u); vec2 s = mix(sA, sB, k);
        vH = mix(a / mA.x, b / mB.x, k);
        vec4 v = modelViewMatrix * vec4((uv.x - .5) * s.x, mix(a, b, k), (.5 - uv.y) * s.y, 1.);
        vDist = -v.z; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform sampler2D cA, cB; uniform float k; ${GROUND}
      void main(){ gl_FragColor = vec4(ground(mix(texture2D(cA, vUv).rgb, texture2D(cB, vUv).rgb, k)), 1.); }`, side: THREE.DoubleSide });
    this.morph = new THREE.Mesh(g, m); this.morph.frustumCulled = false; this.scene.add(this.morph);
    this.roadLine = this.line(null, { color: 0xffcf00, w: 5, order: 2 }); this.roadCase = this.line(null, { color: 0x17191b, w: 8 });
    this.morphing = 1;
  }
  heightTexture(y, w, h) { const t = new THREE.DataTexture(y, w, h, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; }

  loadSmall(t) {
    if (!this.small.has(t.id)) {
      const load = Promise.all([getHeights(`data/land/${t.id}-s.bin`), this.image(`data/land/${t.id}-s.jpg`)]).then(([h, map]) => {
        const [west, east, north, south] = t.box;
        const G = new Ground({ w: t.grid[0], h: t.grid[1], W: t.size[0], H: t.size[1], west, east, north, south }, h);
        const a = G.point(...t.line[0]), b = G.point(...t.top), d = b.clone().sub(a);
        return { id: t.id, G, map, tex: this.heightTexture(G.y, G.w, G.h), pts: t.line.map((p) => G.point(...p, .1)), top: b,
          // look from the trailhead toward the high point; a trail that stays put is seen from the south
          head: Math.hypot(d.x, d.z) > 1.5 ? Math.atan2(d.x, -d.z) : 0 };
      });
      load.catch(() => this.small.delete(t.id));
      this.small.set(t.id, load);
    }
    return this.small.get(t.id);
  }
  image(url) {
    return new THREE.TextureLoader().loadAsync(url).then((t) => { t.colorSpace = THREE.NoColorSpace; t.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy()); return t; });
  }
  async show(t) {                        // morph the ground into trail t
    this.wanted = t.id;
    const s = await this.loadSmall(t);
    if (this.wanted !== t.id || this.shown === s) return;
    if (this.morphing < 1) { this.queue = s; return; }      // let the last change finish first
    this.startMorph(s);
  }
  async sharpen(s) {                     // the visitor has stopped here: swap in the full surface
    if (s.sharp) return; s.sharp = true;
    try { const m = await this.image(`data/land/${s.id}.jpg`); const old = s.map; s.map = m; if (this.mu.cB.value === old) this.mu.cB.value = m; if (this.mu.cA.value === old) this.mu.cA.value = m; old.dispose(); this.dirty = 2; this.full = (this.full || []).concat(s); if (this.full.length > 4) this.soften(this.full.shift()); } catch { s.sharp = false; }
  }
  soften(s) { if (s === this.shown || s === this.from) return this.full.push(s); this.small.delete(s.id); s.map.dispose(); s.tex.dispose(); }
  startMorph(s) {
    const u = this.mu, first = !this.shown;
    u.hA.value = u.hB.value; u.cA.value = u.cB.value; u.sA.value.copy(u.sB.value); u.mA.value.copy(u.mB.value);
    u.hB.value = s.tex; u.cB.value = s.map; u.sB.value.set(s.G.sx, s.G.sz); u.mB.value.set(s.G.high, 0);
    this.from = this.shown; this.shown = s;
    this.morphing = CALM.matches ? 1 : 0; u.k.value = this.morphing;
    this.headGoal = s.head;
    while (this.headGoal - this.head > Math.PI) this.headGoal -= 2 * Math.PI;
    while (this.headGoal - this.head < -Math.PI) this.headGoal += 2 * Math.PI;
    if (first || CALM.matches) this.head = this.headGoal;
    [this.roadLine, this.roadCase].forEach((l) => { this.setLine(l, s.pts); l.geometry.instanceCount = CALM.matches ? s.pts.length - 1 : 0; });
    this.dirty = 3;
  }

  line(pts, { color, w, dash, opacity = 1, order = 1, through = false }) {
    const m = new LineMaterial({ color, linewidth: w, transparent: opacity < 1 || !!dash || through, opacity, dashed: !!dash, dashSize: dash || 1, gapSize: dash || 1, depthTest: !through, depthWrite: false });
    const l = new Line2(new LineGeometry(), m); l.renderOrder = order; l.frustumCulled = false;
    if (pts) this.setLine(l, pts);
    this.scene.add(l); return l;
  }
  setLine(l, pts) { l.geometry.dispose(); l.geometry = new LineGeometry(); l.geometry.setPositions(pts.flatMap((p) => [p.x, p.y, p.z])); l.computeLineDistances(); }

  /* ---- a trail: the full ground, its route and everything around it */
  async open(id, meta, info, onpart) {
    const [h, map, trek] = await Promise.all([getHeights(`data/terrain/${id}.bin`), this.image(`data/land/${id}.jpg`), getJSON(`data/trek/${id}.json`)]);
    if (onpart && !onpart()) { map.dispose(); return null; }          // the visitor has already left
    this.close();
    const G = new Ground({ w: meta.w, h: meta.h, W: meta.widthKm, H: meta.heightKm, west: meta.west, east: meta.east, north: meta.north, south: meta.south }, h);
    const T = this.trail = { id, G, group: new THREE.Group(), lines: [], map };
    this.scene.add(T.group);
    const pos = new Float32Array(G.w * G.h * 3), uv = new Float32Array(G.w * G.h * 2);
    for (let r = 0, i = 0; r < G.h; r++) for (let c = 0; c < G.w; c++, i++) {
      pos[i * 3] = (c / (G.w - 1) - .5) * G.sx; pos[i * 3 + 1] = G.y[i]; pos[i * 3 + 2] = (r / (G.h - 1) - .5) * G.sz;
      uv[i * 2] = c / (G.w - 1); uv[i * 2 + 1] = 1 - r / (G.h - 1);
    }
    const idx = new Uint32Array((G.w - 1) * (G.h - 1) * 6); let k = 0;
    for (let r = 0; r < G.h - 1; r++) for (let c = 0; c < G.w - 1; c++) { const a = r * G.w + c, d = a + G.w; idx[k++] = a; idx[k++] = d; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = d; idx[k++] = d + 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    T.group.add(new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...this.shared, map: { value: map }, high: { value: G.high } },
      vertexShader: `uniform float high; varying vec2 vUv; varying float vH; varying float vDist;
        void main(){ vUv = uv; vH = position.y / high; vec4 v = modelViewMatrix * vec4(position, 1.); vDist = -v.z; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform sampler2D map; ${GROUND} void main(){ gl_FragColor = vec4(ground(texture2D(map, vUv).rgb), 1.); }` })));

    this.route(T, trek.routes, info);
    this.around(T, trek.context || {}, info);
    this.stopLabels(T, info, trek.routes);
    this.mode = "walk"; this.morph.visible = this.roadLine.visible = this.roadCase.visible = false;
    Object.assign(this.goal, { p: 0, over: 1, yaw: 0, zoom: 1 }); Object.assign(this.now, { p: 0, over: 1, yaw: 0, zoom: 1.5 });
    this.dirty = 3;
    return T;
  }

  route(T, routes, info) {
    const { G } = T, pts = [], cum = [0], alt = []; T.way = []; T.parts = [];
    routes.forEach((R, si) => {
      const at = pts.length;
      R.line.forEach((p, i) => {
        const v = G.point(p[0], p[1], .05);
        if (pts.length) {
          const q = i ? R.line[i - 1] : p;                       // no distance is added where two stages meet
          const dx = (p[0] - q[0]) * 111.32 * Math.cos(q[1] * Math.PI / 180), dy = (p[1] - q[1]) * 110.57;
          cum.push(cum.at(-1) + Math.hypot(dx, dy, (p[2] - q[2]) / 1000));
        }
        pts.push(v); alt.push(p[2]);
      });
      R.waypoints.forEach((w, wi) => T.way.push({ si, wi, i: at + w.i }));
      T.parts.push([at, pts.length]);
    });
    Object.assign(T, { pts, cum, alt, km: cum.at(-1) });
    const Y = 0xffcf00, K = 0x17191b;
    T.ghost = this.line(pts, { color: 0xffffff, w: 2.5, dash: .09, opacity: .95, order: 1 });
    T.behind = this.line(pts, { color: Y, w: 2.5, opacity: .4, order: 2, through: true });    // the walked route, seen faintly through a ridge
    T.casing = this.line(pts, { color: K, w: 9, order: 3 });
    T.done = this.line(pts, { color: Y, w: 5, order: 4 });
    T.lines.push(T.ghost, T.behind, T.casing, T.done);
    // a calm camera path: averaged positions, and a heading taken over a long stretch so switchbacks don't spin the view
    const N = 480; T.path = []; T.N = N;
    const raw = Array.from({ length: N + 1 }, (_, i) => this.along(T, i / N));
    const avg = (i, r) => { const a = V(); let n = 0; for (let j = Math.max(0, i - r); j <= Math.min(N, i + r); j++) { a.add(raw[j]); n++; } return a.multiplyScalar(1 / n); };
    let prev = null;
    for (let i = 0; i <= N; i++) {
      const d = avg(Math.min(N, i + 60), 26).sub(avg(Math.max(0, i - 60), 26));
      let h = Math.atan2(d.x, -d.z);
      if (prev != null) { while (h - prev > Math.PI) h -= 2 * Math.PI; while (h - prev < -Math.PI) h += 2 * Math.PI; h = mix(prev, h, .12); }
      T.path.push({ c: avg(i, 9), h: prev = h });
    }
    const box = new THREE.Box3().setFromPoints(pts); T.mid = box.getCenter(V()); const s = box.getSize(V());
    T.reach = Math.max(s.x, s.z, 5);
    const a = pts[0], hi = pts[alt.indexOf(Math.max(...alt))], d = hi.clone().sub(a); T.face = Math.hypot(d.x, d.z) > 1 ? Math.atan2(d.x, -d.z) : 0;
    T.far = clamp(4.2 * G.S, 3.6, 7.5);
    // the walker: a yellow head on a black ring
    T.walker = new THREE.Group();
    const r = .1; T.walker.add(new THREE.Mesh(new THREE.SphereGeometry(r * 1.45, 20, 14), new THREE.MeshBasicMaterial({ color: K, side: THREE.BackSide })), new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff })));
    T.group.add(T.walker);
  }
  along(T, p) {                         // the point a share p of the way along the route
    const d = clamp(p, 0, 1) * T.km; let a = 0, b = T.cum.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (T.cum[m] <= d) a = m; else b = m; }
    const f = clamp((d - T.cum[a]) / (T.cum[b] - T.cum[a] || 1), 0, 1);
    T.i = a + f; return T.pts[a].clone().lerp(T.pts[b], f);
  }
  altAt(p) { const T = this.trail; this.along(T, p); const i = Math.min(T.alt.length - 2, T.i | 0); return mix(T.alt[i], T.alt[i + 1], T.i - i); }

  around(T, ctx, info) {
    const { G } = T, S = G.S, inside = (x, z) => G.edge(x, z) < .72;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    (ctx.trails || []).forEach((t) => {
      const pts = t.line.map(([lo, la]) => G.point(lo, la, .03)).filter((p) => inside(p.x, p.z));
      if (pts.length > 2) T.lines.push(this.line(pts, { color: 0xffffff, w: t.name ? 1.6 : 1.1, dash: .05, opacity: t.name ? .75 : .5 }));
    });
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = V(0, 1, 0);
    const houses = [];
    (ctx.villages || []).forEach(([name, lon, lat, alt, cls]) => {
      const [cx, cz] = G.xz(lon, lat); if (!inside(cx, cz)) return;
      const n = cls === "town" ? 26 : cls === "hamlet" || cls === "isolated_dwelling" ? 5 : 13, spread = (cls === "town" ? .36 : n < 6 ? .12 : .25) * S;
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * spread; houses.push([cx + Math.cos(a) * d, cz + Math.sin(a) * d, rnd() * 3.14, .75 + rnd() * .5]); }
      if (name) this.label(name, "", G.point(lon, lat, .12), "village", n > 5 ? 2 : 1);
    });
    const solid = (geo, color, n) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color }), n); T.group.add(m); return m; };
    if (houses.length) {
      const wall = new THREE.BoxGeometry(.055, .035, .04).translate(0, .017, 0), roof = new THREE.ConeGeometry(.046, .026, 4).rotateY(Math.PI / 4).scale(1, 1, .8).translate(0, .047, 0);
      const A = T.walls = solid(wall, 0xf4efe4, houses.length), B = solid(roof, 0xffffff, houses.length), roofs = [0x4d7ba8, 0x4d8468, 0xb0563f, 0x4d7ba8, 0x757a7d].map((c) => new THREE.Color(c));
      houses.forEach(([x, z, r, s], i) => { M.compose(V(x, G.at(x, z) - .004, z), Q.setFromAxisAngle(up, r), V(s * S, s * S, s * S)); A.setMatrixAt(i, M); B.setMatrixAt(i, M); B.setColorAt(i, roofs[i % 5]); });
    }
    // trees stand near the route only, where the camera goes; the forest beyond is painted on the ground
    const bio = info.biome || {}, line = bio.tree ?? (bio.snow ?? 4500) - 2000, want = TOUCH ? 3500 : 9000, trees = [];
    for (let i = 0; i < want * 3 && trees.length < want; i++) {
      const p = T.pts[(rnd() * T.pts.length) | 0], a = rnd() * 6.283, d = (.06 + rnd() * rnd() * 2.2) * S, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const y = G.at(x, z), alt = y / G.k + G.lo, e = .06;
      if (!inside(x, z) || alt > line + (rnd() - .5) * 300 || alt < 900 || (bio.arid || 0) > .5) continue;
      if (Math.hypot(G.at(x + e, z) - G.at(x - e, z), G.at(x, z + e) - G.at(x, z - e)) / (2 * e) > 1.05) continue;
      trees.push([x, y, z, (.75 + rnd() * .6) * S]);
    }
    if (trees.length) {
      const F = solid(new THREE.ConeGeometry(.017, .065, 5).translate(0, .03, 0), 0xffffff, trees.length), greens = [0x2f5a33, 0x3b6b39, 0x487a3c, 0x274d30].map((c) => new THREE.Color(c));
      trees.forEach(([x, y, z, s], i) => { F.setMatrixAt(i, M.makeScale(s, s, s).setPosition(x, y, z)); F.setColorAt(i, greens[i % 4]); });
    }
    (info.peaks || []).forEach(([name, lat, lon, alt]) => {
      if (lat > G.north || lat < G.south || lon < G.west || lon > G.east) return;
      let [x, z] = G.xz(lon, lat), best = [x, G.at(x, z), z]; const r = S;       // the true top is within about a kilometre
      for (let a = -r; a <= r; a += r / 8) for (let b = -r; b <= r; b += r / 8) { const y = G.at(x + a, z + b); if (y > best[1]) best = [x + a, y, z + b]; }
      if (G.edge(best[0], best[2]) < .93) this.label(name, `${alt.toLocaleString("en")} m`, V(best[0], best[1] + .05, best[2]), "peak", 3 + alt / 9000);
    });
    (ctx.sights || []).forEach(([name, kind, lon, lat]) => { const [x, z] = G.xz(lon, lat); if (inside(x, z) && name.length < 26) this.label(name, "", G.point(lon, lat, .1), "sight", kind === "pass" || kind === "gompa" || kind === "temple" ? 1.5 : .5); });
  }
  label(name, sub, pos, kind, prio) {
    if (this.labels.some((l) => l.name === name && l.kind !== "stone")) return null;
    const el = document.createElement("div"); el.className = `lb ${kind}`;
    const b = document.createElement("b"); b.textContent = name; el.append(b);
    if (sub) { const s = document.createElement("small"); s.textContent = sub; el.append(s); }
    this.labelsEl.append(el); const L = { el, name, pos, kind, prio, on: null }; this.labels.push(L); return L;
  }
  stopLabels(T, info, routes) {
    T.stops = []; const seen = new Set();
    info.segments.forEach((seg, si) => seg.points.forEach((p, wi) => {
      if (!p.landmark || seen.has(p.name)) return; seen.add(p.name);
      const w = T.way.find((w) => w.si === si && w.wi === wi), km = T.cum[w.i];
      this.labels.filter((l) => l.name === p.name && l.kind !== "peak").forEach((l) => l.el.remove());
      this.labels = this.labels.filter((l) => l.name !== p.name || l.kind === "peak");
      const L = this.label(p.name, `${p.alt.toLocaleString("en")} m`, T.pts[w.i].clone(), "stone", 10); if (L) L.stop = T.stops.length;
      T.stops.push({ ...p, km, p: T.km ? km / T.km : 0, summit: seg.type === "summit", si });
    }));
  }
  close() {
    const T = this.trail; if (!T) return; this.trail = null;
    T.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); this.scene.remove(T.group);
    T.lines.forEach((l) => { l.geometry.dispose(); l.material.dispose(); this.scene.remove(l); });
    T.map.dispose(); this.labels.forEach((l) => l.el.remove()); this.labels = [];
  }
  road() { this.close(); this.mode = "road"; this.morph.visible = this.roadLine.visible = this.roadCase.visible = true; this.dirty = 3; }

  /* ------------------------------------------------------------- each frame */
  settle() { Object.assign(this.now, this.goal); this.head = this.headGoal; if (this.queue) { const s = this.queue; this.queue = null; this.morphing = 1; this.startMorph(s); } this.morphing = 1; this.grow = 1; this.tick(0, true); }
  tick(dt, force) {
    const tall = this.h > this.w, n = this.now, g = this.goal; let moving = force;
    const ease = (k, rate) => { const d = g[k] - n[k]; if (Math.abs(d) > 1e-5) { n[k] += CALM.matches ? d : d * (1 - Math.exp(-dt * rate)); moving = true; } };
    ease("yaw", 9); ease("zoom", 8); ease("over", 3.2); ease("p", 4.5);
    const dh = g.hour - n.hour; if (Math.abs(dh) > 1e-4) { n.hour += CALM.matches ? dh : dh * (1 - Math.exp(-dt / this.pace * 2)); moving = true; }
    if (!CALM.matches) { this.t += dt; if ((this.idle = !this.idle)) moving = true; }      // mist drifts at half the frame rate when nothing else moves
    this.light();
    if (this.mode === "road") {
      const s = this.shown; if (!s) { if (this.dirty) { this.dirty--; this.gl.render(this.scene, this.cam); } return; }
      if (this.morphing < 1) {
        this.morphing = Math.min(1, this.morphing + dt / .9); const k = this.morphing; this.mu.k.value = k * k * (3 - 2 * k); moving = true; this.grow = 0;
        if (this.morphing === 1 && this.queue) { const q = this.queue; this.queue = null; if (q.id === this.wanted) this.startMorph(q); }
      } else this.mu.k.value = 1;
      const still = this.morphing === 1;
      if (still && this.grow < 1) { this.grow = Math.min(1, this.grow + dt / 1.1); moving = true; }
      if (still && this.grow > .5) this.sharpen(s);
      const cnt = Math.round((this.grow ?? 1) * (s.pts.length - 1)); this.roadLine.geometry.instanceCount = this.roadCase.geometry.instanceCount = still ? cnt : 0;
      this.roadLine.visible = this.roadCase.visible = still && cnt > 0;
      this.head += (this.headGoal - this.head) * (1 - Math.exp(-dt * 2.4));
      if (!CALM.matches) moving = true;
      if (!moving && !this.dirty) return;
      const yaw = this.head + Math.sin(this.t * .09) * .22 + n.yaw, d = tall ? 23 : 15.5, lift = tall ? 9 : 5.4;
      const q = this.mu.k.value, top = this.from ? this.from.top.clone().lerp(s.top, q) : s.top;
      const aim = V(top.x * .55, top.y * .62 + (tall ? 1.5 : .1), top.z * .55);
      this.place(aim, yaw, d, lift, s.G);
      this.shared.horizon.value = tall ? .40 : .47; this.shared.near.value = d * .95; this.shared.far.value = d * 1.95;
    } else {
      const T = this.trail; if (!T) return;
      if (!moving && !this.dirty) return;
      const i = clamp(n.p, 0, 1) * T.N, a = Math.min(T.N - 1, i | 0), f = i - a, A = T.path[a], B = T.path[a + 1];
      const o = n.over * n.over * (3 - 2 * n.over), at = this.along(T, n.p), wide = clamp(1.35 / this.cam.aspect, 1, 1.5);
      let turn = T.face - mix(A.h, B.h, f); turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const yaw = mix(A.h, B.h, f) + turn * o + n.yaw + .35 * (1 - o);
      const d = mix(T.far, T.reach * 1.12 + 3, o) * wide * n.zoom;
      const aim = A.c.clone().lerp(B.c, f).lerp(at, .35); aim.y += d * .09; aim.lerp(T.mid, o);
      this.place(aim, yaw, d * mix(.98, .84, o), d * mix(.4, .74, o), T.G);
      this.shared.horizon.value = mix(.7, .62, o); this.shared.near.value = Math.max(d * 1.5, 11); this.shared.far.value = Math.max(d * 2.6, 26);
      T.walker.position.copy(at); const D = this.cam.position.distanceTo(at); T.walker.scale.setScalar(D * .1);
      const c = Math.max(0, Math.round(T.i)); [T.behind, T.casing, T.done].forEach((l) => { l.geometry.instanceCount = c; l.visible = c > 0; });
      T.walker.visible = n.over < .9 || n.p > 0;
    }
    this.shared.pan.value = Math.sin(this.camYaw || 0) * .8;
    this.fly();
    this.gl.render(this.scene, this.cam);
    this.placeLabels();
    if (this.dirty) this.dirty--;
    this.onframe?.(n);
  }
  light() {                             // set every colour from the hour
    const h = hour(this.now.hour), u = this.shared; this.sky = h;
    ["top", "mid", "low", "haze", "light", "shade"].forEach((k) => u[k].value.fromArray(h[k]));
    u.night.value = h.night[0]; u.mist.value = h.mist[0]; u.line.value = h.line; u.sun.value.fromArray(h.sun); u.time.value = this.t;
    this.sun.color.setRGB(...h.light); this.sun.intensity = 2 * (1 - h.night[0] * .8); this.soft.color.setRGB(...h.shade.map((v) => v * 1.3)); this.soft.intensity = 2.2 - h.night[0] * .6;
    const w = this.trail?.walls; if (w) w.material.emissive.setRGB(1, .55, .16).multiplyScalar(h.night[0] * 1.6);      // windows come on
  }
  flock() {                             // a few choughs, circling the high point
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, -.03, 0, 0, .035, .17, 0, .03, 0, 0, -.03, 0, 0, .035, -.17, 0, .03]), 3));
    this.birds = Array.from({ length: 7 }, (_, i) => { const b = new THREE.Mesh(g.clone(), new THREE.MeshBasicMaterial({ color: 0x191433, side: THREE.DoubleSide })); b.k = i; this.scene.add(b); return b; });
  }
  fly() {
    const T = this.trail, c = this.mode === "road" ? this.shown?.top : T?.stops?.length && T.pts[T.alt.indexOf(Math.max(...T.alt))], awake = this.sky.night[0] < .5 && !CALM.matches;
    this.birds.forEach((b) => {
      b.visible = !!c && awake; if (!b.visible) return;
      const t = this.t * (.16 + b.k * .011) + b.k * .5, r = 2.1 + b.k * .28 + Math.sin(t * .7) * .5, s = this.cam.position.distanceTo(c) * .045;
      b.position.set(c.x + Math.cos(t) * r, c.y + 1.3 + Math.sin(t * 1.3 + b.k) * .35 + b.k * .09, c.z + Math.sin(t) * r); b.rotation.set(0, -t + Math.PI, .25); b.scale.setScalar(s);
      const beat = Math.sin(this.t * (5 + b.k * .3) + b.k * 2) * Math.max(0, Math.sin(this.t * .5 + b.k)) * .09 + .03, p = b.geometry.attributes.position; p.array[7] = p.array[16] = beat; p.needsUpdate = true;
    });
  }
  place(aim, yaw, back, lift, G) {
    this.camYaw = yaw;
    // on a wide first screen the headline has the left, so the mountain moves right
    const off = this.mode === "road" && this.w > this.h * 1.2 ? -Math.round(this.w * .11) : 0;
    if (this.off !== off + this.w * this.h) { this.off = off + this.w * this.h; if (off) this.cam.setViewOffset(this.w, this.h, off, 0, this.w, this.h); else this.cam.clearViewOffset(); }
    const c = this.cam.position.set(aim.x - Math.sin(yaw) * back, aim.y + lift, aim.z + Math.cos(yaw) * back);
    if (Math.abs(c.x) < G.sx / 2 && Math.abs(c.z) < G.sz / 2) c.y = Math.max(c.y, G.at(c.x, c.z) + 1.1);
    this.cam.lookAt(aim); this.cam.updateMatrixWorld();
  }
  placeLabels() {
    if (!this.labels.length) return;
    const v = V(), taken = [], cam = this.cam.position, G = this.trail.G, walk = 1 - this.now.over, list = [];
    for (const L of this.labels) {
      v.copy(L.pos).project(this.cam);
      const x = (v.x + 1) / 2 * this.w, y = (1 - v.y) / 2 * this.h, dist = cam.distanceTo(L.pos);
      if (v.z > 1 || x < 8 || x > this.w - 8 || y < 30 || y > this.h - 4 || dist > this.shared.far.value * .8) { this.hide(L); continue; }
      if ((L.kind === "village" || L.kind === "sight") && (walk < .5 || dist > 11)) { this.hide(L); continue; }
      list.push([L, x, y, L.stop === this.active ? 99 : L.prio - dist * .04]);
    }
    list.sort((a, b) => b[3] - a[3]);
    for (const [L, x, y] of list) {
      if (L.stop !== this.active && this.hidden(cam, L.pos, G)) { this.hide(L); continue; }
      L.bw ??= L.el.offsetWidth; L.bh ??= L.el.offsetHeight;
      const hit = (w, h) => taken.some((r) => x - w / 2 < r[2] && x + w / 2 > r[0] && y - h < r[3] && y > r[1]);
      const out = x - L.bw / 2 < 4 || x + L.bw / 2 > this.w - 4 || y - L.bh < 4;
      let mini = false;
      if (out || hit(L.bw, L.bh)) { if (L.kind !== "stone" || hit(14, 18)) { this.hide(L); continue; } mini = true; }
      const w = mini ? 14 : L.bw, h = mini ? 18 : L.bh; taken.push([x - w / 2 - 4, y - h - 3, x + w / 2 + 4, y + 3]);
      const cls = `lb ${L.kind} show${mini ? " mini" : ""}${L.stop != null && L.stop === this.active ? " now" : ""}`;
      if (L.cls !== cls) L.el.className = L.cls = cls;
      L.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }
  hide(L) { const c = `lb ${L.kind}`; if (L.cls !== c) L.el.className = L.cls = c; }
  hidden(a, b, G) { for (let i = 1; i < 14; i++) { const f = i / 15, x = mix(a.x, b.x, f), z = mix(a.z, b.z, f); if (Math.abs(x) < G.sx / 2 && Math.abs(z) < G.sz / 2 && G.at(x, z) > mix(a.y, b.y, f) + .04) return true; } return false; }
}
