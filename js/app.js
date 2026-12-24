import { Land, getJSON, CALM } from "./land.js";
import { hour, css, roadHour } from "./hours.js";
import { flags, fire, mist, reveal } from "./scenes.js";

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
const START = ROAD.findIndex((t) => t.id === FIRST); ROAD.forEach((t, i) => { t.hour = roadHour(i, START, ROAD.length - 1); });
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
  if (land && !openId) { land.goal.hour = t.hour; if (!now) land.pace = 1.5; }
  hourLine(t); clearTimeout(settle);
  settle = setTimeout(() => { land?.show(t).catch((e) => console.warn(e)); [i + 1, i - 1].forEach((j) => ROAD[j] && land?.loadSmall(ROAD[j]).catch(() => {})); }, now ? 0 : 110);
}
const middle = (li) => li.offsetLeft + li.offsetWidth / 2 - road.clientWidth / 2;
let mids = [];
const nearest = () => mids.reduce((b, m, i) => (Math.abs(m - road.scrollLeft) < Math.abs(mids[b] - road.scrollLeft) ? i : b), 0);
// the stones stand along the brow of a hill, and the one in front of you is the closest
function brow() {
  const W = road.clientWidth, x = road.scrollLeft, sw = items[0].offsetWidth, drop = $(".verge > svg").getBoundingClientRect().height * .4;
  mids.forEach((m, i) => {
    const d = (m - x) / (W / 2); if (Math.abs(d) > 1.35) return;
    const near = Math.max(0, 1 - Math.abs(m - x) / (sw * 1.25)), n = near * near * (3 - 2 * near);
    items[i].style.transform = `translate(${(d * sw * .16 * (1 - n) * 4 * Math.min(1, Math.abs(m - x) / sw)).toFixed(1)}px,${(d * d * drop).toFixed(1)}px) rotate(${(d * 7).toFixed(2)}deg) scale(${(.8 + n * .42).toFixed(3)})`;
    items[i].style.zIndex = near > .5 ? 2 : 1;
  });
  $("#lane").style.strokeDashoffset = x;
}
const survey = () => { mids = items.map(middle); if (mids[1]) brow(); };
/* what the light is doing, in words */
const LIGHT = [[.06, "Before dawn on"], [.2, "First light on"], [.38, "Morning on"], [.6, "Midday over"], [.77, "Long gold light on"], [.9, "Last light on"], [2, "Stars over"]];
let said = 0;
function hourLine(t) { const el = $("#hour"), text = `${LIGHT.find((x) => t.hour < x[0])[1]} ${t.name}`; el.classList.remove("in"); clearTimeout(said); said = setTimeout(() => { el.textContent = text; el.classList.add("in"); }, 380); }
function slideTo(i, smooth = true) { i = clamp(i, 0, ROAD.length - 1); road.scrollTo({ left: middle(items[i]), behavior: smooth && !CALM.matches ? "smooth" : "instant" }); if (!smooth) pass(i, true); }
let raf = 0;
road.addEventListener("scroll", () => { raf ||= requestAnimationFrame(() => { raf = 0; brow(); pass(nearest()); }); }, { passive: true });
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
addEventListener("resize", () => { if (!openId) { survey(); slideTo(on, false); } });

