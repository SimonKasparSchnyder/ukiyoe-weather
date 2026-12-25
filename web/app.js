import { loadConfig, rankPrints, pickPrint, timeVectorFromSun, croppedAspect, holidaysOn } from "./lib/scoring.js";
import { sunElevation, isMorning, moonInfo } from "./lib/sky.js";
import { fetchWeatherRace, mapWeather, describe, currentHourIndex } from "./lib/weather.js";
import { getEnvironment, cachedEnvironment, searchPlaces, warmPlaceSearch, placeName, coarse } from "./lib/environment.js";
import { storage } from "./lib/storage.js";
import { ICON, weatherIcon } from "./lib/icons.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const REFRESH_MS = 15 * 60 * 1000; // Open-Meteo updates its "current" values every 15 minutes

const CJK = /[々〆぀-ヿ㐀-鿿豈-﫿]+/g;
const MACRON = { a: "ā", e: "ē", i: "ī", o: "ō", u: "ū", A: "Ā", E: "Ē", I: "Ī", O: "Ō", U: "Ū" };

/**
 * Typography for titles and series: "o_" (an old way of writing ō) → ō, "Tsuchiyama--Spring Rain" →
 * "Tsuchiyama: Spring Rain", typographic apostrophes, single spaces, no closing full stop.
 */
function tidy(s) {
  return s.replace(/([aeiouAEIOU])_/g, (_, v) => MACRON[v])
    .replace(/\s*--\s*/g, ": ")
    .replace(/(\w)'/g, "$1’")
    .replace(/\s{2,}/g, " ")
    .replace(/([a-z]{3,})\.$/, "$1")
    .trim();
}

/** "English (romaji 漢字), also known as …" → "English 漢字"; "From the series …", "Untitled series known as …" and
 *  ", here called …" (the name printed on these sheets; its kanji stay if there are no others) are dropped. */
function cleanSeries(s) {
  if (!s) return "";
  s = tidy(s).replace(/^from the series\s+/i, "").replace(/^untitled series known as\s+/i, "");
  let kanji = "";
  const m = /^(.*?)\s*\(([^)]*)\)/.exec(s);
  if (m) { s = m[1]; kanji = (m[2].match(CJK) || []).join(""); } else s = s.split(", also known as")[0];
  const here = /,\s*here called (.*)$/i.exec(s);
  if (here) { s = s.slice(0, here.index); kanji ||= (here[1].match(CJK) || []).join(""); }
  return `${s.trim()}${kanji ? " " + kanji : ""}`;
}

/**
 * AIC-style titles: drop romaji in parentheses, move ', from the series "…"' into the series. Also handles a print
 * number before it ('—No. 5, from the series', ',no. 33 from the series') and a nickname after it
 * ('…," also known as the Reisho Tokaido', which cleanSeries drops). Print numbers ("No. 62, Samegai",
 * "39, Yahagi Bridge", "…, no. 73") and notes in brackets ("[first state]") go; a title that is all in
 * parentheses (a museum's description of an untitled print) keeps its words.
 */
function splitTitle(p) {
  let title = tidy(p.title || ""), series = p.series || "";
  const fs = /\s*[,—–]?\s*(?:no\.\s*\d+,?\s*)?from the (?:untitled )?series\s+(.+)$/i.exec(title);
  if (fs) { title = title.slice(0, fs.index); if (!series) series = fs[1].replace(/"/g, ""); }
  const whole = /^\(([^)]*)\)$/.exec(title);
  if (whole) title = whole[1];
  title = title.replace(/\s*\(([^)]*)\)/g, (all, inner) => ((inner.match(CJK) || []).length ? ` ${(inner.match(CJK) || []).join("")}` : ""))
    .replace(/\s*\[[^\]]*\]/g, "")
    .replace(/^(?:no\.\s*\d+,?|\d+,)\s+/i, "")
    .replace(/,\s*no\.\s*\d+$/i, "");
  return { title: title.trim(), series: cleanSeries(series) };
}

/** "Utagawa Hiroshige (II) (mentioned on object)" → "Utagawa Hiroshige II"; "Name 漢字\nJapanese, 1797–1858" → "Name";
 *  other notes in parentheses ("(self-published)") go. */
function cleanArtist(a) {
  return (a || "").split(";")[0].split("\n")[0]
    .replace(/\s*\(mentioned on object\)/gi, "").replace(/\s*\(I\)/g, "").replace(/\s*\((II|III)\)/g, " $1")
    .replace(/\s*\([^)]*\)/g, "").replace(CJK, "").replace(/\s{2,}/g, " ").trim();
}
const DEFAULT_PLACE = { name: "Nihonbashi, Tokyo", lat: 35.684, lon: 139.774 };
const K = { settings: "ukiyoe-settings-v1", recent: "ukiyoe-recent-designs-v1", current: "ukiyoe-current-print-v1", last: "ukiyoe-last-view-v1" };
const LAST_VIEW_MAX_AGE = 30 * 60 * 1000; // show the remembered view straight away if it is younger than this
const PARAMS = new URLSearchParams(location.search);
const DEBUG = PARAMS.has("debug");
// Developer mode: off by default everywhere, so the default view is what friends see.
// "?dev" switches it on and this browser remembers; "?dev=0" switches it off. "?debug" adds raw values for one visit.
if (PARAMS.has("dev")) storage.set("ukiyoe-dev", PARAMS.get("dev") === "0" ? "0" : "1");
const DEV = storage.get("ukiyoe-dev") === "1" || DEBUG;
document.body.classList.toggle("dev", DEV);

let cfg, index;
const DEFAULT_SETTINGS = { locmode: "device", place: null, surround: "washi", size: "framed", collapsed: true, labelCollapsed: true };
// saved settings on top of the defaults, so a value missing from an older save falls back to its default
let settings = { ...DEFAULT_SETTINGS, ...storage.getJSON(K.settings, {}) };
settings.surround = "washi"; // Japanese paper over the print colour is the only surround
settings.size = "framed"; // "Fit to window" is no longer offered (its layout code stays, for now)
let state = { place: null, weather: null, env: null, cur: null, ranked: [], chosen: null, lastRefresh: 0, shownAt: 0 };
if (DEBUG) window.__state = state;

// load timing (shown under "Why this print" with ?debug, and in the console in developer mode)
const T0 = performance.now();
state.timings = [];
function mark(label) {
  const ms = Math.round(performance.now() - T0);
  state.timings.push([label, ms]);
  if (DEV) console.info(`[timing] ${label}: ${ms} ms`);
}

// ---------------------------------------------------------------- location

// Privacy: the device position is rounded to 2 decimals (a ~1 km square) as soon as it arrives, so the precise
// point is never kept, stored or sent. Low accuracy is enough and spares the phone's GPS.
function deviceLocation() {
  // low accuracy (Wi-Fi and cell towers, no GPS); a fix up to 2 minutes old will do
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: coarse(p.coords.latitude), lon: coarse(p.coords.longitude) }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 2 * 60 * 1000 },
    );
  });
}

