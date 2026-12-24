// One day in the mountains, as paint. 0 is the dark before dawn, .5 noon, 1 night. Everything on the site that has
// a time of day (the 3D ground, the sky, the paper beside a trail) takes its colours from here.
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
//        when  sky: top      middle     horizon    mist       light on the ground   shade on the ground  mist night paper
const DAY = [
  [0,    "#0a0f30", "#1a2157", "#353d7c", "#252c62", [.50, .60, 1.05], [.24, .30, .66], .75, 1, "#e7e4f1"],
  [.09,  "#1c2263", "#5c4a92", "#e58a7d", "#5e5a98", [1.30, .78, .72], [.30, .34, .74], .85, .35, "#f1e6ec"],
  [.15,  "#2c3a84", "#a8689c", "#ffb67c", "#c993ab", [1.42, .98, .72], [.42, .42, .80], .75, 0, "#fbece2"],
  [.28,  "#23689f", "#7fb6cf", "#fce3bd", "#dbe3e6", [1.22, 1.08, .88], [.56, .66, .96], .45, 0, "#fbf3e4"],
  [.5,   "#17639e", "#5fafd4", "#dff0ec", "#d9ebee", [1.14, 1.10, 1.0], [.60, .74, 1.0], .22, 0, "#f7f5ea"],
  [.7,   "#2f5690", "#d99a78", "#ffd68a", "#efc293", [1.40, 1.08, .66], [.58, .50, .80], .38, 0, "#fdf0d6"],
  [.83,  "#1f2163", "#93508f", "#ff8159", "#a7638f", [1.45, .74, .60], [.38, .34, .72], .62, .15, "#f7e3dd"],
  [.93,  "#10154a", "#3a2f78", "#a4588c", "#3d3a7c", [.70, .60, .95], [.26, .29, .66], .75, .8, "#ebe2ee"],
  [1,    "#0a0f30", "#1a2157", "#353d7c", "#252c62", [.50, .60, 1.05], [.24, .30, .66], .75, 1, "#e7e4f1"],
].map(([at, top, mid, low, haze, light, shade, mist, night, paper]) => ({ at, top: rgb(top), mid: rgb(mid), low: rgb(low), haze: rgb(haze), light, shade, mist: [mist], night: [night], paper: rgb(paper) }));
const KEYS = Object.keys(DAY[0]).filter((k) => k !== "at");

export function hour(t) {
  t = Math.min(1, Math.max(0, t));
  let i = 0; while (i < DAY.length - 2 && t > DAY[i + 1].at) i++;
  const a = DAY[i], b = DAY[i + 1]; let f = (t - a.at) / (b.at - a.at); f = f * f * (3 - 2 * f);
  const o = {}; KEYS.forEach((k) => { o[k] = a[k].map((v, j) => v + (b[k][j] - v) * f); });
  // sunrise touches the summit first and runs down to the valley; at dusk the last light climbs back up
  o.line = t < .5 ? Math.max(-.4, 1.15 - (t - .05) / .13 * 1.5) : Math.min(1.15, -.4 + (t - .79) / .12 * 1.55);
  if (o.line < -.4) o.line = -.4;
  const s = (t - .07) / .82; o.sun = [.86 - s * .7, Math.sin(Math.PI * s) * .8 + .1];
  return o;
}
export const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
// the hour of trail i on the road: dawn where a visitor arrives, night at the top of Everest, and back to noon in the low hills
export const roadHour = (i, start, last) => (i <= start ? .5 - .37 * (i / start) ** 1.6 : .13 + .87 * ((i - start) / (last - start)) ** .9);
