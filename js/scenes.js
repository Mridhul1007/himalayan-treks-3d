// The small living things on the home page: prayer flags in the wind, a fire at night, and the mist between two places.
import { CALM } from "./land.js";
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// runs draw(t, dt) only while el is on screen; with reduced motion it draws one still frame
function live(el, draw) {
  const cv = document.createElement("canvas"); cv.setAttribute("aria-hidden", "true"); el.prepend(cv);
  const g = cv.getContext("2d"); let on = false, last = 0, W = 0, H = 0;
  const size = () => { const d = Math.min(2, devicePixelRatio); W = el.clientWidth; H = el.clientHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); if (W) paint(performance.now()); };
  const paint = (t) => { const s = t / 1000; g.clearRect(0, 0, W, H); draw(g, W, H, CALM.matches ? 4 : s, Math.min(.05, s - last)); last = s; };
  const loop = (t) => { if (!on || CALM.matches) return; paint(t); requestAnimationFrame(loop); };
  new ResizeObserver(size).observe(el);
  new IntersectionObserver(([e]) => { const was = on; on = e.isIntersecting; if (on && !was) requestAnimationFrame(loop); }).observe(el);
}

/* prayer flags, always in the order sky, air, fire, water, earth; scrolling stirs the wind */
export function flags(el) {
  const COL = ["#3f7fd0", "#f6efdf", "#e2483d", "#2f9a62", "#ffcf00"]; let gust = 0, y0 = scrollY;
  addEventListener("scroll", () => { gust = Math.min(1.6, gust + Math.abs(scrollY - y0) / 500); y0 = scrollY; }, { passive: true });
  live(el, (g, W, H, t, dt) => {
    gust *= Math.exp(-dt * .9); const wind = .55 + .25 * Math.sin(t * .37) + gust;
    const rope = (x0, y0, x1, y1, sag, size, fade, ph) => {
      const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / (size * 1.16)), at = (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + sag * 4 * u * (1 - u) + Math.sin(t * 1.1 + u * 5 + ph) * 3 * wind];
      g.globalAlpha = fade; g.strokeStyle = "#e9dcc4"; g.lineWidth = 1.4; g.beginPath(); for (let i = 0; i <= 50; i++) g.lineTo(...at(i / 50)); g.stroke();
      for (let i = 0; i < n; i++) {
        const u = (i + .5) / n, [ax, ay] = at(u - .42 / n), [bx, by] = at(u + .42 / n), k = 7, L = [], R = [];
        for (let j = 0; j <= k; j++) {
          const v = j / k, w = Math.sin(t * 4.2 - v * 3.2 + i * .9 + ph) * v * wind, lean = v * v * wind * size * .5;
          L.push([ax + lean + w * size * .1, ay + v * size * 1.12 * (1 - wind * .12) + w * size * .06]);
          R.push([bx + lean + w * size * .16, by + v * size * 1.12 * (1 - wind * .14) + Math.sin(t * 4.2 - v * 3.2 + i * .9 + ph - .9) * v * wind * size * .12]);
        }
        g.fillStyle = COL[i % 5]; g.beginPath(); L.forEach((p) => g.lineTo(...p)); R.slice().reverse().forEach((p) => g.lineTo(...p)); g.fill();
        // folds, and the faint printed prayer
        for (let j = 1; j < k; j++) { const s = Math.sin(t * 4.2 - j / k * 3.2 + i * .9 + ph); g.fillStyle = s > 0 ? `rgb(255 255 255 / ${s * .16 * wind})` : `rgb(20 12 50 / ${-s * .22 * wind})`; g.beginPath(); [L[j], R[j], R[j + 1], L[j + 1]].forEach((p) => g.lineTo(...p)); g.fill(); }
        g.strokeStyle = "rgb(25 16 50 / .34)"; g.lineWidth = Math.max(.8, size * .025);
        for (let j = 2; j < 6; j++) { const a = L[j], b = R[j], m = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; g.beginPath(); g.moveTo(...m(.2)); g.lineTo(...m(j % 2 ? .8 : .66)); g.stroke(); }
      }
      g.globalAlpha = 1;
    };
    const s = clamp(W / 26, 24, 50);
    rope(-20, H * .04, W + 30, -H * .1, H * .3, s * .62, .45, 2);
    rope(W * .3, -10, W + 30, H * .3, H * .2, s * .8, .78, 4);
    rope(-30, H * .34, W + 30, H * .04, H * .42, s, 1, 0);
  });
}