/* ----------------------------------------------------------- the finder */
const F = { q: $("#q"), month: $("#month"), days: $("#days"), where: $("#where"), pillar: null };
F.month.innerHTML = `<option value="">Any month</option>` + MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join("");
const areas = {}; ROAD.forEach((t) => { (areas[t.group] ||= new Set()).add(t.area); });
F.where.innerHTML += ["India", "Nepal", "Around the world"].map((g) => `<optgroup label="${g}"><option value="g:${g}">All of ${g === "Around the world" ? "the rest of the world" : g}</option>${[...areas[g]].sort().map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("")}</optgroup>`).join("");
$("#levels").innerHTML = LEVELS.map(([k, n]) => `<label class="${k}"><input type="checkbox" id="lv-${k}" value="${k}"><i class="pip"></i>${n}</label>`).join("");
// Every result is a ridge cut from the trail's real climb. Stacked, they make one landscape: pale and far at the top, dark and near below.
const HILLS = [[0, 250, 226, 206], [.2, 243, 189, 152], [.42, 222, 129, 128], [.6, 158, 82, 140], [.78, 84, 52, 122], [1, 33, 25, 74]];
const hill = (f) => { let i = 0; while (i < HILLS.length - 2 && f > HILLS[i + 1][0]) i++; const a = HILLS[i], b = HILLS[i + 1], k = (f - a[0]) / (b[0] - a[0]); return [1, 2, 3].map((j) => Math.round(a[j] + (b[j] - a[j]) * k)); };
const bright = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const relief = (t) => Math.max(...t.prof) - Math.min(...t.prof);
const ridge = (t) => { const lo = Math.min(...t.prof), k = (26 + 66 * Math.min(1, relief(t) / 3200)) / Math.max(60, relief(t)); return `<svg viewBox="0 0 590 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,101L${t.prof.map((a, i) => `${i * 10},${(96 - (a - lo) * k).toFixed(1)}`).join("L")}L590,101Z"/></svg>`; };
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
  $("#count").innerHTML = `<span>${busy ? `${hit.length} ${hit.length === 1 ? "trail" : "trails"}${F.pillar != null ? ` that teach “${esc(PILLARS[F.pillar][0])}”` : ""}` : `In season now, in ${MONTHS[now]}, first`}</span>${busy ? `<button type="button" id="clear">Clear</button>` : ""}<small>Each ridge is that trail’s real climb, start to finish.</small>`;
  let prev = [251, 236, 226];
  $("#list").innerHTML = show.map((t, i) => {
    const c = hill(show.length < 2 ? .8 : (i + (12 - Math.min(12, show.length)) * .5) / (show.length - 1 + (12 - Math.min(12, show.length)) * .5)), li = `<li class="rv" style="--back:rgb(${prev});--c:rgb(${c});--i:${i % 12}"><a class="${t.level}${bright(c) < .2 ? " night" : ""}" href="#${t.id}">${ridge(t)}<span class="row"><i class="pip"></i><strong>${esc(t.name)}</strong><span>${esc(t.area)}</span><span>${dayText(t.days)}</span><b>${num(t.alt)} m</b></span></a></li>`;
    prev = c; return li;
  }).join("") || `<li class="none">No ridge fits all of that. Try more days or another month.</li>`;
  $("#finder").style.setProperty("--near", hit.length ? `rgb(${prev})` : "rgb(33,25,74)"); reveal($$("#list .rv"));
  $("#more").hidden = show.length === hit.length;
}
$("#filters").addEventListener("input", filter); $("#filters").addEventListener("submit", (e) => { e.preventDefault(); $("#list").scrollIntoView({ block: "start" }); });
function clear() { $("#filters").reset(); F.pillar = null; filter(); }
$("#count").addEventListener("click", (e) => { if (e.target.id === "clear") clear(); });
$("#more").onclick = () => { all = true; filter(); };
const ART = [
  `<path class="f sky" d="M46 46c-12 0-19-8-17-18 2-9 11-13 19-10 4-12 24-15 32-4 9-6 24-1 24 12 9 2 12 20-3 20Z"/><path d="m44 58-7 15M62 58l-7 15M80 58l-7 15M98 58l-7 15"/><path class="f" d="M134 84c-6-13-3-27 6-28 9 0 11 13 5 27Zm2 6 10-1c2 8-1 13-5 13s-6-5-5-12ZM166 58c-3-13 2-26 11-25 9 2 8 16 0 28Zm0 6 10 2c0 8-4 13-8 12s-4-7-2-14Z"/>`,
  `<path class="f snow" d="M100 8 178 104H22Z"/><path d="M100 8 78 34l12-4 10 8 9-9 13 5Z" fill="#fffaf0"/><path class="way" d="M34 98c40-2 112-2 112-12S62 82 62 72s62 0 62-10-40-2-40-12 30 0 26-12-8-10-10-20"/><path class="f red" d="M58 66a5 5 0 1 1 .1 0M52 82l2-13h8l3 13"/>`,
  `<path class="f red" d="M66 40c0-20 68-20 68 0v54c0 8-68 8-68 0Z"/><path class="f sky" d="M74 66h52v30H74Z"/><path class="f snow" d="M70 20c0-9 60-9 60 0s-60 9-60 0Z"/><path d="M86 26V12q14-8 28 0v14M66 48H54v36h12M134 48h12v36h-12M92 66v10h16V66M84 40h32"/>`,
  `<path class="f snow" d="M8 104 188 22v82Z"/><path class="way" d="M52 66q24 6 44-20t46-22"/><path class="f red" d="M52 52a6 6 0 1 1 .1 0M45 80l2-26h10l4 22"/><path class="f sky" d="M97 32a6 6 0 1 1 .1 0M90 60l2-26h10l4 21"/><path class="f yel" d="M143 11a6 6 0 1 1 .1 0M136 40l2-27h10l4 20"/><path d="m64 48 4 28M110 28l4 26M155 8l4 26"/>`,
  `<path d="M14 100 26 10M186 100 174 10M26 14q74 46 148 0"/><path class="f sky" d="m40 21 21 8-3 26-22-7Z"/><path class="f snow" d="m66 31 21 4-1 26-22-3Z"/><path class="f red" opacity=".75" d="m92 36 20-1 2 26-22 1Z"/><path class="f grn" opacity=".5" d="m117 34 20-5 4 26-21 5Z"/><path class="f" opacity=".25" d="m142 27 19-8 6 25-20 8Z"/><path d="m60 74 3 6M92 82l2 7M126 78l3 8M152 70l5 7" opacity=".6"/>`,
  `<path class="f red" d="M62 74a38 38 0 0 1 76 0Z"/><path d="M100 22V8M66 34 56 24M134 34l10-10M48 60l-14-5M152 60l14-5"/><path class="f snow" d="M4 104 46 62l20 16 30-24 34 28 24-16 42 38Z"/><path class="f yel" d="M86 84h30v14q0 8-15 8t-15-8ZM116 88q11 0 8 8-3 5-9 3"/><path d="M94 78q-5-6 0-11M106 78q-5-6 0-11"/>`,
];
$("#signs").innerHTML = PILLARS.map(([n, x], i) => `<li class="rv"><div class="board"><svg class="art" viewBox="0 0 200 110" aria-hidden="true">${ART[i]}</svg><h3>${n}</h3><p>${x}</p><a href="#finder" data-pillar="${i}">${ROAD.filter((t) => t.pillar === i).length} trails that teach it</a></div></li>`).join("");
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
  html += S.map((s, i) => `<section class="stop rv${s.summit ? " summit" : ""}" data-stop="${i}"><div class="post"><p class="day">${s.day ? `Day<b>${s.day}</b>` : `Stop<b>${i + 1}</b>`}</p><div><h2>${esc(s.name)}</h2><p>${num(s.alt)} m<span class="km"></span></p></div></div>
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
  stop(); openId = id; clearTimeout(settle); T = null; S = []; marks = [];
  await mist.cover(t.name, t.local?.[1], t.local?.[0]); if (openId !== id) return;
  $("#home").hidden = true; $("#walk").hidden = false; story.innerHTML = ""; scrollTo(0, 0);
  $("#read").innerHTML = ""; $("#dock").style.visibility = "hidden"; $("#straight").hidden = true;
  document.title = `${t.name} trek in 3D · Social Himalayan Stoics`;
  if (land) { land.close(); land.mount(pane); land.visible = true; land.mode = "walk"; land.active = null; land.morph.visible = land.roadLine.visible = land.roadCase.visible = false; land.goal.hour = land.now.hour = .06; land.pace = 3; land.dirty = 3; }
  wait.textContent = "Raising the ground…";
  try {
    const [treks, man, plan, feel] = await lookup(); if (openId !== id) return;
    const info = treks.treks.find((x) => x.id === id); mist.say(info.lesson[0]);
    write(t, info, plan, feel); $("#story h1").focus({ preventScroll: true }); track(`begin/${id}`); shots(id);
    if (!land) { wait.textContent = "The 3D ground needs WebGL, which this browser has switched off."; mist.clear(); reveal($$(".rv", story)); return; }
    const got = await land.open(id, man[id], info, () => openId === id); if (!got || openId !== id) return;
    T = got; wait.textContent = ""; T.stops.forEach((s, i) => { const e = $(`[data-stop="${i}"] .km`); if (e) e.textContent = i ? `, ${km(s.km)} km in` : ", the start"; });
    plot(); measure(); land.hold = true; await mist.clear(); if (openId !== id) return; land.hold = false; read(); reveal($$(".rv", story));
  } catch (e) { console.warn(e); if (openId === id) { wait.textContent = "This trail didn’t load. Check your connection and try again."; mist.clear(0); } }
}
function home(anchor) {
  if (openId) { mist.drop(); if (land) land.hold = false; stop(); openId = null; T = null; $("#walk").hidden = true; $("#home").hidden = false; document.title = title; story.innerHTML = "";
    if (land) { land.road(); land.pace = 1.5; land.mount($("#hero-view")); } survey();
    slideTo(on < 0 ? START : on, false); if (!anchor) scrollTo(0, homeY); }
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
  // the walk is one long day: it starts at sunrise, the summit gets the afternoon, and the last pages are read by starlight
  const late = clamp((y - marks.end) / (innerHeight * .9), 0, 1); land.goal.hour = p > 0 ? .15 + p * .69 + late * .15 : .13;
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
  $("#plot").innerHTML = `<defs><linearGradient id="dayfill">${[.13, .3, .5, .7, .83, .9].map((h, i) => `<stop offset="${i / 5}" stop-color="${css(hour(h).low)}"/>`).join("")}</linearGradient><clipPath id="cut"><rect width="0" height="100"/></clipPath></defs><path class="a" d="M0,100L${d}L1000,100Z"/><path class="b" clip-path="url(#cut)" d="M0,100L${d}L1000,100Z"/>${T.stops.map((s) => `<path class="t" d="M${s.p * 1000},${plotY(s.alt)}V100"/>`).join("")}<path class="c" d="M${d}"/>`;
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
function seen() { if (land) land.visible = scrollY < innerHeight * 1.05; }
function route() {
  let h = location.hash.slice(1); h = { idea: "believe", world: "finder", trails: "finder", "journey-start": "finder" }[h] || h;   // sections of the earlier site
  if (byId[h]) { if (h !== openId) open(h); } else home(["finder", "believe", "about", "top"].includes(h) && (!openId || h !== "top") ? `#${h}` : null);
}
// trail links in the footer have plain pages for search engines; here they open in place
document.addEventListener("click", (e) => { const a = e.target.closest('a[href^="treks/"]'), id = a?.getAttribute("href").split("/")[1]; if (byId[id] && !e.metaKey && !e.ctrlKey) { e.preventDefault(); location.hash = id; } });
addEventListener("hashchange", route);
/* the page takes its paper and its hill from the hour in the scene */
let toned = -1;
function tone(h) {
  if (Math.abs(h - toned) < .003) return; toned = h; const k = hour(h), st = document.documentElement.style, dim = (c, f) => css(c.map((v, i) => v * f + [.05, .04, .12][i] * (1 - f)));
  st.setProperty("--paper", css(k.paper)); st.setProperty("--hill", dim(k.haze.map((v, i) => v * k.shade[i]), .34)); st.setProperty("--stone", css(k.paper.map((v, i) => Math.min(1, v * (.72 + .28 * Math.min(1, k.light[i]))))));
}
if (land) land.onframe = (n) => tone(n.hour); else tone(.13);
flags($("#flags")); fire($("#about"));
reveal($$(".rv:not(#list *)"));
survey(); addEventListener("load", () => { if (!openId) survey(); }); document.fonts?.ready.then(() => { if (!openId) survey(); });
if (land) { land.pace = 5; }
requestAnimationFrame(() => $("#home").classList.add("woke"));
land?.mount($("#hero-view"));
slideTo(START, false);
const asked = new URLSearchParams(location.search).get("trek");      // older shared links
if (byId[asked] && !location.hash) history.replaceState(null, "", `${location.pathname}#${asked}`);
route();
