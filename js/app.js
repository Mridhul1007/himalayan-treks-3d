import { Land, getJSON, CALM } from "./land.js";

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => Math.round(n).toLocaleString("en"), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const track = (path) => window.goatcounter?.count?.({ path, title: path, event: true });
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } } };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LEVELS = [["easy", "Easy"], ["moderate", "Moderate"], ["hard", "Hard"], ["expedition", "Expedition"]];
const PILLARS = [
  ["Weather and footsteps", "You can’t control the storm. You can control your gear, your pace and your next step."],
  ["Slowly, slowly", "Every guide on every Himalayan trail says it. Altitude punishes hurry. So does life."],
  ["Carry only what matters", "A backpack teaches what money can’t: most of what we carry is weight, not value."],
  ["The rope team", "Marcus Aurelius wrote that we are made to work together, like hands and feet. Climbers are roped together for a reason."],
  ["Prayer flags fade", "Nothing lasts. Remembering that isn’t gloomy. It brings clarity. Memento mori, mountain-style."],
  ["Choose the cold morning", "The early start, the cold water, the hard conversation. Small chosen hardships make the big ones easier to bear."],
];
const FIRST = "kedarkantha";

let land = null;
try { land = new Land(Object.assign(document.createElement("div"), { id: "labels" })); window.land = land; }
catch (e) { console.warn("no WebGL", e); }        // the page still reads and filters without the mountains

const ROAD = await getJSON("data/index.json");    // lowest trail first, so the road climbs
const byId = Object.fromEntries(ROAD.map((t) => [t.id, t]));
const dayText = ([a, b]) => (b < 1 ? "Half a day" : a === b ? `${a} day${a > 1 ? "s" : ""}` : b >= 35 ? `${Math.round(a / 7)} to ${Math.round(b / 7)} weeks` : `${a} to ${b} days`);
const stone = (t, tag = "a") => `<${tag} class="stone ${t.level}" ${tag === "a" ? `href="#${t.id}"` : ""} data-id="${t.id}"><span class="cap"${t.local ? ` lang="${t.local[0]}"` : ""}>${esc(t.local ? t.local[1] : t.place)}</span><b>${esc(t.name)}</b><i>${num(t.alt)} m</i></${tag}>`;

/* ----------------------------------------------- the road of milestones */
const road = $("#stones"), go = $("#go");
road.innerHTML = ROAD.map((t) => `<li>${stone(t)}</li>`).join("");
const items = $$("li", road);
let on = -1, settle = 0;
function pass(i, now) {                          // stone i is at the middle of the road
  if (i === on || !ROAD[i]) return;
  items[on]?.firstChild.classList.remove("on"); on = i; items[i].firstChild.classList.add("on");
  const t = ROAD[i]; go.href = `#${t.id}`; go.textContent = `Walk ${t.name}`;
  $("#prev").disabled = !i; $("#next").disabled = i === ROAD.length - 1;
  clearTimeout(settle);
  settle = setTimeout(() => { land?.show(t).catch((e) => console.warn(e)); [i + 1, i - 1].forEach((j) => ROAD[j] && land?.loadSmall(ROAD[j]).catch(() => {})); }, now ? 0 : 110);
}
const middle = (li) => li.offsetLeft + li.offsetWidth / 2 - road.clientWidth / 2;
function nearest() { let best = 0, d = 1e9; items.forEach((li, i) => { const x = Math.abs(middle(li) - road.scrollLeft); if (x < d) { d = x; best = i; } }); return best; }
function slideTo(i, smooth = true) { i = clamp(i, 0, ROAD.length - 1); road.scrollTo({ left: middle(items[i]), behavior: smooth && !CALM.matches ? "smooth" : "instant" }); if (!smooth) pass(i, true); }
let raf = 0;
road.addEventListener("scroll", () => { raf ||= requestAnimationFrame(() => { raf = 0; pass(nearest()); }); }, { passive: true });
road.addEventListener("click", (e) => {
  const li = e.target.closest("li"); if (!li) return; const i = items.indexOf(li);
  if (dragged) { e.preventDefault(); return; }
  if (i !== on) { e.preventDefault(); slideTo(i); }
});
road.addEventListener("focusin", (e) => { const i = items.indexOf(e.target.closest("li")); if (i >= 0 && i !== on && e.target.matches(":focus-visible")) slideTo(i); });
$("#prev").onclick = () => slideTo(on - 1); $("#next").onclick = () => slideTo(on + 1);
// a mouse can drag the road too
let dragged = false;
road.addEventListener("pointerdown", (e) => {
  dragged = false; if (e.pointerType !== "mouse" || e.button) return;
  const x = e.clientX, s = road.scrollLeft;
  const move = (m) => { if (Math.abs(m.clientX - x) > 5) { dragged = true; road.style.scrollSnapType = "none"; } if (dragged) road.scrollLeft = s - (m.clientX - x); };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if (dragged) { slideTo(nearest()); setTimeout(() => { road.style.scrollSnapType = ""; }, 420); } };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
});
road.addEventListener("dragstart", (e) => e.preventDefault());
addEventListener("resize", () => { if (!openId) slideTo(on, false); });