// Forget what older versions stored at a finer level: district-level names and the precise last position.
(function dropFineLocationData() {
  try {
    for (const k of Object.keys(window.localStorage)) {
      if (k.startsWith("ukiyoe-placename-") || k === "ukiyoe-env-cache-v2") storage.remove(k);
    }
  } catch { /* storage blocked: nothing stored */ }
  const last = storage.getJSON(K.last, null);
  if (last?.locmode === "device" && last.place && (last.place.lat !== coarse(last.place.lat) || last.place.lon !== coarse(last.place.lon))) {
    storage.remove(K.last);
  }
})();

const MOVE_KM = 1.5; // a move to a neighbouring ~1 km square (even diagonally) doesn't count: no flip-flopping at an edge

/**
 * While the page stays open: look again where the device is, and return the new place if it has moved more than
 * MOVE_KM (or if the location was unavailable before and is known now). Null if it hasn't moved or can't be told.
 */
async function movedPlace() {
  if (settings.locmode !== "device" || !state.place) return null;
  const loc = await deviceLocation();
  if (!loc) return null; // location off or no fix: keep the last place rather than falling back to Tokyo
  const p = state.place;
  const km = Math.hypot((loc.lat - p.lat) * 111.2, (loc.lon - p.lon) * 111.2 * Math.cos((p.lat * Math.PI) / 180));
  return p.fallback || km > MOVE_KM ? { ...loc, name: null } : null;
}

async function resolvePlace() {
  if (settings.locmode === "fixed" && settings.place) return { ...settings.place, fixed: true };
  const loc = await deviceLocation();
  if (loc) return { ...loc, name: null };
  return { ...DEFAULT_PLACE, fallback: true };
}

// ---------------------------------------------------------------- conditions

function buildConditions(place, weatherData, env) {
  const now = new Date();
  const w = mapWeather(weatherData, cfg.weather);
  const elev = sunElevation(now, place.lat, place.lon);
  const time = timeVectorFromSun(elev, isMorning(now, place.lat, place.lon), cfg.time);
  const moon = moonInfo(now, place.lat, place.lon);
  const darkShare = (time.night || 0) + (time.dusk || 0) + (time.dawn || 0) * 0.5;
  const moonVisible = moon.altitude > 0 && moon.fraction > 0.2 && w.cloud_cover <= cfg.time.moon_max_cloud_cover && darkShare >= 0.5;
  const localDate = weatherData.current.time.slice(0, 10);
  const d = new Date(localDate + "T12:00:00");
  const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000) - 1;
  return {
    weather: w.weather, wind: w.wind, snow_ground: w.snow_ground,
    time_of_day: time, moon: moonVisible, day_of_year: doy, holidays: holidaysOn(localDate, cfg), southern_hemisphere: place.lat < 0,
    environment: { settlement: env?.settlement ?? null, water: env?.water ?? null, terrain: env?.terrain ?? null, flags: env?.flags ?? [] },
    location: { lat: place.lat, lon: place.lon },
    window_aspect: room().vw / room().vh,
    _sun: elev, _moon: moon, _cloud: w.cloud_cover,
  };
}

// ---------------------------------------------------------------- choosing a print

function choosePrint(force = false) {
  const recent = storage.getJSON(K.recent, []);
  const currentId = storage.get(K.current);
  const best = state.ranked[0]?.total ?? 0;
  const topK = state.ranked.slice(0, cfg.selection.top_k).filter((r) => r.total >= best - (cfg.selection.max_gap ?? Infinity));
  if (!force && currentId) {
    const keep = [...topK, ...state.ranked.filter((r) => r.holiday)].find((r) => r.print.id === currentId);
    if (keep) return keep;
  }
  const avoid = force && state.chosen ? state.chosen.print.design_id : null;
  const pick = pickPrint(state.ranked, cfg, recent, Math.random, avoid);
  storage.setJSON(K.recent, [pick.print.design_id, ...recent.filter((d) => d !== pick.print.design_id)]
    .slice(0, cfg.selection.avoid_recent_designs));
  storage.set(K.current, pick.print.id);
  return pick;
}

/** Larger renditions where the museum server allows them (see PLAN.md §7). */
// Museums whose IIIF image servers give any width: the Rijksmuseum (up to the scan's own width) and Chicago (up to
// 1686 px, the largest size its server is known to give; first 843 px, the size it recommends and keeps cached).
// Minneapolis offers only 800 px or its full scan (often 7–15 MB), so its prints stay at 800 px.
// Wikimedia Commons serves thumbnails only in fixed widths, and only below the scan's own width. Cleveland
// offers one larger size: 3400 px on the long side (about 2 MB).
const IIIF = [
  { host: "iiif.micr.io", first: 800, max: Infinity }, { host: "artic.edu/iiif", first: 843, max: 1686 },
  { host: "wikimedia.org/wikipedia/commons/thumb/", steps: [960, 1280, 1920], max: 1920 },
  { host: "openaccess-cdn.clevelandart.org", print: true }];
const iiifOf = (print) => IIIF.find((x) => (print.image_url || "").includes(x.host));
/** Width of the first, small image. */
const firstWidth = (print) => iiifOf(print)?.first || (iiifOf(print)?.print && print.pixel_size?.[0]) || +(/\/(?:lossy-page1-)?(\d+)px-[^/]*$/.exec(print.image_url || "")?.[1] || 800);