/* people around a fire, under stars */
export function fire(el) {
  const P = [], E = []; const stars = Array.from({ length: 420 }, () => [Math.random(), Math.random() ** 1.4, Math.random() ** 3 * 1.5 + .4, Math.random() * TAU]);
  // the Milky Way: many faint stars along a slanted band
  const way = Array.from({ length: 1100 }, () => { const u = Math.random(), s = (Math.random() + Math.random() + Math.random() - 1.5) * .22; return [u, .62 - u * .62 + s, Math.random() * .8 + .3, .1 + Math.random() * .4]; });
  let sky = null, key = "";
  const person = (g, x, y, s, face, hood) => {   // seated, knees up, seen against the fire; face is 1 when looking right
    g.save(); g.translate(x, y); g.scale(s * face, s);
    g.beginPath(); g.moveTo(-26, 0); g.bezierCurveTo(-34, -34, -26, -62, -8, -66); g.bezierCurveTo(6, -68, 14, -58, 15, -44); g.lineTo(34, -30); g.bezierCurveTo(40, -26, 42, -14, 42, 0); g.closePath(); g.fill();
    g.beginPath(); g.ellipse(2, -78, 11.5, 13, .15, 0, TAU); g.fill();
    if (hood) { g.beginPath(); g.moveTo(-14, -66); g.bezierCurveTo(-18, -98, 8, -100, 14, -86); g.lineTo(6, -66); g.fill(); } else { g.beginPath(); g.ellipse(0, -88, 12, 7, .1, 0, TAU); g.fill(); g.beginPath(); g.arc(-2, -97, 3.4, 0, TAU); g.fill(); }
    g.restore();
  };
  live(el, (g, W, H, t, dt) => {
    if (key !== W + "x" + H) {
      key = W + "x" + H; sky = document.createElement("canvas"); sky.width = W; sky.height = H; const s = sky.getContext("2d");
      for (const [u, v, r, a] of way) { s.fillStyle = `rgb(${200 + a * 90} 205 255 / ${a})`; s.fillRect(u * W, v * H * .8, r, r); }
      for (const [u, v, r] of stars) { s.fillStyle = "#fff3dc"; s.globalAlpha = .35 + r * .3; s.beginPath(); s.arc(u * W, v * H * .82, r * .75, 0, TAU); s.fill(); }
    }
    g.drawImage(sky, 0, 0);
    stars.forEach(([u, v, r, p], i) => { if (i % 6) return; g.globalAlpha = .3 + .5 * Math.sin(t * 1.7 + p); if (g.globalAlpha <= 0 || g.globalAlpha > .85) return; g.fillStyle = "#fff"; g.beginPath(); g.arc(u * W, v * H * .82, r + .3, 0, TAU); g.fill(); }); g.globalAlpha = 1;
    const small = W < 700, S = small ? .74 : clamp(W / 1150, .9, 1.35), fx = small ? W * .5 : W * .7, ground = (x) => H - 62 * S - Math.sin(x / W * 3.1 + .3) * 26 * S, fy = ground(fx) + 6;
    // ridges behind
    for (let k = 0; k < 2; k++) { g.fillStyle = ["#1c1c52", "#14133f"][k]; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W + 8; x += 8) { const a = x / 210 + k * 9; g.lineTo(x, H - (210 - k * 74) * S - (Math.abs(Math.sin(a)) * 54 + Math.abs(Math.sin(a * 2.3 + 1)) * 26 + Math.sin(a * 9) * 4) * S); } g.lineTo(W, H); g.fill(); }
    const flick = .86 + .08 * Math.sin(t * 9) + .06 * Math.sin(t * 23 + 1);
    const glow = (r, a, col) => { const q = g.createRadialGradient(fx, fy - 26 * S, 0, fx, fy - 26 * S, r); q.addColorStop(0, `rgb(${col} / ${a})`); q.addColorStop(.35, `rgb(${col} / ${a * .4})`); q.addColorStop(1, `rgb(${col} / 0)`); g.fillStyle = q; g.fillRect(fx - r, fy - r - 26 * S, r * 2, r * 2); };
    glow(430 * S * flick, .5, "255 120 50");
    // a tent, lit from inside
    const tx = fx + (small ? 118 : 330) * S, ty = ground(Math.min(tx, W)) + 4, tent = g.createLinearGradient(0, ty - 96 * S, 0, ty); tent.addColorStop(0, "#8d3b2c"); tent.addColorStop(1, "#f4a54a");
    g.fillStyle = tent; g.beginPath(); g.moveTo(tx - 96 * S, ty); g.quadraticCurveTo(tx - 40 * S, ty - 84 * S, tx, ty - 96 * S); g.quadraticCurveTo(tx + 44 * S, ty - 82 * S, tx + 92 * S, ty); g.fill();
    g.strokeStyle = "#5e2430"; g.lineWidth = 2 * S; g.beginPath(); g.moveTo(tx, ty - 96 * S); g.quadraticCurveTo(tx - 12 * S, ty - 40 * S, tx - 18 * S, ty); g.stroke();
    g.fillStyle = "#0b0a26"; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W + 10; x += 10) g.lineTo(x, ground(x)); g.lineTo(W, H); g.fill();
    glow(190 * S * flick, .42, "255 150 60");
    // the far side of the circle first, then flames, then those with their backs to us
    g.fillStyle = "#3a1a34"; person(g, fx - 74 * S, fy - 5 * S, S * .8, 1, 1); person(g, fx + 78 * S, fy - 5 * S, S * .8, -1, 0);
    g.strokeStyle = "#2a1420"; g.lineWidth = 9 * S; g.lineCap = "round"; [[-26, 2, 22, -9], [26, 2, -22, -9], [-30, -4, 30, 1]].forEach(([a, b, c, d]) => { g.beginPath(); g.moveTo(fx + a * S, fy + b * S); g.lineTo(fx + c * S, fy + d * S); g.stroke(); });
    if (!CALM.matches) { for (let i = 0; i < 2; i++) if (P.length < 90) P.push({ x: (Math.random() - .5) * 30, y: 0, l: 1, s: 9 + Math.random() * 10, v: 52 + Math.random() * 52 }); if (Math.random() < dt * 9) E.push({ x: (Math.random() - .5) * 24, y: -40, l: 1, w: Math.random() * TAU }); }
    else if (!P.length) for (let i = 0; i < 60; i++) { const l = Math.random(); P.push({ x: (Math.random() - .5) * 30 * l, y: -(1 - l) * 84, l, s: 9 + Math.random() * 10, v: 0 }); }
    g.globalCompositeOperation = "lighter";
    for (let i = P.length; i--;) { const p = P[i]; p.y -= p.v * dt; p.l -= dt * 1.15; p.x *= 1 - dt * 1.3; p.x += Math.sin(t * 6 + p.s) * dt * 11; if (p.l <= 0) { P.splice(i, 1); continue; } g.fillStyle = `rgb(255 ${70 + p.l * 130} ${20 + p.l * p.l * 70} / ${p.l * .34})`; g.beginPath(); g.ellipse(fx + p.x * S, fy + (p.y - 4) * S, p.s * p.l * S * .8, p.s * p.l * S * 1.35, 0, 0, TAU); g.fill(); }
    for (let i = E.length; i--;) { const e = E[i]; e.y -= dt * 66; e.x += Math.sin(t * 2 + e.w) * dt * 26 + dt * 8; e.l -= dt * .3; if (e.l <= 0) { E.splice(i, 1); continue; } g.fillStyle = `rgb(255 ${130 + e.l * 80} 70 / ${e.l})`; g.beginPath(); g.arc(fx + e.x * S, fy + e.y * S, 1.5 * S, 0, TAU); g.fill(); }
    g.globalCompositeOperation = "source-over";
    const near = [[-156, 10, 1.12, 1, 0], [158, 11, 1.1, -1, 1], ...(small ? [] : [[-236, 13, 1.02, 1, 1]])];
    near.forEach(([dx, dy, s, f, h]) => { g.shadowColor = `rgb(255 140 60 / ${flick})`; g.shadowBlur = 0; g.fillStyle = "#ff9a4c"; g.globalAlpha = .75 * flick; person(g, fx + (dx + f * 2.6) * S, fy + (dy - 1) * S, S * s, f, h); g.globalAlpha = 1; g.fillStyle = "#100c2c"; person(g, fx + dx * S, fy + dy * S, S * s, f, h); });
  });
}