/* ----------------------------------------------------------- the finder */
const F = { q: $("#q"), month: $("#month"), days: $("#days"), where: $("#where"), pillar: null };
F.month.innerHTML = `<option value="">Any month</option>` + MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join("");
const areas = {}; ROAD.forEach((t) => { (areas[t.group] ||= new Set()).add(t.area); });
F.where.innerHTML += ["India", "Nepal", "Around the world"].map((g) => `<optgroup label="${g}"><option value="g:${g}">All of ${g === "Around the world" ? "the rest of the world" : g}</option>${[...areas[g]].sort().map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("")}</optgroup>`).join("");
$("#levels").innerHTML = LEVELS.map(([k, n]) => `<label class="${k}"><input type="checkbox" id="lv-${k}" value="${k}"><i class="pip"></i>${n}</label>`).join("");
const profile = (t) => { const d = t.prof.map((a, i) => `${(i / 59 * 200).toFixed(1)},${(100 - a / 8849 * 98).toFixed(1)}`).join("L"); return `<svg viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100L${d}L200,100Z"/><path d="M${d}"/></svg>`; };
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
ROAD.forEach((t) => { t.find = plain([t.name, t.area, t.group, t.local?.[1] || "", ...t.stops].join(" | ")); });
let all = false;
function filter() {
  const words = plain(F.q.value).split(/\s+/).filter(Boolean), lv = $$("#levels :checked").map((x) => x.value), w = F.where.value;
  const hit = ROAD.filter((t) => words.every((x) => t.find.includes(x)) && (F.month.value === "" || t.months >> +F.month.value & 1) && (!F.days.value || t.days[0] <= +F.days.value)
    && (!w || (w.startsWith("g:") ? t.group === w.slice(2) : t.area === w)) && (!lv.length || lv.includes(t.level)) && (F.pillar == null || t.pillar === F.pillar));
  const busy = words.length || lv.length || w || F.month.value || F.days.value || F.pillar != null, now = new Date().getMonth();
  // highest first; with nothing asked for, what is in season now leads, nearest home first, expeditions last
  const G = ["India", "Nepal", "Around the world"], rank = (t) => (t.months >> now & 1 ? 0 : 10) + G.indexOf(t.group) + (t.level === "expedition" ? 20 : 0);
  hit.sort((a, b) => (busy ? 0 : rank(a) - rank(b)) || b.alt - a.alt);
  const show = all || busy ? hit : hit.slice(0, 12);
  $("#count").innerHTML = `<span>${busy ? `${hit.length} ${hit.length === 1 ? "trail" : "trails"}${F.pillar != null ? ` that teach “${esc(PILLARS[F.pillar][0])}”` : ""}` : `In season now, in ${MONTHS[now]}, first`}</span>${busy ? `<button type="button" id="clear">Clear</button>` : ""}<small>Every profile is drawn to one scale, from sea level to the top of Everest.</small>`;
  $("#list").innerHTML = show.map((t) => `<li><a class="${t.level}" href="#${t.id}"><i class="pip"></i><span><strong>${esc(t.name)}</strong><span>${esc(t.area)}<br>${dayText(t.days)}, ${num(t.alt)} m</span></span>${profile(t)}</a></li>`).join("") || `<li class="none">No trail fits all of that. Try more days or another month.</li>`;
  $("#more").hidden = show.length === hit.length;
}
$("#filters").addEventListener("input", filter); $("#filters").addEventListener("submit", (e) => { e.preventDefault(); $("#list").scrollIntoView({ block: "start" }); });
function clear() { $("#filters").reset(); F.pillar = null; filter(); }
$("#count").addEventListener("click", (e) => { if (e.target.id === "clear") clear(); });
$("#more").onclick = () => { all = true; filter(); };
$("#signs").innerHTML = PILLARS.map(([n, x], i) => `<li><div class="board"><h3>${n}</h3><p>${x}</p><a href="#finder" data-pillar="${i}">${ROAD.filter((t) => t.pillar === i).length} trails that teach it</a></div></li>`).join("");
$("#signs").addEventListener("click", (e) => { const a = e.target.closest("[data-pillar]"); if (!a) return; clear(); F.pillar = +a.dataset.pillar; filter(); });
filter();