/** The print's image at width `w`; without one, the small first image (about 800 px), so it shows quickly. */
function imageUrl(print, w) {
  const u = print.image_url || "", iiif = iiifOf(print);
  if (iiif?.print) return w ? u.replace(/_web\.jpg$/, "_print.jpg") : u;
  if (iiif?.steps) return w ? u.replace(/\/((?:lossy-page1-)?)\d+px-([^/]*)$/, `/$1${w}px-$2`) : u;
  return iiif ? u.replace(/\/full\/\d+,\//, `/full/${w || iiif.first},/`) : u;
}

/**
 * On a big or high-resolution screen, load a sharper copy of the print in the background (as wide as the print
 * shows, in device pixels) and swap it in once it is decoded. Not on data-saver or slow connections, nor when the
 * print fell back to its local copy.
 */
let sharpenTimer;
function sharpenPrint() {
  const img = $("printimg"), p = state.chosen?.print, iiif = p && iiifOf(p);
  if (!iiif || img.dataset.id !== p.id || !img.classList.contains("loaded") || !/\/full\/|\/thumb\/|_web\.jpg$/.test(img.currentSrc)) return;
  const c = navigator.connection;
  if (c && (c.saveData || /2g|3g/.test(c.effectiveType || ""))) return;
  const need = $("printbox").offsetWidth / (p.crop?.[2] || 1) * (window.devicePixelRatio || 1);
  const scan = p.pixel_size?.[0] || Infinity, steps = iiif.steps?.filter((x) => x < scan);
  const w = iiif.print ? (need > scan * 1.15 ? Math.round(3400 * Math.min(1, scan / p.pixel_size[1])) : 0) : steps ? steps.find((x) => x >= need) || steps.at(-1) || 0 : Math.min(Math.ceil(need / 200) * 200, iiif.max, scan);
  if (w <= (+img.dataset.w || 800) * 1.15) return; // sharp enough already
  const hi = new Image();
  hi.src = imageUrl(p, w);
  hi.decode().then(() => {
    if (img.dataset.id !== p.id) return; // another print meanwhile
    img.dataset.w = w;
    img.src = hi.src;
    mark(`sharper print image (${w} px)`);
  }).catch(() => {});
}

// ---------------------------------------------------------------- palette and theme

function hexToRgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const mix = (a, b, t) => a.map((x, i) => Math.round(x * (1 - t) + b[i] * t));
const css = ([r, g, b]) => `rgb(${r} ${g} ${b})`;

/** Hue (0–360) and saturation (0–1) of an RGB colour, as in HSL. */
function hueSat([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s];
}

/** Warm and clearly coloured (red, orange, ochre): a colour that reads as a sun. */
function isWarm([r, g, b]) {
  const [h] = hueSat([r, g, b]);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255 >= 0.15 && (h < 60 || h >= 335);
}
const SUN_FALLBACK = [200, 146, 58]; // soft ochre, for prints without any warm ink

/** The sun's colour: the print's lighter ink if it is warm, else its most colourful warm ink, else soft ochre. */
function sunInk(print) {
  const c = print.colors || {};
  const lighter = hexToRgb(c.accent_dark);
  if (lighter && isWarm(lighter)) return lighter;
  const chroma = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
  const warm = [...(c.palette || []), c.accent_light, ...(print.palette || [])].map(hexToRgb).filter((x) => x && isWarm(x));
  return warm.sort((a, b) => chroma(b) - chroma(a))[0] || SUN_FALLBACK;
}

/** Dark-mode paper: near black, carrying the hue of one of the print's dark inks, with only a little colour. */
function darkPaper(ink) {
  const [h, s] = ink ? hueSat(ink) : [40, 0.1];
  const sat = Math.min(0.32, Math.max(0.06, s * 0.45));
  return `hsl(${Math.round(h)} ${Math.round(sat * 100)}% 11%)`;
}
const PANEL_LIGHT = [248, 244, 234], PANEL_DARK = [35, 32, 27]; // --panel in light and dark mode

/** WCAG contrast ratio between two colours. */
function contrast(a, b) {
  const L = (c) => {
    const [r, g, bl] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [L(a), L(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Move `col` towards `target` (black or white) until it reads well on `bg`. */
function withContrast(col, bg, target, min = 4.5) {
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(col, target, t);
    if (contrast(c, bg) >= min) return c;
  }
  return target;
}

function applyPalette(print) {
  const root = document.documentElement.style;
  const measured = print.colors || {};
  const cols = (print.palette || []).map(hexToRgb).filter(Boolean).sort((a, b) => lum(a) - lum(b));
  const dark = cols[0], light = cols[cols.length - 1];

  // surround, light mode: the print's paper colour as measured from the scan, else the tagger's lightest colour toned down
  const paper = hexToRgb(measured.paper) || (light && mix(light, [233, 226, 211], 0.35));
  if (paper) root.setProperty("--paper-l", css(paper));

  // Two accents: a dark ink of the print for the light panel, a lighter ink for the dark panel (both measured
  // from the scan), each adjusted until it reaches readable contrast (WCAG 4.5 : 1) against its panel colour.
  const inkL = hexToRgb(measured.accent_light) || dark;
  const inkD = hexToRgb(measured.accent_dark) || inkL;
  if (inkL) root.setProperty("--accent-l", css(withContrast(inkL, PANEL_LIGHT, [0, 0, 0])));
  if (inkD) root.setProperty("--accent-d", css(withContrast(inkD, PANEL_DARK, [255, 255, 255])));
  // the sun in the weather icons: a warm ink of the print (see sunInk), darkened or lightened only as far as needed to
  // stand out against the light or dark panel (3 : 1, the contrast guideline for graphics)
  const sunCol = sunInk(print);
  root.setProperty("--sun-l", css(withContrast(sunCol, PANEL_LIGHT, [0, 0, 0], 3)));
  root.setProperty("--sun-d", css(withContrast(sunCol, PANEL_DARK, [255, 255, 255], 3)));

  // surround, dark mode: near-black paper tinted with the print's dark ink (the same one the light panel's accent uses)
  root.setProperty("--paper-d", darkPaper(inkL));
}

// ---------------------------------------------------------------- layout

/** The room there is to lay things out: the window without a phone's notch and rounded corners (#safe). */
function room() {
  const s = $("safe");
  return { vw: s.clientWidth || window.innerWidth, vh: s.clientHeight || window.innerHeight };
}

/** Current interface scale: the size of one --u in pixels (1 on desktops, larger on touch screens / Dynamic Type). */
function uiScale() {
  let probe = document.getElementById("u-probe");
  if (!probe) {
    probe = document.createElement("div");
    probe.id = "u-probe";
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;width:calc(100 * var(--u));height:0";
    document.body.appendChild(probe);
  }
  return probe.offsetWidth / 100 || 1;
}

/**
 * Place the print, the weather box (#panel) and the print's label (#label). All numbers come from config/layout.json.
 * Each box can be open or minimised on its own. Modes, decided from the print's and the window's shapes:
 *   "overlay"  the print fills the window; the weather box floats bottom left, the label bottom right above the
 *              buttons (stacked above the weather box when the two would overlap)
 *   "side"     a column on the right: weather box at the top, label at the bottom
 *   "below"    under the print: weather box and label side by side, or one above the other when narrow
 */
function layout(settled = false) {
  const L = cfg?.layout;
  if (!L) return;
  const print = state.chosen?.print;
  const panel = $("panel"), label = $("label");
  const wPill = $("expand-btn"), tPill = $("label-btn"), controls = $("controls");
  const { vw, vh } = room();
  // "Fit to window": no margins, the print touches the window edges in one direction, the boxes float over it
  const fitMode = settings.size === "fit";
  const pad = fitMode ? 0 : Math.max(L.pad_min_px, Math.round(Math.min(vw, vh) * L.pad_fraction));
  const inset = fitMode ? L.fit_panel_inset_px : pad; // the boxes' distance from the window edge
  const mat = 0; // extra room around the print for a drawn frame (none at the moment)
  const a = print ? croppedAspect(print) : 1.5;
  const weatherOpen = !settings.collapsed, labelOpen = !settings.labelCollapsed;

  const fit = (w, h) => (w / h > a ? { w: h * a, h } : { w, h: w / a });
  const box = { w: vw - 2 * pad - 2 * mat, h: vh - 2 * pad - 2 * mat };
  const shapeMatch = Math.abs(Math.log(a / (box.w / box.h))) < L.shape_tolerance;

  // box sizes for each mode, scaled with the interface (larger on touch screens, see --ui-scale)
  const scale = uiScale();
  const S = L.side_panel, B = L.below_panel, O = L.overlay_panel, LB = L.label_panel;
  const sideW = Math.min(S.max_px * scale, Math.max(S.min_px * scale, vw * S.width_fraction), vw - 2 * pad);
  const belowW = Math.min(B.max_width_px * scale, vw - 2 * pad);
  const overlayW = Math.min(O.max_width_px * scale, vw - 2 * inset);
  const labelW = Math.min(LB.max_width_px * scale, vw - 2 * inset);
  const gapBox = LB.gap_px * scale, gap = 8 * scale;

  // The pills stand in for minimised boxes. The weather pill rests in the bottom left corner (its box opens from
  // there), or above About when the print's pill sits top right; the print's pill goes near the top.
  // Both are placed for good once the print is.
  wPill.hidden = weatherOpen;
  tPill.hidden = labelOpen;
  Object.assign(controls.style, { right: `${inset}px`, bottom: `${inset}px` });
  const ctrlW = controls.offsetWidth, ctrlH = controls.offsetHeight;
  const ctrlReserve = ctrlH + gap;           // height to keep free above the buttons
  const hitsControls = (left, width) => left + width > vw - inset - ctrlW - gap;
  const wPillBottom = !weatherOpen && hitsControls(inset, wPill.offsetWidth) ? inset + ctrlReserve : inset; // long place name, narrow screen
  Object.assign(wPill.style, { left: `${inset}px`, bottom: `${wPillBottom}px`, right: "auto", top: "auto" });
  const pillH = tPill.offsetHeight || ctrlH;
  const bottomRow = wPillBottom - inset + ctrlReserve; // the pills' row along the bottom

  // "below" (a tall window): the print's label centred above the print, the weather box below it in the bottom left
  // corner, the print between them. Minimised, their pills take that room instead. The label hangs just above the
  // print, where its pill sits, so it grows upwards out of the pill into the free paper.
  const measure = (el, w) => {
    Object.assign(el.style, { width: `${w}px`, height: "auto", maxHeight: "none" });
    return el.scrollHeight || 300;
  };
  const cap = vh * (weatherOpen && labelOpen ? B.max_height_fraction_both : B.max_height_fraction);
  let wH = weatherOpen ? measure(panel, belowW) : 0;
  let lH = labelOpen ? measure(label, labelW) : 0;
  if (wH + lH > cap) { lH = Math.min(lH, Math.max(cap * 0.4, cap - wH)); wH = Math.min(wH, cap - lH); }
  const wLift = weatherOpen && hitsControls(pad, belowW) ? ctrlReserve : 0;
  const topH = (labelOpen ? lH : pillH) + gap;
  const botH = weatherOpen ? wH + wLift + pad : bottomRow;
  const slotH = Math.max(0, vh - 2 * pad - topH - botH);

  const side = fit(vw - 3 * pad - sideW - 2 * mat, box.h);
  const below = fit(box.w, slotH);
  let mode = shapeMatch || !(weatherOpen || labelOpen) || fitMode ? "overlay"
    : side.w * side.h >= below.w * below.h ? "side" : "below";
  if (mode === "side" && side.w < vw * L.min_print_width_side) mode = "below";
  // too little height left for the print, unless it keeps the size it has at rest (a wide print on a phone is short anyway)
  if (mode === "below" && below.h < Math.min(vh * L.min_print_height_below, fit(box.w, box.h).h - 1)) mode = "overlay";

  // where the print's pill goes: centred in the room above the print if there is some, else top right if there is
  // room beside the print, else (the print fills the window) top centre. Its box opens at the same place.
  const titleSpot = (pr) => pr.y >= pillH + 2 * gap ? "above"
    : vw - pr.x - pr.w - inset - gap >= LB.pill_min_px * scale ? "right" : "centre";

  const place = (el, st) => Object.assign(el.style, { left: "auto", right: "auto", top: "auto", bottom: "auto", height: "auto", ...st });
  let pr;
  if (mode === "overlay") {
    const f = fit(box.w, box.h);
    pr = { x: (vw - f.w) / 2, y: (vh - f.h) / 2, w: f.w, h: f.h };
    const right = titleSpot(pr) === "right"; // both pills on the right: both boxes open there, the weather box above the buttons
    const lift = right || hitsControls(inset, overlayW) ? ctrlReserve : 0;
    const labelLeft = right ? vw - inset - labelW : (vw - labelW) / 2;
    // one column, or a narrow screen where the boxes would overlap: they share the height, the label above
    const clash = weatherOpen && labelOpen && (right || labelLeft < inset + overlayW + gapBox);
    if (weatherOpen) {
      const avail = vh - 2 * inset - lift;
      place(panel, { [right ? "right" : "left"]: `${inset}px`, bottom: `${inset + lift}px`, width: `${overlayW}px`,
        maxHeight: `${Math.min(vh * O.max_height_fraction, clash ? avail * 0.6 : avail)}px` });
    }
    if (labelOpen) {
      const below = clash ? inset + lift + panel.offsetHeight + gapBox : inset + (hitsControls(labelLeft, labelW) ? ctrlReserve : 0);
      place(label, { left: `${labelLeft}px`, top: `${inset}px`, width: `${labelW}px`, maxHeight: `${Math.max(0, vh - inset - below)}px` });
    }
  } else if (mode === "side") {
    const left = pad + mat + (vw - 3 * pad - sideW - 2 * mat - side.w) / 2;
    pr = { x: left, y: (vh - side.h) / 2, w: side.w, h: side.h };
    // a column on the right: the print's label at the top, the weather box at the bottom, above the buttons
    const colX = vw - pad - sideW, colH = vh - 2 * pad - ctrlReserve;
    if (labelOpen) {
      place(label, { left: `${colX}px`, top: `${pad}px`, width: `${sideW}px`, maxHeight: `${weatherOpen ? colH * 0.45 : colH}px` });
    }
    if (weatherOpen) {
      const used = labelOpen ? label.offsetHeight + gapBox : 0;
      place(panel, { left: `${colX}px`, bottom: `${pad + ctrlReserve}px`, width: `${sideW}px`, maxHeight: `${colH - used}px` });
    }
  } else {
    // the print stays where it rests (centred in the window) while the boxes fit around it, and moves only as far
    // as it must to make room
    const y = Math.min(Math.max((vh - below.h) / 2, pad + topH), vh - pad - botH - below.h);
    pr = { x: (vw - below.w) / 2, y, w: below.w, h: below.h };
    if (labelOpen) {
      place(label, { left: `${pr.x + (pr.w - labelW) / 2}px`, bottom: `${vh - pr.y + gap}px`, width: `${labelW}px`, maxHeight: `${lH}px` });
    }
    if (weatherOpen) {
      place(panel, { left: `${pad}px`, bottom: `${pad + wLift}px`, width: `${belowW}px`, maxHeight: `${wH}px` });
    }
  }

  // with the print's pill top right, the weather pill joins the right edge too, just above About
  // (where the weather box opens in the side column)
  if (!weatherOpen && titleSpot(pr) === "right") {
    Object.assign(wPill.style, { left: "auto", right: `${inset}px`, bottom: `${inset + ctrlReserve}px` });
  }
  if (!labelOpen) {
    const spot = titleSpot(pr), maxW = LB.pill_max_px * scale;
    const room = spot === "above" ? pr.w
      // top right: reaching over the print's corner if the room beside it is narrow (up to 40 % of the window)
      : spot === "right" ? Math.max(vw - pr.x - pr.w - inset - gap, vw * 0.4)
      : vw - 2 * inset;
    Object.assign(tPill.style, { left: "auto", right: "auto", top: `${inset}px`, bottom: "auto", maxWidth: `${Math.min(maxW, room)}px` });
    hugText(tPill);
    if (spot === "above") {
      // the title now wraps to more lines than the room kept for it: once more, with its real height
      if (tPill.offsetHeight > pillH && settled !== true) return layout(true);
      // a caption over the print, centred on it; a two-line title grows upwards from the print
      Object.assign(tPill.style, { top: `${pr.y - gap - tPill.offsetHeight}px`, left: `${pr.x + (pr.w - tPill.offsetWidth) / 2}px` });
    } else if (spot === "right") {
      tPill.style.right = `${inset}px`;
    } else {
      tPill.style.left = `${(vw - tPill.offsetWidth) / 2}px`;
    }
  }
  Object.assign($("printbox").style, { left: `${pr.x}px`, top: `${pr.y}px`, width: `${pr.w}px`, height: `${pr.h}px` });
  clearTimeout(sharpenTimer); // the print may have grown: a sharper copy once it has settled
  sharpenTimer = setTimeout(sharpenPrint, L.layout_transition_ms + 50);
  panel.classList.toggle("hidden", !weatherOpen);
  label.classList.toggle("hidden", !labelOpen);
  document.body.dataset.mode = mode;
}

// ---------------------------------------------------------------- minimise / restore

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Transform that maps rectangle `a` onto rectangle `b` (transform-origin top left). */
/**
 * Keyframes that move and scale an element drawn at rect `el` so it appears at the rect between `el` (t = 0)
 * and `target` (t = 1), for each t in `ts`. Scaling would squash the corners too, so each step sets the corner
 * radius divided by that step's scale: the corners stay `radius` px on screen all the way (the pill and the
 * open box share one radius). The element's transform-origin must be its top left corner.
 */
function morphKeyframes(el, target, radius, ts, opacityAt) {
  return ts.map((t) => {
    const sx = 1 + (target.width / el.width - 1) * t, sy = 1 + (target.height / el.height - 1) * t;
    const r = Math.min(radius, (el.height * sy) / 2);
    return {
      transform: `translate(${(target.left - el.left) * t}px, ${(target.top - el.top) * t}px) scale(${sx}, ${sy})`,
      borderRadius: `${r / sx}px / ${r / sy}px`,
      opacity: opacityAt(t),
    };
  });
}
const MORPH_STEPS = Array.from({ length: 25 }, (_, i) => i / 24);

/**
 * Fade an element's contents (not its background or border) with keyframes spread over `duration`, so the
 * box morphs as a clean, empty shape while the scaling would squash its text.
 */
function fadeContents(el, keyframes, duration) {
  return [...el.children].map((c) => c.animate(keyframes, { duration, easing: "linear", fill: "both" }));
}

/** The place label, in the open panel and first in the minimised pill. */
function showPlaceName(name) {
  $("place-name").textContent = name;
  $("mini-place").textContent = name;
}

/**
 * A box shrinks into its pill. The layout moves on at once (the pill gets its place, the print can grow back),
 * while the box stays on screen for the moment and morphs into the pill.
 */
async function shrinkInto(box, pill, markCollapsed) {
  const from = box.getBoundingClientRect();
  markCollapsed(); saveSettings();
  layout();
  if (reduceMotion()) return;
  const to = pill.getBoundingClientRect();
  box.classList.remove("hidden");
  pill.style.visibility = "hidden";
  const radius = parseFloat(getComputedStyle(box).borderTopLeftRadius); // --radius, the same as the pill's
  const ms = cfg.layout.minimise_ms;
  // contents gone in the first 30 %, then the empty box shrinks into the pill
  const fades = fadeContents(box, [{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }], ms);
  const anim = box.animate(morphKeyframes(from, to, radius, MORPH_STEPS, () => 1),
    { duration: ms, easing: "cubic-bezier(.5, 0, .2, 1)", fill: "forwards" });
  await anim.finished;
  box.classList.toggle("hidden", box.id === "panel" ? settings.collapsed : settings.labelCollapsed);
  anim.cancel();
  fades.forEach((f) => f.cancel());
  pill.style.visibility = "";
  fadeContents(pill, [{ opacity: 0 }, { opacity: 1 }], 180)   // the pill's text appears
    .forEach((f) => f.finished.then(() => f.cancel(), () => {}));
}

/** The weather box shrinks into its pill in the bottom left corner. */
function collapsePanel() { return shrinkInto($("panel"), $("expand-btn"), () => { settings.collapsed = true; }); }

/** The print's label shrinks into its pill near the top. */
function collapseLabel() { return shrinkInto($("label"), $("label-btn"), () => { settings.labelCollapsed = true; }); }

/**
 * A title that wraps leaves its pill as wide as allowed: the browser sizes the box before it balances the lines and
 * doesn't shrink it afterwards. Measure the lines and fit the pill to the longest one.
 */
function hugText(el) {
  el.style.width = "";
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0);
  if (new Set(rects.map((r) => Math.round(r.top))).size < 2) return; // one line: the pill already fits it
  const textW = Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
  const cs = getComputedStyle(el);
  const frame = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((a, k) => a + parseFloat(cs[k]), 0);
  el.style.width = `${Math.ceil(textW + frame) + 1}px`;
}

/**
 * Too narrow for the weather box and the print's label to sit side by side (phones): there, opening one box first
 * minimises the other, so the print stays large and each box shows in full.
 */
function oneBoxAtATime() {
  const L = cfg.layout, scale = uiScale(), { vw, vh } = room();
  const inset = settings.size === "fit" ? L.fit_panel_inset_px : Math.max(L.pad_min_px, Math.round(Math.min(vw, vh) * L.pad_fraction));
  const overlayW = Math.min(L.overlay_panel.max_width_px * scale, vw - 2 * inset);
  const labelW = Math.min(L.label_panel.max_width_px * scale, vw - 2 * inset);
  return inset + overlayW + L.label_panel.gap_px * scale > vw - inset - labelW;
}

/** A pill grows back into its box at the box's place in the layout. */
async function growFrom(box, pill, markOpen) {
  const from = pill.getBoundingClientRect();
  markOpen(); saveSettings();
  box.style.transition = "none";  // jump straight to the final place, then animate from the pill
  layout();                       // (the print makes room with its own transition)
  const to = box.getBoundingClientRect();
  requestAnimationFrame(() => { box.style.transition = ""; });
  if (reduceMotion()) return;
  const radius = parseFloat(getComputedStyle(box).borderTopLeftRadius);
  const ms = cfg.layout.restore_ms;
  // the empty box grows out of the pill; its contents fade in over the last 45 %
  const fades = fadeContents(box, [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], ms);
  fades.forEach((f) => f.finished.then(() => f.cancel(), () => {}));
  box.animate(morphKeyframes(to, from, radius, [...MORPH_STEPS].reverse(), () => 1),
    { duration: ms, easing: "cubic-bezier(.3, 0, .2, 1)" });
}

async function expandPanel() {
  if (!settings.labelCollapsed && oneBoxAtATime()) await collapseLabel();
  await growFrom($("panel"), $("expand-btn"), () => { settings.collapsed = false; });
}

async function expandLabel() {
  if (!settings.collapsed && oneBoxAtATime()) await collapsePanel();
  await growFrom($("label"), $("label-btn"), () => { settings.labelCollapsed = false; });
}

// ---------------------------------------------------------------- rendering

function showPrint(r) {
  document.documentElement.classList.remove("booting", "boot-failed", "boot-controls"); // the first print: boxes and buttons appear
  const p = r.print;
  const img = $("printimg");
  const [cx, cy, cw, ch] = p.crop || [0, 0, 1, 1];
  Object.assign(img.style, { left: `${(-cx / cw) * 100}%`, top: `${(-cy / ch) * 100}%`, width: `${100 / cw}%`, height: `${100 / ch}%` });
  // scans that were digitised turned: rotate about the centre of the cropped area (index field "rotation")
  img.style.transformOrigin = `${(cx + cw / 2) * 100}% ${(cy + ch / 2) * 100}%`;
  img.style.transform = p.rotation ? `rotate(${p.rotation}deg)` : "";
  if (img.dataset.id !== p.id) {
    state.shownAt = Date.now();
    img.classList.remove("loaded");
    img.dataset.id = p.id;
    img.dataset.fallback = p.local_image || "";
    img.dataset.w = firstWidth(p);
    const a = cleanArtist(p.artist);
    img.alt = `${splitTitle(p).title}${a ? ", " + a : ""}`;
    img.onload = () => {
      if (img.classList.contains("loaded")) return; // the sharper copy swapped in
      img.classList.add("loaded"); mark("print image loaded");
      sharpenPrint();
    };
    img.onerror = () => {
      if (img.dataset.fallback) { img.src = img.dataset.fallback; img.dataset.fallback = ""; return; }
      // museum server unreachable and no local copy: show the best match among the prints we host
      const alt = state.ranked.find((x) => x.print.local_image && x.print.id !== p.id);
      if (alt && state.chosen?.print.id === p.id) { state.chosen = alt; showPrint(alt); }
    };
    img.src = imageUrl(p);
  }
  applyPalette(p);
  const artist = cleanArtist(p.artist);
  const { title, series } = splitTitle(p);
  $("print-title").textContent = title;
  $("label-btn-text").textContent = title;
  $("print-info").innerHTML = `
    <div class="meta">${esc(artist)}${p.date ? " · " + esc(p.date) : ""}${series ? "<br>" + esc(series) : ""}</div>
    <div class="credit">From <a href="${esc(p.object_url)}" target="_blank" rel="noopener">${esc(p.source)}</a> · ${esc(p.rights || "Public domain")}</div>`;
  renderWhy(r);
  layout();
}

/** Wind in the words of the Beaufort scale: [lowest km/h of the force, its description]. */
const BEAUFORT = [[118, "Hurricane force"], [103, "Violent storm"], [89, "Storm"], [75, "Strong gale"], [62, "Gale"], [50, "Near gale"],
  [39, "Strong breeze"], [29, "Fresh breeze"], [20, "Moderate breeze"], [12, "Gentle breeze"], [6, "Light breeze"], [2, "Light air"], [0, "Calm"]];
const windText = (kmh) => BEAUFORT.find(([min]) => Math.round(kmh) >= min)?.[1] ?? "–";

const LABELS = { weather: "weather", wind: "wind", snow_ground: "snow on the ground", time_of_day: "time of day", moon: "moon",
  season: "season", off_season: "out of season", environment: "geographic features", environment_flags: "local features", proximity: "nearby place", region: "same region", orientation: "fits the screen" };

function vecText(v) {
  return v ? Object.entries(v).sort((a, b) => b[1] - a[1]).map(([k, x]) => (x >= 0.99 ? k : `${k} ${x.toFixed(1)}`)).join(", ") : "—";
}

function renderWhy(r) {
  const t = r.print.tags, c = state.cur;
  const parts = Object.entries(r.parts).filter(([, p]) => !p.neutral && p.w > 0 && p.s >= 0)
    .sort((a, b) => b[1].contribution - a[1].contribution).slice(0, 4);
  const rank = state.ranked.indexOf(r) + 1;
  $("why-body").innerHTML = `
    <ul>${r.holiday ? `<li>for ${esc(cfg.holidays.list.find((h) => h.id === r.holiday).name)}</li>` : ""}${parts.map(([k, p]) => `<li>${LABELS[k] || k}: ${Math.round(p.s * 100)}% match</li>`).join("")}</ul>
    <p class="evidence">${esc(t.evidence || "")}</p>
    <div class="conds">Now: ${esc(vecText(c.weather))} · ${esc(vecText(c.time_of_day))}${c.moon ? " · moon up" : ""}
      ${["settlement", "water", "terrain"].filter((g) => c.environment[g]).map((g) => " · " + esc(vecText(c.environment[g]))).join("")}
      <br>Print: ${esc(vecText(t.weather))} · ${esc(vecText(t.time_of_day))} · ${esc(vecText(t.season))}
      <br>Rank ${rank} of ${state.ranked.length}, score ${r.total.toFixed(2)}${DEBUG ? `<br>timing: ${state.timings.map(([l, ms]) => `${l} ${ms} ms`).join(" · ")}` : ""}${DEBUG ? `<br>sun ${c._sun.toFixed(1)}°, moon ${c._moon.altitude.toFixed(0)}° (${Math.round(c._moon.fraction * 100)}%), clouds ${c._cloud}%` : ""}</div>`;
}

function renderWeather() {
  const data = state.weather;
  const c = data.current;
  const [text] = describe(c.weather_code);
  const nowIcon = weatherIcon(c.weather_code, c.is_day === 0);
  $("temp").textContent = `${Math.round(c.temperature_2m)}°`;
  $("sym").innerHTML = nowIcon;
  $("cond-text").textContent = text;
  $("mini-temp").textContent = `${Math.round(c.temperature_2m)}°`;
  $("mini-sym").innerHTML = nowIcon;
  const today = data.daily;
  $("now-sub").innerHTML = [
    `<span title="Wind">${ICON.wind} ${windText(c.wind_speed_10m)}</span>`,
    today.sunrise[0] ? `<span title="Sunrise">${ICON.sunrise} ${today.sunrise[0].slice(11, 16)}</span>` : "",
    today.sunset[0] ? `<span title="Sunset">${ICON.sunset} ${today.sunset[0].slice(11, 16)}</span>` : "",
  ].join("");

  const h0 = currentHourIndex(data);
  const riseH = today.sunrise[0] ? +today.sunrise[0].slice(11, 13) : 6;
  const setH = today.sunset[0] ? +today.sunset[0].slice(11, 13) + 1 : 18;
  const hours = [];
  for (let i = 0; i < 8; i++) { // the current hour and the next seven
    const k = h0 + i;
    if (k >= data.hourly.time.length) break;
    const hh = +data.hourly.time[k].slice(11, 13);
    const code = data.hourly.weather_code[k];
    const night = hh < riseH || hh >= setH;
    const symbol = weatherIcon(code, night);
    hours.push(`<div><span class="h">${i === 0 ? "Now" : String(hh).padStart(2, "0")}</span><span class="s">${symbol}</span><span class="t">${Math.round(data.hourly.temperature_2m[k])}°</span></div>`);
  }
  $("hours").innerHTML = hours.join("");

  const DAYS_SHOWN = 3; // today and the next two days
  const lo = Math.min(...today.temperature_2m_min.slice(0, DAYS_SHOWN)), hi = Math.max(...today.temperature_2m_max.slice(0, DAYS_SHOWN));
  const span = Math.max(1, hi - lo);
  $("days").innerHTML = today.time.slice(0, DAYS_SHOWN).map((d, i) => {
    const name = i === 0 ? "Today" : new Date(d + "T12:00:00").toLocaleDateString("en", { weekday: "short" });
    const a = ((today.temperature_2m_min[i] - lo) / span) * 100, b = ((today.temperature_2m_max[i] - lo) / span) * 100;
    const pp = today.precipitation_probability_max?.[i];
    const pp10 = pp == null ? null : Math.round(pp / 10) * 10; // to the nearest 10 %
    // shown from 20 % up, and 10 % too when the icon itself shows rain or snow (WMO codes from 51); never 0 %
    const chance = pp10 >= 20 || (pp10 >= 10 && today.weather_code[i] >= 51) ? `${pp10}%` : "";
    return `<div class="day"><span class="d">${name}</span>
      <span class="s" title="${esc(describe(today.weather_code[i])[0])}">${weatherIcon(today.weather_code[i])}</span>
      <span class="p" title="Chance of rain or snow">${chance && ICON.drop + chance}</span>
      <span class="lo" title="Low">${Math.round(today.temperature_2m_min[i])}°</span>
      <span class="range"><b style="left:${a}%;width:${Math.max(4, b - a)}%"></b></span>
      <span class="hi" title="High">${Math.round(today.temperature_2m_max[i])}°</span></div>`;
  }).join("");
}

function setStatus(msg) {
  $("status").textContent = msg;
  $("status").hidden = !msg; // nothing to say → no status line at all
}

// ---------------------------------------------------------------- refresh cycle

/** Recompute conditions and ranking; keep the current print if it is still a good match. */
/**
 * Every few minutes (selection.rotate_minutes) show another good match: a print within max_gap of the best
 * score, preferring designs not shown recently. If no other print scores well enough, the current one stays.
 */
function rotateIfDue() {
  const minutes = cfg.selection.rotate_minutes;
  if (!minutes || document.hidden || !state.weather || !state.chosen) return;
  if (Date.now() - state.shownAt < minutes * 60 * 1000) return;
  state.cur = buildConditions(state.place, state.weather, state.env); // time of day moves on between weather updates
  state.ranked = rankPrints(index, state.cur, cfg);
  const best = state.ranked[0]?.total ?? 0;
  const current = state.chosen.print.design_id;
  const recent = storage.getJSON(K.recent, []);
  const others = state.ranked.filter((r, i) => r.print.design_id !== current
    && ((r.holiday && !recent.includes(r.print.design_id)) || (i < cfg.selection.top_k && r.total >= best - cfg.selection.max_gap)));
  if (others.length) rescore(true);
  else state.shownAt = Date.now(); // nothing else fits well enough: keep this one, look again next round
}

function rescore(forcePick) {
  state.cur = buildConditions(state.place, state.weather, state.env);
  state.ranked = rankPrints(index, state.cur, cfg);
  state.chosen = choosePrint(forcePick);
  renderWeather();
  showPrint(state.chosen);
  layout();
}

/**
 * Fetch the weather and choose the print. `ifMoved`: only if the device has moved (or the last refresh is due again);
 * every other refresh also looks again where the device is.
 */
async function refresh({ forcePick = false, newPlace = false, ifMoved = false } = {}) {
  try {
    if (newPlace || !state.place) {
      mark("locating");
      state.place = await resolvePlace();
      mark(state.place.fallback ? "location unavailable" : "location known");
      showPlaceName(state.place.name || "Here");
    } else {
      const moved = await movedPlace();
      if (moved) { state.place = moved; mark("moved"); }  // its name follows below; the old one shows meanwhile
      else if (ifMoved && Date.now() - state.lastRefresh <= REFRESH_MS) return;
    }
    const p = state.place;
    if (DEV) setStatus("Updating…");
    if (!p.name) placeName(p.lat, p.lon).then((n) => { p.name = n; showPlaceName(n); });
    const osm = { osm: Boolean(cfg.environment.osm_features) };
    const cachedEnv = cachedEnvironment(p.lat, p.lon, osm);
    const envPromise = cachedEnv?.terrain ? Promise.resolve(cachedEnv) : getEnvironment(p.lat, p.lon, osm);
    mark("weather requested");
    state.weather = await fetchWeatherRace(p.lat, p.lon, p.timezone, (better) => {
      if (state.place !== p) return;          // the place changed meanwhile
      state.weather = better;
      mark("weather upgraded (Open-Meteo)");
      rescore(false);
      rememberView();
      report();
    });
    mark(`weather received (${state.weather.provider})`);
    state.env = cachedEnv;
    rescore(forcePick);
    mark("print and forecast shown");
    rememberView();
    state.lastRefresh = Date.now();
    function report() {
      const notes = [];
      if (p.fallback) notes.push("Location unavailable — showing Tokyo. Tap the place name to choose another.");
      if (DEV) {
        if (state.weather.providerNote) notes.push(`Weather from ${state.weather.provider} (${state.weather.providerNote}).`);
        if (!state.env) notes.push("Looking up geographic features…");
        else if (state.env.error) notes.push("Can't look up geographic features right now; matching without them.");
      }
      const time = new Date().toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" });
      // friends only see notes that need their attention; developer mode also shows the last update
      setStatus(notes.join(" ") || (DEV ? `Updated ${time} · ${state.weather.provider}` : ""));
    }
    report();
    if (!cachedEnv?.terrain) {
      envPromise.then((env) => { state.env = env; mark("geographic features received"); rescore(false); report(); });
    }
  } catch (e) {
    if (!state.chosen) bootFailed("Couldn't load the weather. Trying again in a few minutes.", { controls: true });
    setStatus(DEV ? `Could not update: ${e.message}. Retrying in a few minutes.` : "Couldn't load the weather. Trying again in a few minutes.");
    setTimeout(() => refresh(), 3 * 60 * 1000);
  }
}

/** Remember place and weather, so the next visit can show them at once (see showRememberedView). */
function rememberView() {
  storage.setJSON(K.last, { time: Date.now(), locmode: settings.locmode, place: state.place, weather: state.weather });
}

/** On start: if the last view is recent and for the same location setting, show it immediately. */
function showRememberedView() {
  const last = storage.getJSON(K.last, null);
  if (!last || Date.now() - last.time > LAST_VIEW_MAX_AGE || last.locmode !== settings.locmode) return false;
  if (settings.locmode === "fixed" && (last.place?.lat !== settings.place?.lat || last.place?.lon !== settings.place?.lon)) return false;
  state.place = last.place;
  state.weather = last.weather;
  state.env = cachedEnvironment(last.place.lat, last.place.lon, { osm: Boolean(cfg.environment.osm_features) });
  showPlaceName(last.place.name || "Here");
  rescore(false);
  mark("shown from last visit");
  return true;
}

// ---------------------------------------------------------------- settings

function saveSettings() { storage.setJSON(K.settings, settings); }

function applySurround() {
  $("stage").className = `surround-${settings.surround} size-${settings.size}`;
  layout();
}

/** Open a dialog with focus on the dialog itself, so no button starts out highlighted
    (the browser would otherwise focus the first button, the close x). Tab still reaches every control. */
function openDialog(d) {
  d.showModal();
  d.focus();
}

/** The location picker, opened from the place name at the top of the open weather box. */
function openPlacePicker() {
  const d = $("place-dlg");
  d.querySelectorAll('input[name="locmode"]').forEach((r) => { r.checked = r.value === settings.locmode; });
  $("fixed-name").textContent = settings.place?.name || "none yet — search below";
  $("place-results").innerHTML = "";
  warmPlaceSearch();
  openDialog(d);
}

function wirePlacePicker() {
  const d = $("place-dlg");
  d.addEventListener("change", (e) => {
    if (e.target.name === "locmode") {
      if (e.target.value === "fixed" && !settings.place) { $("place-search").focus(); return; }
      settings.locmode = e.target.value; saveSettings(); refresh({ newPlace: true });
    }
  });
  let timer, pending;
  $("place-search").addEventListener("focus", warmPlaceSearch);
  $("place-search").addEventListener("input", (e) => {
    clearTimeout(timer);
    pending?.abort();                         // a newer query replaces the one still on its way
    const q = e.target.value.trim();
    if (q.length < 2) { $("place-results").innerHTML = ""; return; }
    timer = setTimeout(async () => {
      pending = new AbortController();
      const slow = setTimeout(() => { $("place-results").innerHTML = '<li class="searching">Searching…</li>'; }, 400);
      let res;
      try { res = await searchPlaces(q, pending.signal); }
      catch (err) { if (err.name === "AbortError") return; res = null; }
      finally { clearTimeout(slow); }
      if (res === null) { $("place-results").innerHTML = '<li class="searching">Place search is not reachable right now.</li>'; return; }
      if (!res.length) { $("place-results").innerHTML = '<li class="searching">No place found.</li>'; return; }
      $("place-results").innerHTML = res.map((r, i) =>
        `<li><button type="button" data-i="${i}">${esc(r.name)} <small>${esc(r.region)}</small></button></li>`).join("");
      $("place-results").onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        const r = res[+b.dataset.i];
        settings.place = { name: r.name, lat: r.lat, lon: r.lon, timezone: r.timezone };
        settings.locmode = "fixed"; saveSettings();
        $("fixed-name").textContent = r.name;
        d.querySelector('input[name="locmode"][value="fixed"]').checked = true;
        refresh({ newPlace: true });
        d.close(); // the place is chosen: back to the print
      };
    }, 300);
  });
}

// ---------------------------------------------------------------- start

async function init() {
  mark("script started");
  [cfg, index] = await Promise.all([loadConfig("config/"), fetch("data/index.json").then((r) => r.json())]);
  mark("config and print index loaded");
  document.documentElement.style.setProperty("--layout-ms", `${cfg.layout.layout_transition_ms}ms`);
  document.documentElement.style.setProperty("--fade-ms", `${cfg.layout.print_fade_ms}ms`);
  applySurround();
  wirePlacePicker();
  $("place-btn").addEventListener("click", openPlacePicker);
  $("credits-btn").addEventListener("click", () => openDialog($("credits")));
  // a click or tap on the print (or the paper around it) minimises whichever boxes are open
  $("stage").addEventListener("click", (e) => {
    if (e.target.closest("#panel, #label, #controls, #expand-btn, #label-btn")) return;
    if (!settings.collapsed) collapsePanel();
    if (!settings.labelCollapsed) collapseLabel();
  });
  settings.collapsed = true;      // always start with the weather box minimised
  settings.labelCollapsed = true; // and the print's label
  $("another-btn").addEventListener("click", () => {
    state.chosen = choosePrint(true);
    showPrint(state.chosen);
  });
  $("collapse-btn").addEventListener("click", collapsePanel);
  $("label-close").addEventListener("click", collapseLabel);
  $("label-btn").addEventListener("click", expandLabel);
  document.querySelectorAll(".close-btn").forEach((b) => { b.innerHTML = ICON.close; });
  // a tap outside a dialog (on its backdrop) closes it
  document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
  // the weather pill opens the weather box; with no weather yet (it failed to load) there's only the place to change
  $("expand-btn").addEventListener("click", () => (state.weather ? expandPanel() : openPlacePicker()));
  let rt;
  // the window or the free area changed (turning a phone moves the notch, sometimes a moment after the resize)
  new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(layout, 120); }).observe($("safe"));
  // back on the page: look again where the device is (weather due or not), so a move across town shows at once
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh({ ifMoved: true }); });
  setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
  setInterval(rotateIfDue, 30 * 1000);
  document.addEventListener("visibilitychange", () => setTimeout(rotateIfDue, 1500)); // back after a while: a new print
  delete settings.bubble; // the weather pill's old saved position: it now always rests bottom left
  layout();
  showRememberedView();
  await refresh({ newPlace: true });
}

/** Nothing to show yet and loading failed: say so where the loading dot is (the boxes are still hidden). */
function bootFailed(msg, { controls = false } = {}) {
  if (!document.documentElement.classList.contains("booting")) return;
  document.documentElement.classList.add("boot-failed");
  if (controls) document.documentElement.classList.add("boot-controls"); // only once they are laid out
  $("boot-msg").textContent = msg;
}

init().catch((e) => { setStatus(`Could not start: ${e.message}`); bootFailed("Couldn't start. Please reload the page."); });
