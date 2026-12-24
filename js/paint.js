// The painted look of the 3D map: a sky, mist and ground whose colours come from the hour of the day (js/hours.js).
// Sunlight and shadow are baked into data/land/<id>.jpg by tools/bake_light.py, so the ground needs no lights or shadow maps.
import * as THREE from "../vendor/three/three.module.min.js";
import { hour, css } from "./hours.js";

const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const val = (value) => ({ value });
export const paint = { res: val(new THREE.Vector2(1, 1)), horizon: val(.5), time: val(0), pan: val(0), ridges: val(1), near: val(20), far: val(44), line: val(1), mist: val(0), night: val(0), sun: val(new THREE.Vector2()) };
["top", "mid", "low", "haze", "light", "shade"].forEach((k) => { paint[k] = val(new THREE.Vector3()); });

// One sky, used by the backdrop and by the far ground, so mountains dissolve into it without a seam.
const SKY = `
  uniform vec2 res; uniform float horizon, time, night, pan, ridges; uniform vec3 top, mid, low, haze, light, shade; uniform vec2 sun;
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
      c = mix(c, rc, ridges * smoothstep(-.0016, .0016, h - u.y));
    }
    return c;
  }`;
// The ground is graded like gouache: a few flat tones with rough edges, warm where the sun reaches, blue-violet where it doesn't.
const GROUND = `
  uniform float near, far, line, mist, unit;
  varying vec2 vUv; varying float vH; varying float vDist;
  ${SKY}
  vec3 ground(vec3 c){
    float close = 1. - smoothstep(4., 15., vDist / unit);
    if (close > 0.) c *= 1. + ((grain(vUv * 900.) - .5) * .2 + (grain(vUv * 2300.) - .5) * .22) * close;
    float lum = dot(c, vec3(.3, .59, .11));
    float dab = grain(vUv * vec2(210., 150.)) * .6 + grain(vUv * vec2(520., 430.)) * .4 - .5;
    float L = clamp(lum + dab * .13, 0., .999) * 6., tone = (floor(L) + smoothstep(.25, .75, fract(L)) + .15) / 6.;
    c = mix(c, c * tone / max(lum, .04), .62);
    c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1.18);
    // the edge of sunlight on the slope
    float lit = smoothstep(line - .09, line + .09, vH + dab * .12), sunny = smoothstep(.14, .62, tone) * lit;
    vec3 dark = c * shade + shade * .035, warm = c * mix(light, vec3(1.08, 1.02, .94), smoothstep(.5, .9, lum) * .4); // snow keeps some of its white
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

const HEAD = "varying vec2 vUv; varying float vH; varying float vDist;";

export function backdrop() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: paint, depthTest: false, depthWrite: false,
    vertexShader: "void main(){ gl_Position = vec4(position.xy, 1., 1.); }",
    fragmentShader: `${SKY} void main(){ vec3 c = sky(); vec2 p = gl_FragCoord.xy / res.y * 95., i = floor(p); float s = hash(i), y = gl_FragCoord.y / res.y;
      if (night > .05 && s > .955) { vec2 o = vec2(hash(i + 3.), hash(i + 9.)) * .7 + .15; c += vec3(1., .95, .85) * smoothstep(.16 * s, 0., length(fract(p) - o)) * night * (.55 + .45 * sin(time * 1.3 + s * 900.)) * smoothstep(horizon + .15, horizon + .4, y + (1. - ridges)); }
      gl_FragColor = vec4(c, 1.); }` }));
  m.frustumCulled = false; m.renderOrder = -10; return m;
}
// the ground; until its picture has loaded it shows the vertex colours
export function groundMaterial(lo, high, unit) {
  return new THREE.ShaderMaterial({ vertexColors: true, uniforms: { ...paint, map: val(null), has: val(0), lo: val(lo), high: val(high), unit: val(unit) },
    vertexShader: `uniform float lo, high; varying vec3 vC; ${HEAD} void main(){ vUv = uv; vC = color; vH = (position.y - lo) / high; vec4 v = modelViewMatrix * vec4(position, 1.); vDist = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform sampler2D map; uniform float has; varying vec3 vC; ${GROUND} void main(){ gl_FragColor = vec4(ground(mix(pow(vC, vec3(1. / 2.2)), texture2D(map, vUv).rgb, has)), 1.); }` });
}
// houses, trees and markers take the light of the hour and fade into the same distance
export function tint(m, lo, high) {
  m.fog = false;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { pLo: val(lo), pHigh: val(high), pMist: paint.mist, pNear: paint.near, pFar: paint.far, pHaze: paint.haze, pLight: paint.light, pShade: paint.shade, pNight: paint.night });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float pDist; varying float pY;").replace("#include <project_vertex>", "#include <project_vertex>\npDist = -mvPosition.z; vec4 pW = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\npW = instanceMatrix * pW;\n#endif\npY = (modelMatrix * pW).y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float pDist; varying float pY; uniform float pNear, pFar, pNight, pLo, pHigh, pMist; uniform vec3 pHaze, pLight, pShade;")
      .replace("#include <dithering_fragment>", "gl_FragColor.rgb = mix(gl_FragColor.rgb * mix(pLight, pShade, .3 + pNight * .4), pHaze, max(smoothstep(pNear, pFar, pDist), pMist * .85 * (1. - smoothstep(.02, .30, (pY - pLo) / pHigh))));");
  };
  return m;
}

/* a few choughs, circling the high point */
export function flock() {
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, -.03, 0, 0, .035, .17, 0, .03, 0, 0, -.03, 0, 0, .035, -.17, 0, .03]), 3));
  return Array.from({ length: 12 }, (_, i) => { const b = new THREE.Mesh(g.clone(), new THREE.MeshBasicMaterial({ color: 0x191433, side: THREE.DoubleSide })); b.k = i; b.visible = false; return b; });
}
export function fly(birds, c, cam, unit, awake) {
  const t0 = paint.time.value;
  birds.forEach((b) => {
    b.visible = !!c && awake && !CALM.matches; if (!b.visible) return;
    const t = t0 * (.16 + b.k * .011) + b.k * .5, r = (1.8 + b.k * .24 + Math.sin(t * .7) * .5) * unit;
    b.position.set(c.x + Math.cos(t) * r, c.y + (1.3 + Math.sin(t * 1.3 + b.k) * .35 + b.k * .09) * unit, c.z + Math.sin(t) * r); b.rotation.set(0, -t + Math.PI, .25); b.scale.setScalar(cam.position.distanceTo(c) * (.05 + (b.k % 4) * .006));
    const beat = Math.sin(t0 * (5 + b.k * .3) + b.k * 2) * Math.max(0, Math.sin(t0 * .5 + b.k)) * .09 + .03, p = b.geometry.attributes.position; p.array[7] = p.array[16] = beat; p.needsUpdate = true;
  });
}

/* set every colour from the hour, and the sky from where the camera looks */
const D = new THREE.Vector3();
export function light(h, dt, cam, tgt, span, lift, renderer) {
  const k = hour(h), u = paint;
  ["top", "mid", "low", "haze", "light", "shade"].forEach((n) => u[n].value.fromArray(k[n]));
  u.night.value = k.night[0]; u.mist.value = k.mist[0]; u.line.value = k.line; u.sun.value.fromArray(k.sun); if (!CALM.matches) u.time.value += dt;
  renderer.getDrawingBufferSize(u.res.value);
  D.copy(tgt).sub(cam.position); const d = D.length(), flat = Math.hypot(D.x, D.z) || 1e-6;
  // where the horizon falls on the screen; looking steeply down, the sky still keeps the top of the picture
  u.horizon.value = Math.min(.66, Math.max(.36, .5 - D.y / flat / Math.tan(cam.fov * Math.PI / 360) / 2 + lift));
  u.pan.value = D.x / flat * .8;
  u.near.value = Math.max(d * 1.5, span * .55); u.far.value = Math.max(d * 2.6, span * 1.3);
  return k;
}
export { css };