/* -------------------------------------------------------------- a trail */
let openId = null, T = null, marks = [], homeY = 0, playing = false, more = null, S = [];
const story = $("#story"), pane = $("#pane"), wait = $("#wait");
const lookup = () => (more ||= Promise.all([getJSON("data/treks.json"), getJSON("data/terrain/manifest.json"), getJSON("data/plan.json"), getJSON("data/feel.json").catch(() => ({}))]).catch((e) => { more = null; throw e; }));

function gear(P, kit) {                          // kits stack up: day < lodge < camp < high; the expedition kit stands alone
  const levels = P.order.includes(kit) ? P.order.slice(0, P.order.indexOf(kit) + 1) : [kit], groups = {};
  levels.forEach((k) => { const K = P.kits[k]; (K.drop || []).forEach((d) => Object.values(groups).forEach((g) => { const i = g.indexOf(d); if (i >= 0) g.splice(i, 1); })); Object.entries(K.groups).forEach(([g, x]) => (groups[g] ||= []).push(...x)); });
  return { ...P.kits[kit], groups };
}
const km = (k) => (k < 9.95 ? k.toFixed(1).replace(/\.0$/, "") : k.toFixed(0));

function write(t, info, plan, feel) {
  const st = info.stats, seen = new Set(), p = plan.treks[t.id], f = feel[t.id] || {};
  S = []; info.segments.forEach((s) => s.points.forEach((x) => { if (x.landmark && !seen.has(x.name)) { seen.add(x.name); S.push({ ...x, summit: s.type === "summit" }); } }));
  const done = new Set(store.get(`packed:${t.id}`) || []);
  const near = ROAD.filter((x) => x.id !== t.id && x.level !== "expedition").map((x) => [x, (x.area === t.area ? 0 : x.group === t.group ? 3 : 9) + Math.abs(x.alt - t.alt) / 700 + (x.level === t.level ? 0 : 1)]).sort((a, b) => a[1] - b[1]).slice(0, 3).map((x) => x[0]);
  let html = `<section class="intro">
    ${t.local ? `<p class="local" lang="${t.local[0]}">${esc(t.local[1])}</p>` : ""}<h1 tabindex="-1">${esc(t.name)}</h1><p class="sub">${esc(info.subtitle)}</p><p>${esc(info.intro)}</p>
    <dl class="facts ${t.level}"><div><dt>Where</dt><dd>${esc(info.region)}</dd></div><div><dt>How long</dt><dd>${esc(st.duration)}</dd></div><div><dt>How hard</dt><dd><i class="pip"></i>${esc(st.difficulty)}</dd></div><div><dt>How high</dt><dd>${esc(st.maxAlt)}</dd></div><div><dt>How far</dt><dd>${esc(st.distance)}</dd></div><div><dt>When</dt><dd>${esc(st.season)}</dd></div></dl>
    <div class="acts"><button type="button" class="big" data-play>Start walking</button>${p ? `<button type="button" class="big plain" data-plan>Plan the trip</button>` : ""}</div></section>`;
  html += S.map((s, i) => `<section class="stop${s.summit ? " summit" : ""}" data-stop="${i}"><div class="post"><p class="day">${s.day ? `Day<b>${s.day}</b>` : `Stop<b>${i + 1}</b>`}</p><div><h2>${esc(s.name)}</h2><p>${num(s.alt)} m<span class="km"></span></p></div></div>
    <p>${esc(s.text)}</p>${f[s.name] ? `<dl class="feel"><div><dt>In the body</dt><dd>${esc(f[s.name][0])}</dd></div><div><dt>In the mind</dt><dd>${esc(f[s.name][1])}</dd></div></dl>` : ""}<ul class="shots" hidden></ul></section>`).join("");
  html += `<section class="end"><div class="board"><p><small>What this trail teaches</small></p><h3>${esc(info.lesson[0])}</h3><p>${esc(info.lesson[1])}</p></div>`;
  if (p) {
    const bag = gear(plan, p.kit), row = (x) => `<label><input type="checkbox" value="${esc(x)}"${done.has(x) ? " checked" : ""}><span>${esc(x)}</span></label>`;
    html += `<h2 id="plan-h">Before you go</h2><dl class="plan"><div><dt>Getting there</dt><dd>${esc(p.reach)}</dd></div><div><dt>Permits</dt><dd>${esc(p.permits)}</dd></div><div><dt>Your bag</dt><dd>${esc(bag.label)} kit. ${esc(bag.pack)}, ${esc(bag.weight)}.</dd></div></dl><p class="quiet">${esc(plan.note)}</p>
      <h2>Packing list</h2><p>Tick things off as they go in. This device remembers.</p><div class="kit">${p.add?.length ? `<h3>For this trail</h3>${p.add.map(row).join("")}` : ""}${Object.entries(bag.groups).map(([g, x]) => `<h3>${esc(g)}</h3>${x.map(row).join("")}`).join("")}</div>`;
  }
  html += `<h2>Further down the road</h2><div class="nexts">${near.map((x) => stone(x)).join("")}</div>${Object.keys(f).length ? `<p class="quiet">Body and mind notes are typical experiences, estimated from altitude studies and trip reports. They are not medical advice.</p>` : ""}</section>`;
  story.innerHTML = html;
}