/* mist rolls over the page, a name rises in it, and it clears on the mountain */
const veil = document.querySelector("#veil"); let since = 0, off = 0;
export const mist = {
  async cover(name, local, lang) {
    clearTimeout(off); since = performance.now(); veil.hidden = false; veil.classList.remove("clear");
    veil.querySelector(".v-local").textContent = local || ""; veil.querySelector(".v-local").lang = lang || "en"; veil.querySelector(".v-name").textContent = name; veil.querySelector(".v-say").textContent = "";
    veil.offsetWidth; veil.classList.add("in");
    await new Promise((r) => setTimeout(r, CALM.matches ? 0 : 620));
  },
  say(text) { if (!veil.hidden) { veil.querySelector(".v-say").textContent = text; } },
  async clear(least = 1900) {                    // give the words time to be read, unless the visitor taps through
    const left = CALM.matches ? 0 : Math.max(0, least - (performance.now() - since));
    await new Promise((r) => { const t = setTimeout(done, left); function done() { clearTimeout(t); veil.removeEventListener("pointerdown", done); removeEventListener("keydown", done); r(); } veil.addEventListener("pointerdown", done); addEventListener("keydown", done); });
    veil.classList.add("clear"); veil.classList.remove("in"); clearTimeout(off); off = setTimeout(() => { veil.hidden = true; }, CALM.matches ? 0 : 1500);
  },
  drop() { clearTimeout(off); veil.classList.remove("in"); veil.hidden = true; },
};

/* things come out of the mist as they are reached */
const eye = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); eye.unobserve(e.target); } }), { rootMargin: "0px 0px -9% 0px" });
export const reveal = (els) => els.forEach((e) => eye.observe(e));
