// Prayer flags in the wind, drawn on a canvas over the map.
const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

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
let gust = 0, y0 = scrollY;
addEventListener("scroll", () => { gust = Math.min(1.6, gust + Math.abs(scrollY - y0) / 500); y0 = scrollY; }, { passive: true });
export function flags(el) {
  const COL = ["#3f7fd0", "#f6efdf", "#e2483d", "#2f9a62", "#ffcf00"];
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