async function open(id) {
  const t = byId[id];
  if (!openId) homeY = scrollY;
  stop(); openId = id; T = null; S = []; marks = [];
  $("#home").hidden = true; $("#walk").hidden = false; story.innerHTML = ""; scrollTo(0, 0);
  $("#read").innerHTML = ""; $("#dock").style.visibility = "hidden"; $("#straight").hidden = true;
  document.title = `${t.name} trek in 3D · Social Himalayan Stoics`;
  if (land) { land.close(); land.mount(pane); land.visible = true; land.mode = "walk"; land.active = null; land.morph.visible = land.roadLine.visible = land.roadCase.visible = false; land.dirty = 3; }
  wait.textContent = "Raising the ground…";
  try {
    const [treks, man, plan, feel] = await lookup(); if (openId !== id) return;
    const info = treks.treks.find((x) => x.id === id);
    write(t, info, plan, feel); $("h1", story).focus({ preventScroll: true }); track(`begin/${id}`); shots(id);
    if (!land) { wait.textContent = "The 3D ground needs WebGL, which this browser has switched off."; return; }
    const got = await land.open(id, man[id], info, () => openId === id); if (!got || openId !== id) return;
    T = got; wait.textContent = ""; T.stops.forEach((s, i) => { const e = $(`[data-stop="${i}"] .km`); if (e) e.textContent = i ? `, ${km(s.km)} km in` : ", the start"; });
    plot(); measure(); read();
  } catch (e) { console.warn(e); if (openId === id) wait.textContent = "This trail didn’t load. Check your connection and try again."; }
}
function home(anchor) {
  if (openId) { stop(); openId = null; T = null; $("#walk").hidden = true; $("#home").hidden = false; document.title = title; story.innerHTML = "";
    if (land) { land.road(); land.mount($("#hero-view")); }
    slideTo(on < 0 ? ROAD.findIndex((t) => t.id === FIRST) : on, false); if (!anchor) scrollTo(0, homeY); }
  if (anchor) $(anchor)?.scrollIntoView();
}
const title = document.title;

