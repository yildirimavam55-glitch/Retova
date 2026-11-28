// Daten-Abgleich: holt Sehenswürdigkeiten aus OpenStreetMap (Overpass) und Beliebtheit aus Wikidata,
// rechnet Öffnungszeiten in eine typische Woche um und schreibt content/cities/<slug>.json.
//
//   node tools/sync-pois.mjs              → alle aktiven Städte aus tools/cities.json
//   node tools/sync-pois.mjs istanbul rom → nur diese Städte
//
// Läuft wöchentlich als GitHub-Action (.github/workflows/sync-data.yml). Regeln der öffentlichen
// Overpass-Instanz: wenige Abfragen, eigener User-Agent, Pausen. Bei Wachstum → Geofabrik + osmium.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import OpeningHours from "opening_hours";
import { buildShowcase } from "./showcase.mjs";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "content", "cities");
const UA = "RetovaCityPlanner/0.3 (https://github.com/yildirimavam55-glitch/Retova; weekly data sync)";
const OVERPASS = process.env.OVERPASS_URL || "https://overpass-api.de/api/interpreter";
const MAX_POIS = 160;
const LANGS = ["de", "tr", "en"];

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "cities.json"), "utf8"));
const only = process.argv.slice(2);
const cities = cfg.cities.filter((c) => (only.length ? only.includes(c.slug) : c.active));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bei 429/5xx warten (Retry-After beachten) und erneut versuchen
async function http(url, opts = {}, tries = 6) {
  for (let i = 1; i <= tries; i++) {
    const res = await fetch(url, { ...opts, headers: { "User-Agent": UA, "Api-User-Agent": UA, ...(opts.headers || {}) } });
    if (res.ok) return res.json();
    if (i === tries || ![429, 502, 503, 504].includes(res.status)) throw new Error(`${res.status} ${url.slice(0, 80)}`);
    const wait = Math.min(120, Number(res.headers.get("retry-after")) || 20 * i);
    console.log(`  ${res.status}, warte ${wait} s (Versuch ${i}/${tries})`);
    await sleep(wait * 1000);
  }
}

// ---------- 1. OpenStreetMap ----------
function overpassQuery([s, w, n, e]) {
  const b = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:180];(
    nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium)$"]["name"]${b};
    nwr["historic"~"^(castle|palace|fort|monument|ruins|city_gate|archaeological_site|tower)$"]["name"]${b};
    nwr["amenity"="place_of_worship"]["wikidata"]${b};
    nwr["leisure"~"^(park|garden|nature_reserve)$"]["wikidata"]${b};
    nwr["natural"~"^(beach|peak|wood)$"]["name"]["wikidata"]${b};
    nwr["amenity"~"^(cafe|restaurant)$"]["name"]["wikidata"]${b};
    nwr["amenity"="marketplace"]["name"]${b};
    nwr["place"~"^(neighbourhood|quarter)$"]["wikidata"]${b};
  );out center tags;`;
}

function categories(t) {
  const c = new Set();
  if (t.tourism === "museum") c.add("museum");
  if (t.tourism === "gallery" || t.museum === "art") c.add("art");
  if (t.tourism === "viewpoint" || t.tower_type === "observation") c.add("view");
  if (["zoo", "aquarium"].includes(t.tourism)) c.add("park");
  if (t.historic) c.add("history");
  if (["castle", "palace"].includes(t.historic) || t.castle_type === "palace") c.add("palace");
  if (["monument", "city_gate", "tower"].includes(t.historic) || t.tourism === "attraction") c.add("monument");
  if (t.amenity === "place_of_worship") c.add("religion");
  if (["park", "garden", "nature_reserve"].includes(t.leisure) || ["beach", "peak", "wood"].includes(t.natural)) { c.add("park"); c.add("nature"); }
  if (t.amenity === "cafe") c.add("cafe");
  if (t.amenity === "restaurant") { c.add("restaurant"); c.add("food"); }
  if (t.amenity === "marketplace") { c.add("market"); c.add("food"); }
  if (t.place) c.add("quarter");
  if (t.natural === "water" || t.waterway || /pier|ferry/i.test(t.name || "")) c.add("water");
  return [...c];
}

const VISIT = { restaurant: 75, cafe: 40, nature: 60, museum: 90, palace: 120, art: 75, religion: 30, market: 45, park: 45, view: 25, quarter: 75, monument: 25, history: 40, water: 45 };
const visitFor = (cats) => cats.includes("restaurant") ? 75 : cats.includes("cafe") ? 40 : Math.max(...cats.map((c) => VISIT[c] || 30), 20);

// ---------- 2. Wikidata: Namen + Beliebtheit (Anzahl Wikipedia-Sprachen) ----------
async function wikidata(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const q = new URLSearchParams({ action: "wbgetentities", ids: ids.slice(i, i + 50).join("|"), props: "labels|sitelinks|claims", languages: LANGS.join("|"), format: "json" });
    const j = await http(`https://www.wikidata.org/w/api.php?${q}`);
    for (const [id, e] of Object.entries(j.entities || {})) {
      if (e.missing !== undefined) continue;
      const links = e.sitelinks || {};
      out[id] = {
        labels: Object.fromEntries(LANGS.map((l) => [l, e.labels?.[l]?.value]).filter(([, v]) => v)),
        sitelinks: Object.keys(links).filter((k) => k.endsWith("wiki") && !k.startsWith("commons")).length,
        enTitle: links.enwiki?.title || null,
        image: e.claims?.P18?.[0]?.mainsnak?.datavalue?.value || null, // Dateiname auf Wikimedia Commons
        human: (e.claims?.P31 || []).some((c) => c.mainsnak?.datavalue?.value?.id === "Q5"), // Eintrag ist eine Person
      };
    }
    await sleep(1500);
  }
  return out;
}

