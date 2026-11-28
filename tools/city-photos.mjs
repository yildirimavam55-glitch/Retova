// Titelfotos der Städte: Wikidata-Bild (P18) in hoher Auflösung (1920 px).
// Collagen, Karten, Satellitenbilder und Hochformate werden ersetzt durch das Foto des bekanntesten Ortes der Stadt.
//   node tools/city-photos.mjs
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const UA = "RetovaCityPlanner/0.3 (https://github.com/yildirimavam55-glitch/Retova; city photos)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (h) => String(h || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const BAD = /montage|collage|sentinel|copernicus|satellite|map|karte|flag|coat|wappen|logo|\.svg$|\.png$/i;

async function json(url) {
  for (let i = 1; i <= 5; i++) {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA } });
    if (r.ok) return r.json();
    if (![429, 502, 503, 504].includes(r.status) || i === 5) throw new Error(`${r.status} ${url.slice(0, 70)}`);
    await sleep(Number(r.headers.get("retry-after") || 15) * 1000);
  }
}

async function commonsInfo(file, width) {
  const q = new URLSearchParams({ action: "query", titles: "File:" + file, prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: String(width), iiextmetadatafilter: "Artist|LicenseShortName", format: "json", formatversion: "2" });
  const j = await json(`https://commons.wikimedia.org/w/api.php?${q}`);
  const ii = j.query?.pages?.[0]?.imageinfo?.[0];
  if (!ii?.thumburl) return null;
  const m = ii.extmetadata || {}, lic = strip(m.LicenseShortName?.value);
  if (!lic) return null;
  return { src: ii.thumburl.split("?")[0], w: ii.thumbwidth, h: ii.thumbheight, by: strip(m.Artist?.value).slice(0, 80) || "Wikimedia Commons", lic, page: ii.descriptionurl, file };
}

export async function cityPhotos() {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "cities.json"), "utf8"));
  const idxFile = path.join(ROOT, "content", "cities", "index.json");
  const idx = JSON.parse(fs.readFileSync(idxFile, "utf8"));
  const ids = cfg.cities.map((c) => c.wikidata).filter(Boolean);
  const q = new URLSearchParams({ action: "wbgetentities", ids: ids.join("|"), props: "claims", format: "json" });
  const wd = (await json(`https://www.wikidata.org/w/api.php?${q}`)).entities || {};
  for (const c of cfg.cities) {
    const e = idx.cities.find((x) => x.slug === c.slug);
    if (!e) continue;
    // Kandidaten: festes Bild aus cities.json → alle P18-Bilder der Stadt → bekanntester Ort mit Querformat-Foto
    const files = [c.photo, ...(wd[c.wikidata]?.claims?.P18 || []).map((x) => x.mainsnak?.datavalue?.value)].filter(Boolean);
    let img = null;
    for (const f of files) {
      if (!c.photo || f !== c.photo) { if (BAD.test(f)) continue; }
      const info = await commonsInfo(f, 1920).catch(() => null);
      await sleep(600);
      if (info && info.w > info.h * 1.2) { img = info; break; }
    }
    if (!img) {
      const cityFile = path.join(ROOT, "content", "cities", `${c.slug}.json`);
      if (fs.existsSync(cityFile)) {
        const pois = JSON.parse(fs.readFileSync(cityFile, "utf8")).pois.filter((p) => p.img && p.img.w > p.img.h * 1.2 && !/montage|collage/i.test(p.img.page)).sort((a, b) => b.pop - a.pop);
        for (const p of pois.slice(0, 5)) {
          const file = decodeURIComponent(p.img.page.split("/File:")[1] || "").replace(/_/g, " ");
          const info = file ? await commonsInfo(file, 1920).catch(() => null) : null;
          await sleep(600);
          if (info) { img = { ...info, caption: p.name }; break; }
        }
      }
    }
    if (img) e.img = img;
    console.log(`${c.slug}: ${img ? img.file : "kein Foto"}`);
  }
  fs.writeFileSync(idxFile, JSON.stringify(idx, null, 2) + "\n");
}

if (process.argv[1] && process.argv[1].endsWith("city-photos.mjs")) await cityPhotos();