/* The page scroll is the only clock. Each stop sits at a point on the route; between two stops the walker is between them. */
const line = () => { const r = pane.getBoundingClientRect(); return r.width >= innerWidth - 2 ? r.bottom + innerHeight * .16 : innerHeight * .3; };
function measure() {
  if (!T) return; const L = line();
  marks = $$("[data-stop]", story).map((el, i) => ({ y: el.getBoundingClientRect().top + scrollY - L, p: T.stops[i].p }));
  if (marks.length) { marks.start = Math.max(0, marks[0].y - innerHeight * .45); marks.end = $(".end", story).getBoundingClientRect().top + scrollY - L; }
}
function where(y) {                              // scroll position -> share of the route
  const m = marks; if (!m.length || y <= m[0].y) return 0;
  for (let i = 1; i < m.length; i++) if (y < m[i].y) { const f = (y - m[i - 1].y) / (m[i].y - m[i - 1].y), g = clamp((f - .12) / .76, 0, 1); return m[i - 1].p + (m[i].p - m[i - 1].p) * g; }   // pause a little at each stop
  return m.at(-1).p;
}
function scrollFor(p) { const m = marks; let i = 1; while (i < m.length - 1 && m[i].p < p) i++; if (m.length < 2) return m[0]?.y || 0; const a = m[i - 1], b = m[i], g = clamp((p - a.p) / (b.p - a.p || 1), 0, 1); return a.y + (b.y - a.y) * (g <= 0 ? 0 : g >= 1 ? 1 : .12 + g * .76); }
function read() {
  if (!T || !marks.length) return;
  const y = scrollY, p = where(y), n = marks.length - 1;
  land.goal.p = p;
  land.goal.over = y < marks[0].y ? clamp((marks[0].y - y) / Math.max(1, marks[0].y - marks.start), 0, 1) : clamp((y - marks.end + 120) / 200, 0, 1);
  let i = 0; while (i < n && y >= marks[i + 1].y - 140) i++;
  const act = land.goal.over > .6 ? null : i; if (land.active !== act) { land.active = act; }
  land.dirty = 2; $("#dock").style.visibility = "visible";
  const here = T.stops.find((s) => Math.abs(s.p - p) < .006), a = here ? here.alt : land.altAt(p); $("#read").innerHTML = `<span>${land.goal.over > .6 && y < marks[0].y ? "Drag to walk the trail" : esc(S[i].name)}</span><span>${num(a)} m, ${km(p * T.km)} of ${km(T.km)} km</span>`;
  $("#pin").style.left = `${p * 100}%`; $("#pin").style.setProperty("--y", `${plotY(land.altAt(p))}%`); $("#cut rect")?.setAttribute("width", p * 1000);
  const r = $("#scrub"); if (document.activeElement !== r || playing) r.value = p * 1000; r.setAttribute("aria-valuetext", `${S[i].name}, ${num(a)} metres`);
}
let plotY = () => 50;
function plot() {
  const lo = Math.min(...T.alt), hi = Math.max(...T.alt), pad = Math.max(0, 400 - (hi - lo)) / 2; plotY = (a) => 88 - (a - lo + pad) / (hi - lo + pad * 2) * 80;
  const n = 240, d = Array.from({ length: n + 1 }, (_, i) => `${(i / n * 1000).toFixed(1)},${plotY(land.altAt(i / n)).toFixed(1)}`).join("L");
  $("#plot").innerHTML = `<defs><clipPath id="cut"><rect width="0" height="100"/></clipPath></defs><path class="a" d="M0,100L${d}L1000,100Z"/><path class="b" clip-path="url(#cut)" d="M0,100L${d}L1000,100Z"/>${T.stops.map((s) => `<path class="t" d="M${s.p * 1000},${plotY(s.alt)}V100"/>`).join("")}<path class="c" d="M${d}"/>`;
}
let tickRaf = 0;
addEventListener("scroll", () => { if (openId) tickRaf ||= requestAnimationFrame(() => { tickRaf = 0; read(); }); else seen(); }, { passive: true });
new ResizeObserver(() => { if (openId) { measure(); read(); } }).observe(story);
addEventListener("resize", () => { if (openId) { measure(); read(); } });
$("#scrub").addEventListener("input", (e) => { stop(); if (marks.length) scrollTo({ top: scrollFor(e.target.value / 1000), behavior: "instant" }); });