// Seitenaufrufe (englische Wikipedia, letzte 3 Monate) – nur für die stärksten Kandidaten
async function pageviews(title) {
  const end = new Date(); end.setUTCDate(1);
  const start = new Date(end); start.setUTCMonth(start.getUTCMonth() - 3);
  const f = (d) => d.toISOString().slice(0, 10).replace(/-/g, "") + "00";
  try {
    const j = await http(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(title.replace(/ /g, "_"))}/monthly/${f(start)}/${f(end)}`, {}, 1);
    return (j.items || []).reduce((s, x) => s + x.views, 0);
  } catch { return 0; }
}

// Fotos von Wikimedia Commons: Vorschaubild + Urheber + Lizenz (Pflichtangaben für die Namensnennung)
const strip = (h) => String(h || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
async function commons(files) {
  const out = {};
  const list = [...new Set(files.filter(Boolean))];
  for (let i = 0; i < list.length; i += 40) {
    const q = new URLSearchParams({ action: "query", titles: list.slice(i, i + 40).map((f) => "File:" + f).join("|"), prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "800", iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl", format: "json", formatversion: "2" });
    const j = await http(`https://commons.wikimedia.org/w/api.php?${q}`);
    const norm = Object.fromEntries((j.query?.normalized || []).map((n) => [n.to, n.from]));
    for (const pg of j.query?.pages || []) {
      const ii = pg.imageinfo?.[0];
      if (!ii?.thumburl) continue;
      const m = ii.extmetadata || {};
      const lic = strip(m.LicenseShortName?.value);
      if (!lic) continue; // ohne Lizenzangabe kein Foto
      const name = (norm[pg.title] || pg.title).replace(/^File:/, "");
      out[name] = { src: ii.thumburl.split("?")[0], w: ii.thumbwidth, h: ii.thumbheight, by: strip(m.Artist?.value).slice(0, 80) || "Wikimedia Commons", lic, page: ii.descriptionurl };
    }
    await sleep(1000);
  }
  return out;
}

// ---------- 3. Öffnungszeiten → typische Woche (Mo–So, Minuten ab Mitternacht) ----------
function typicalWeek(value, lat, lon, cc) {
  if (!value) return null;
  const week = weekOf(value, lat, lon, cc);
  if (week) return week;
  // Feiertagsregeln (PH/SH) kennt die Bibliothek nicht für jedes Land → ohne sie erneut versuchen
  const plain = value.split(";").filter((s) => !/\b(PH|SH)\b/.test(s)).join(";").trim();
  return plain && plain !== value ? weekOf(plain, lat, lon, cc) : null;
}
function weekOf(value, lat, lon, cc) {
  try {
    const oh = new OpeningHours(value, { lat, lon, address: { country_code: cc.toLowerCase(), state: "" } }, { mode: 0, warnings_severity: 0 });
    const monday = new Date(); // nächster Montag, Ortszeit des Servers reicht für eine typische Woche
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
    const week = [];
    for (let d = 0; d < 7; d++) {
      const from = new Date(monday); from.setDate(monday.getDate() + d);
      const to = new Date(from); to.setDate(from.getDate() + 1);
      week.push(oh.getOpenIntervals(from, to).filter(([, , unknown]) => !unknown).map(([a, b]) => {
        const s = a.getHours() * 60 + a.getMinutes();
        const e = b.getTime() >= to.getTime() ? 1440 : b.getHours() * 60 + b.getMinutes();
        return [s, e];
      }));
    }
    return week;
  } catch { return null; }
}

