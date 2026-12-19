// Describe the surroundings of a location (TAXONOMY §6) from OpenStreetMap and elevation data.
// Results are cached per location (~1 km grid), so each place is looked up only once.
// Privacy: every request sends coordinates rounded to 2 decimals (a ~1 km square), never the precise point.

import { storage } from "./storage.js";

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const ELEVATION = "https://api.open-meteo.com/v1/elevation";
const CACHE_KEY = "ukiyoe-env-cache-v4"; // v4: sea from elevation (v3: wider radii for the ~1 km grid)

/** Round a coordinate to 2 decimals (~1.1 km north–south): the finest position that leaves this device. */
export const coarse = (x) => Math.round(x * 100) / 100;
const reliefRetried = new Set();

// Each line is one count, in this order. The point is the centre of a ~1 km grid square (see coarse), not where
// the user stands, so single features are looked for across most of that square (300–500 m) rather than close by.
const QUERIES = [
  ["buildings", 'way["building"](around:500,{p});'],
  ["commercial", 'way["landuse"~"^(commercial|retail)$"](around:500,{p});'],
  ["farmland", 'way["landuse"~"^(farmland|paddy|orchard|meadow|farmyard)$"](around:500,{p});'],
  ["coast2", 'way["natural"="coastline"](around:2000,{p});'],
  ["coast5", 'way["natural"="coastline"](around:5000,{p});'],
  ["river", 'way["waterway"~"^(river|canal)$"](around:500,{p});'],
  ["lake", 'nwr["natural"="water"]["water"~"^(lake|pond|reservoir|lagoon)$"](around:500,{p});'],
  ["wetland", 'nwr["natural"="wetland"](around:500,{p});'],
  ["onsen", 'nwr["natural"="hot_spring"](around:1000,{p});nwr["amenity"="public_bath"]["bath:type"="onsen"](around:1000,{p});'],
  ["worship_jp", 'nwr["amenity"="place_of_worship"]["religion"~"^(buddhist|shinto)$"](around:500,{p});'],
  ["worship", 'nwr["amenity"="place_of_worship"](around:500,{p});'],
  ["castle", 'nwr["historic"="castle"](around:1000,{p});'],
  ["garden_park", 'nwr["leisure"~"^(park|garden)$"](around:400,{p});'],
  ["forest", 'nwr["landuse"="forest"](around:500,{p});nwr["natural"="wood"](around:500,{p});'],
  ["waterfall", 'nwr["waterway"="waterfall"](around:1000,{p});'],
  ["bridge", 'way["bridge"="yes"](around:300,{p});'],
];

function overpassQuery(lat, lon) {
  const p = `${coarse(lat).toFixed(2)},${coarse(lon).toFixed(2)}`;
  const body = QUERIES.map(([, q]) => `(${q.replaceAll("{p}", p)});out count;`).join("\n");
  return `[out:json][timeout:25];\n${body}`;
}

async function fetchCounts(lat, lon) {
  let lastError;
  for (const [i, url] of OVERPASS.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1500));
    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), 30000);
    try {
      const res = await fetch(url, { method: "POST", body: new URLSearchParams({ data: overpassQuery(lat, lon) }), signal: c.signal });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const json = await res.json();
      const counts = {};
      json.elements.filter((e) => e.type === "count").forEach((e, k) => { counts[QUERIES[k][0]] = Number(e.tags.total); });
      return counts;
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

// Elevation points: the centre, a ring at 2 km (relief) and a ring at 5 km (sea only). The elevation data gives the
// sea exactly 0 m (lakes keep their surface height, polders go below 0), so points at 0 m mean the coast is near.
const RINGS_KM = [2, 5];

async function fetchRelief(lat, lon) {
  lat = coarse(lat); lon = coarse(lon);
  const pts = [[0, 0]];
  for (const km of RINGS_KM) {
    const dLat = km / 111, dLon = km / (111 * Math.cos((lat * Math.PI) / 180));
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      pts.push([Math.sin(a) * dLat, Math.cos(a) * dLon]);
    }
  }
  const q = new URLSearchParams({
    latitude: pts.map(([y]) => (lat + y).toFixed(4)).join(","),
    longitude: pts.map(([, x]) => (lon + x).toFixed(4)).join(","),
  });
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 10000);
  let res;
  try { res = await fetch(`${ELEVATION}?${q}`, { signal: c.signal }); } finally { clearTimeout(timer); }
  if (!res.ok) throw new Error(`Elevation ${res.status}`);
  const elev = (await res.json()).elevation;
  const near = elev.slice(0, 9), far = elev.slice(9);
  return {
    elevation: elev[0],
    relief: Math.max(...near) - Math.min(...near),
    sea_2km: near.filter((e) => e === 0).length,
    sea_5km: far.filter((e) => e === 0).length,
  };
}