/* walk it for me: scrolls the page at a steady pace, and hands back control at the first touch */
let at = 0;
function play() {
  if (!T || playing) return; playing = true; $("#play").classList.add("on"); $("#play").setAttribute("aria-label", "Stop walking");
  const last = marks.at(-1).y, full = last - marks[0].y, secs = Math.max(20, marks.length * 6);
  at = scrollY; if (at >= last - 4) { at = marks[0].y; scrollTo({ top: at, behavior: "instant" }); }
  if (at < marks[0].y) at = Math.max(at, marks.start);
  let prev = performance.now();
  const go = (t) => { if (!playing) return; const dt = Math.min(.05, (t - prev) / 1000); prev = t; at += dt * full / secs * (at < marks[0].y ? 1.6 : 1); scrollTo({ top: at, behavior: "instant" }); if (at < last) requestAnimationFrame(go); else stop(); };
  requestAnimationFrame(go);
}
function stop() { if (!playing) return; playing = false; $("#play").classList.remove("on"); $("#play").setAttribute("aria-label", "Walk the trail for me"); }
$("#play").onclick = () => (playing ? stop() : play());
["wheel", "touchstart"].forEach((n) => addEventListener(n, (e) => { if (!e.target.closest?.("#dock, [data-play]")) stop(); }, { passive: true }));
addEventListener("keydown", (e) => { if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", "Escape"].includes(e.key)) stop(); });

/* turn the map with a finger or the mouse; up and down still scrolls the page */
const hands = new Map(); let pinch = 0;
pane.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; hands.set(e.pointerId, e); pane.setPointerCapture(e.pointerId); pinch = 0; });
pane.addEventListener("pointermove", (e) => {
  const was = hands.get(e.pointerId); if (!was || !land) return;
  if (hands.size === 2) { hands.set(e.pointerId, e); const [a, b] = [...hands.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(pinch / d); pinch = d; return; }
  land.goal.yaw -= (e.clientX - was.clientX) / pane.clientWidth * 3.2; hands.set(e.pointerId, e); $("#straight").hidden = false;
});
["pointerup", "pointercancel"].forEach((n) => pane.addEventListener(n, (e) => { hands.delete(e.pointerId); pinch = 0; }));
const zoom = (k) => { if (land) { land.goal.zoom = clamp(land.goal.zoom * k, .5, 2); $("#straight").hidden = false; } };
$("#zin").onclick = () => zoom(.78); $("#zout").onclick = () => zoom(1.28);
$("#straight").onclick = () => { land.goal.yaw = 0; land.goal.zoom = 1; $("#straight").hidden = true; };

story.addEventListener("click", (e) => {
  if (e.target.closest("[data-play]")) play();
  if (e.target.closest("[data-plan]")) { const y = $("#plan-h").getBoundingClientRect().top + scrollY - (innerWidth <= 820 ? pane.clientHeight + 16 : 80); scrollTo({ top: y, behavior: "instant" }); }
  const b = e.target.closest(".shots button"); if (b) photo(b);
});
story.addEventListener("change", (e) => { if (e.target.closest(".kit")) store.set(`packed:${openId}`, $$(".kit :checked", story).map((x) => x.value)); });
$("#share").onclick = async (e) => {
  const u = new URL(location.href), site = $("link[rel=canonical]").href; const url = u.href.startsWith(site) ? `${site}treks/${openId}/` : `${u.origin}${u.pathname}#${openId}`;
  let ok = true; try { await navigator.clipboard.writeText(url); track(`share/${openId}`); } catch { ok = false; }
  e.target.textContent = ok ? "Link copied" : "Copy it from the address bar"; setTimeout(() => { e.target.textContent = "Copy link"; }, 2200);
};

/* photos of each stop, loaded from Wikimedia Commons with their author and licence */
const pic = (ph, w) => { const n = encodeURIComponent(ph.f.replace(/ /g, "_")); return ph.w > w ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${ph.p}/${n}/${w}px-${n}` : `https://upload.wikimedia.org/wikipedia/commons/${ph.p}/${n}`; };
let shown = {}, cur = [];
async function shots(id) {
  shown = await getJSON(`data/photos/${id}.json`).catch(() => ({})); if (openId !== id) return;
  $$("[data-stop]", story).forEach((el, i) => {
    const set = shown[S[i].name], ul = $(".shots", el); if (!set?.length) return;
    ul.innerHTML = set.map((ph, k) => `<li><button type="button" data-k="${k}" aria-label="Photo ${k + 1} of ${esc(S[i].name)}, larger"><img src="${esc(pic(ph, 330))}" alt="" loading="lazy" decoding="async" height="170"></button><small>${esc(ph.a)}, ${esc(ph.l)}</small></li>`).join("");
    ul.hidden = false;
    $$("img", ul).forEach((im) => im.addEventListener("error", () => { im.closest("li").hidden = true; if (!$("li:not([hidden])", ul)) ul.hidden = true; }));
  });
}
const box = $("#photo");
function photo(b) { const el = b.closest("[data-stop]"), name = S[+el.dataset.stop].name; cur = [shown[name], +b.dataset.k, name]; flip(0); box.showModal(); }
function flip(d) {
  const [set, k, name] = cur, i = (k + d + set.length) % set.length, ph = set[i]; cur[1] = i;
  $("img", box).src = pic(ph, 1280); $("img", box).alt = `${name}, photo ${i + 1} of ${set.length}`;
  $("figcaption", box).innerHTML = `${esc(name)}. Photo by ${esc(ph.a)}, <a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(ph.f.replace(/ /g, "_"))}" target="_blank" rel="noopener">${esc(ph.l)}, Wikimedia Commons</a>`;
  $(".p-prev").hidden = $(".p-next").hidden = set.length < 2;
}
$(".p-prev").onclick = () => flip(-1); $(".p-next").onclick = () => flip(1); $(".p-close").onclick = () => box.close();
box.addEventListener("click", (e) => { if (e.target.tagName === "FIGURE") box.close(); });
box.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") flip(-1); if (e.key === "ArrowRight") flip(1); });

/* ------------------------------------------------- addresses: #everest opens a trail, #finder a section */
function seen() { if (land) land.visible = scrollY < innerHeight; }
function route() {
  let h = location.hash.slice(1); h = { idea: "believe", world: "finder", trails: "finder", "journey-start": "finder" }[h] || h;   // sections of the earlier site
  if (byId[h]) { if (h !== openId) open(h); } else home(["finder", "believe", "about", "top"].includes(h) && (!openId || h !== "top") ? `#${h}` : null);
}
// trail links in the footer have plain pages for search engines; here they open in place
document.addEventListener("click", (e) => { const a = e.target.closest('a[href^="treks/"]'), id = a?.getAttribute("href").split("/")[1]; if (byId[id] && !e.metaKey && !e.ctrlKey) { e.preventDefault(); location.hash = id; } });
addEventListener("hashchange", route);
land?.mount($("#hero-view"));
slideTo(ROAD.findIndex((t) => t.id === FIRST), false);
const asked = new URLSearchParams(location.search).get("trek");      // older shared links
if (byId[asked] && !location.hash) history.replaceState(null, "", `${location.pathname}#${asked}`);
route();