// ---------- Bereinigung ----------
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9 ]+/g, " ").trim();
const tokens = (s) => norm(s).split(/\s+/).filter((w) => w.length >= 4);
function labelMatches(t, labels) {
  const osm = new Set([t.name, t["name:de"], t["name:en"], t["name:tr"], t.int_name, t.old_name].flatMap(tokens));
  const wd = Object.values(labels || {}).flatMap(tokens);
  if (!osm.size || !wd.length) return true;
  return wd.some((w) => osm.has(w) || [...osm].some((o) => o.slice(0, 5) === w.slice(0, 5)));
}
const mainCat = (x) => ["restaurant", "cafe", "quarter", "religion", "park", "museum", "market", "view", "palace", "monument", "history"].find((c) => x.cats.includes(c)) || x.cats[0];
const CAT_MAX = { quarter: 20, religion: 28, park: 24, monument: 50, restaurant: 25, cafe: 20 }; // Vielfalt: keine Kategorie dominiert
function pickVaried(sorted) {
  const out = [], names = new Set(), perCat = {};
  for (const x of sorted) {
    if (out.length >= MAX_POIS) break;
    const n = norm(x.t["name:en"] || x.t.name);
    if (names.has(n)) continue; // gleicher Name = Dublette
    if (out.some((o) => kmBetween(o, x) < 0.08)) continue; // liegt in einem stärkeren Ort (z. B. Pendel im Panthéon)
    const c = mainCat(x);
    if ((perCat[c] || 0) >= (CAT_MAX[c] || MAX_POIS)) continue;
    perCat[c] = (perCat[c] || 0) + 1;
    names.add(n);
    out.push(x);
  }
  return out;
}
function kmBetween(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// ---------- Ablauf je Stadt ----------
async function syncCity(city) {
  console.log(`\n== ${city.slug}`);
  const osm = await http(OVERPASS, { method: "POST", body: new URLSearchParams({ data: overpassQuery(city.bbox) }), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const seen = new Set();
  let items = [];
  for (const el of osm.elements || []) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    if (!t.name || lat == null) continue;
    if (t.railway || t.public_transport || t.aeroway || t.amenity === "bus_station") continue; // Bahnhöfe, Flughäfen
    if (["cafe", "restaurant"].includes(t.amenity) && (t.brand || t["brand:wikidata"] || t.operator === t.name)) continue; // Ketten
    const key = t.wikidata || `${t.name}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cats = categories(t);
    if (!cats.length) continue;
    items.push({ id: `${el.type[0]}${el.id}`, t, lat: +lat.toFixed(5), lon: +lon.toFixed(5), cats });
  }
  console.log(`OSM: ${items.length} Kandidaten`);

  const wd = await wikidata([...new Set(items.map((x) => x.t.wikidata).filter(Boolean))]);
  items.forEach((x) => {
    x.w = wd[x.t.wikidata] || null;
    // Zeigt der Wikidata-Eintrag auf etwas anderes (z. B. Grab → Person), Namen und Beliebtheit nicht übernehmen
    x.wdMatch = !x.w || (!x.w.human && labelMatches(x.t, x.w.labels));
    x.raw = (x.w?.sitelinks || 0) * (x.wdMatch ? 1 : 0.25) + (x.t.tourism === "museum" ? 2 : 0) + (x.t.wikipedia ? 1 : 0);
  });
  // Ohne Wikidata-Eintrag nur Museen und Aussichtspunkte behalten
  items = items.filter((x) => (x.w || ["museum", "viewpoint"].includes(x.t.tourism)) && (!["cafe", "restaurant"].includes(x.t.amenity) || x.wdMatch)).sort((a, b) => b.raw - a.raw);
  items = pickVaried(items);
  const photos = await commons(items.filter((x) => x.wdMatch).map((x) => x.w?.image).map((f) => f && f.replace(/_/g, " ")));

  for (const x of items.slice(0, 80)) {
    if (x.w?.enTitle) { x.views = await pageviews(x.w.enTitle); await sleep(120); }
  }
  // Beliebtheit 0–100: Wikipedia-Sprachen + Seitenaufrufe, logarithmisch, relativ zur Stadt
  const val = (x) => Math.log1p(x.raw) * 2 + Math.log1p(x.views || 0) * 0.6;
  const max = Math.max(...items.map(val), 1);

  // Bisherige Datei: Texte behalten; Overrides (von Hand bestätigt) gewinnen immer
  const file = path.join(OUT, `${city.slug}.json`);
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { pois: [] };
  const prevById = new Map((prev.pois || []).map((p) => [p.id, p]));
  const ovFile = path.join(ROOT, "tools", "overrides", `${city.slug}.json`);
  const ov = fs.existsSync(ovFile) ? JSON.parse(fs.readFileSync(ovFile, "utf8")) : {};

  const pois = items.map((x) => {
    const t = x.t;
    const name = {};
    for (const l of LANGS) name[l] = t[`name:${l}`] || (x.wdMatch ? x.w?.labels?.[l] : null) || t.name;
    const o = ov[x.id] || {};
    const p = {
      id: x.id, name, lat: x.lat, lon: x.lon, cats: x.cats,
      pop: Math.max(5, Math.round((val(x) / max) * 100)),
      visit: o.visit || visitFor(x.cats),
      hours: o.hours || t.opening_hours || null,
      week: null,
      desc: o.desc || prevById.get(x.id)?.desc || null,
      web: t.website || t["contact:website"] || null,
      wikidata: t.wikidata || null,
      img: (x.wdMatch && x.w?.image && photos[x.w.image.replace(/_/g, " ")]) || null,
    };
    p.week = typicalWeek(p.hours, p.lat, p.lon, city.country);
    if (o.hide) return null;
    return p;
  }).filter(Boolean);

  const lat = pois.reduce((s, p) => s + p.lat, 0) / (pois.length || 1);
  const lon = pois.reduce((s, p) => s + p.lon, 0) / (pois.length || 1);
  const out = { slug: city.slug, country: city.country, tz: city.tz, demo: false, name: city.name, center: [+lat.toFixed(4), +lon.toFixed(4)], pois };
  const fp = crypto.createHash("sha1").update(JSON.stringify(out)).digest("hex").slice(0, 12);
  const changed = prev.fingerprint !== fp;
  if (changed) fs.writeFileSync(file, JSON.stringify({ ...out, fingerprint: fp, updated: new Date().toISOString().slice(0, 10) }, null, 1) + "\n");
  const withHours = pois.filter((p) => p.week).length, withImg = pois.filter((p) => p.img).length;
  console.log(`${pois.length} Orte, ${withHours} mit Öffnungszeiten, ${withImg} mit Foto, ${changed ? "geändert" : "unverändert"}`);
  return { slug: city.slug, count: pois.length, withHours, withImg, ready: pois.length >= 15 };
}

const results = [];
for (const c of cities) {
  try { results.push(await syncCity(c)); } catch (e) { console.error(`Fehler bei ${c.slug}: ${e.message}`); }
  await sleep(10000);
}

// Städteliste aktualisieren
const idxFile = path.join(OUT, "index.json");
const idx = JSON.parse(fs.readFileSync(idxFile, "utf8"));
for (const c of cfg.cities) {
  let e = idx.cities.find((x) => x.slug === c.slug);
  if (!e) { e = { slug: c.slug }; idx.cities.push(e); }
  Object.assign(e, { country: c.country, name: c.name });
  const r = results.find((x) => x.slug === c.slug);
  if (r) Object.assign(e, { ready: r.ready, count: r.count, withHours: r.withHours, withImg: r.withImg });
}
// Titelfotos der Städte
try {
  const wdc = await wikidata(cfg.cities.map((c) => c.wikidata).filter(Boolean));
  const ph = await commons(Object.values(wdc).map((w) => w.image && w.image.replace(/_/g, " ")));
  for (const c of cfg.cities) {
    const img = wdc[c.wikidata]?.image && ph[wdc[c.wikidata].image.replace(/_/g, " ")];
    const e = idx.cities.find((x) => x.slug === c.slug);
    if (img && e) e.img = img;
  }
} catch (e) { console.log("Stadtfotos: " + e.message); }
idx.updated = new Date().toISOString().slice(0, 10);
fs.writeFileSync(idxFile, JSON.stringify(idx, null, 2) + "\n");

try { buildShowcase(); } catch (e) { console.log("Showcase: " + e.message); }

console.log("\nBericht:");
results.forEach((r) => console.log(`  ${r.slug}: ${r.count} Orte, ${r.withHours} mit Öffnungszeiten, ${r.withImg} mit Foto${r.ready ? "" : " (noch nicht freigeschaltet)"}`));
// Teilerfolg wird gespeichert; fehlgeschlagene Städte als Warnung melden, beim nächsten Lauf erneut versucht
const failed = cities.filter((c) => !results.some((r) => r.slug === c.slug)).map((c) => c.slug);
if (failed.length) console.log(`::warning::Nicht aktualisiert: ${failed.join(", ")} (nächster Lauf versucht es erneut)`);
if (!results.length) process.exitCode = 1;