/** Sea from elevation alone: within 2 km → sea; only at 5 km → half sea, half dry land; else unknown (null), since
 *  rivers and lakes can't be seen this way. */
export function seaFromRelief(relief) {
  if (!relief || relief.sea_2km == null) return null;
  if (relief.sea_2km > 0) return { sea: 1 };
  if (relief.sea_5km > 0) return { sea: 0.5, none: 0.5 };
  return null;
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
function normalise(v) {
  const s = Object.values(v).reduce((a, b) => a + b, 0);
  const out = {};
  for (const [k, x] of Object.entries(v)) if (x > 0) out[k] = Math.round((x / s) * 100) / 100;
  return out;
}

/** Turn raw counts and relief into taxonomy vectors and flags. */
export function classify(counts, terrain) {
  const b = counts.buildings ?? 0;
  const settlement = normalise({
    city: clamp01((b - 300) / 500) + (counts.commercial > 0 && b > 200 ? 0.3 : 0),
    town: b < 60 ? 0 : b < 300 ? clamp01((b - 60) / 240) : clamp01(1 - (b - 500) / 600),
    rural: counts.farmland > 0 ? clamp01(1 - b / 500) : 0,
    wild: clamp01(1 - b / 60) * (counts.farmland > 0 ? 0.4 : 1),
  });

  const sea = counts.coast2 > 0 ? 1 : counts.coast5 > 0 ? 0.5 : 0;
  const river = counts.river > 0 ? 1 : 0;
  const lake = counts.lake > 0 ? 1 : 0;
  const wetland = counts.wetland > 0 ? 0.7 : 0;
  const water = normalise(sea + river + lake + wetland > 0 ? { sea, river, lake, wetland } : { none: 1 });

  const r = terrain?.relief ?? 0;
  const highUp = (terrain?.elevation ?? 0) > 800 ? 0.5 : 0;
  const terrainVec = terrain ? normalise({
    flat: clamp01(1 - (r - 30) / 60),
    hilly: r < 30 ? 0 : r < 150 ? clamp01((r - 30) / 60) : clamp01(1 - (r - 250) / 200),
    mountain: clamp01((r - 200) / 200) + highUp,
  }) : null;

  const flags = [];
  if (counts.onsen > 0) flags.push("onsen");
  if (counts.worship_jp > 0 || counts.worship > 0) flags.push("temple_shrine");
  if (counts.castle > 0) flags.push("castle");
  if (counts.garden_park > 0) flags.push("garden_park");
  if (counts.forest > 0) flags.push("forest");
  if (counts.waterfall > 0) flags.push("waterfall");
  if (counts.bridge > 0) flags.push("bridge");

  return { settlement, water, terrain: terrainVec, flags };
}

// `osm`: whether to ask OpenStreetMap (Overpass) for settlement, water and local features. Off by default
// (config/environment.json "osm_features"): the public servers are often slow, and matching on them can show near
// nothing but sea views at the coast. With it off, terrain and the sea are looked up from Open-Meteo elevation.
// Cached entries remember which kind they are, so switching it back on looks places up again.
const matches = (hit, osm) => hit && (hit.osm ?? true) === osm;

/** Cached environment for a location, or null. */
export function cachedEnvironment(lat, lon, { osm = false } = {}) {
  const hit = storage.getJSON(CACHE_KEY, {})[`${lat.toFixed(2)},${lon.toFixed(2)}`];
  return matches(hit, osm) ? hit : null;
}

/** Environment for a location: cached, or looked up and classified. Never throws. */
export async function getEnvironment(lat, lon, { osm = false } = {}) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cache = storage.getJSON(CACHE_KEY, {});
  if (matches(cache[key], osm)) {
    const hit = cache[key];
    // the elevation service may have been down when this place was first looked up
    if (!hit.terrain && hit.raw && !reliefRetried.has(key)) {
      reliefRetried.add(key);
      try {
        const relief = await fetchRelief(lat, lon);
        hit.terrain = classify(hit.raw, relief).terrain;
        Object.assign(hit.raw, relief);
        cache[key] = hit;
        storage.setJSON(CACHE_KEY, cache);
      } catch { /* keep matching without terrain */ }
    }
    return { ...hit, cached: true };
  }
  if (!osm) {
    let relief;
    try { relief = await fetchRelief(lat, lon); } catch (e) {
      return { settlement: null, water: null, terrain: null, flags: [], osm: false, error: String(e?.message || e) };
    }
    const env = { settlement: null, water: seaFromRelief(relief), terrain: classify({}, relief).terrain, flags: [], osm: false, raw: relief };
    cache[key] = env;
    storage.setJSON(CACHE_KEY, cache);
    return env;
  }
  const [counts, terrain] = await Promise.allSettled([fetchCounts(lat, lon), fetchRelief(lat, lon)]);
  if (counts.status !== "fulfilled") {
    return { settlement: null, water: null, terrain: terrain.value ? classify({}, terrain.value).terrain : null,
             flags: [], error: String(counts.reason?.message || counts.reason) };
  }
  const env = classify(counts.value, terrain.status === "fulfilled" ? terrain.value : null);
  env.raw = { ...counts.value, ...(terrain.value || {}) };
  env.osm = true;
  cache[key] = env;
  storage.setJSON(CACHE_KEY, cache);
  return env;
}

/** Place search by name (Open-Meteo geocoding). */
const GEOCODING = "https://geocoding-api.open-meteo.com/v1/search";

export async function searchPlaces(name, signal) {
  const q = new URLSearchParams({ name, count: "6", language: "en", format: "json" });
  const res = await fetch(`${GEOCODING}?${q}`, { signal });
  if (!res.ok) return [];
  return ((await res.json()).results || []).map((r) => ({
    name: r.name, region: [r.admin1, r.country].filter(Boolean).join(", "), lat: r.latitude, lon: r.longitude, timezone: r.timezone,
  }));
}

/**
 * Open the connection to the place search ahead of typing. Its server can take ~6 s to set up an encrypted
 * connection (measured from Japan; later requests on the same connection take ~0.3 s), so a throwaway search
 * when the settings open means the first real search doesn't wait. At most once a minute.
 */
let warmedAt = 0;
export function warmPlaceSearch() {
  if (Date.now() - warmedAt < 60_000) return;
  warmedAt = Date.now();
  fetch(`${GEOCODING}?name=Tokyo&count=1&format=json`).catch(() => { warmedAt = 0; });
}

/** City name for coordinates (OpenStreetMap Nominatim, city level), cached. Sends only the ~1 km grid point. */
export async function placeName(lat, lon) {
  lat = coarse(lat); lon = coarse(lon);
  const key = `ukiyoe-cityname-${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = storage.get(key);
  if (hit) return hit;
  try {
    const q = new URLSearchParams({ lat: lat.toFixed(2), lon: lon.toFixed(2), format: "jsonv2", zoom: "10", "accept-language": "en" });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${q}`);
    const a = (await res.json()).address || {};
    const name = a.city || a.town || a.village || a.municipality || a.county || a.state || "";
    if (name) storage.set(key, name);
    return name || `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  } catch {
    return `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  }
}
