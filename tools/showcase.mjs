// Wählt je Interesse ein Foto für die Startseite („Wie reist du?“): der bekannteste Ort mit Foto,
// dessen Hauptkategorie zum Interesse passt. Jeder Ort höchstens einmal.
//   node tools/showcase.mjs   → schreibt showcase in content/cities/index.json
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");

export function buildShowcase() {
  const idxFile = path.join(ROOT, "content", "cities", "index.json");
  const idx = JSON.parse(fs.readFileSync(idxFile, "utf8"));
  const interests = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "interests.json"), "utf8")).interests;
  const pool = [];
  for (const c of idx.cities.filter((x) => x.ready)) {
    const f = path.join(ROOT, "content", "cities", `${c.slug}.json`);
    if (!fs.existsSync(f)) continue;
    for (const p of JSON.parse(fs.readFileSync(f, "utf8")).pois) if (p.img) pool.push({ ...p, city: c.slug });
  }
  const used = new Set(), out = {};
  for (const i of interests) {
    const main = i.cats[0];
    const pick = pool.filter((p) => !used.has(p.id) && p.cats.includes(main) && !(main !== "religion" && p.cats.includes("religion")))
      .sort((a, b) => b.pop - a.pop)[0];
    if (!pick) continue;
    used.add(pick.id);
    out[i.id] = { city: pick.city, name: pick.name, img: pick.img };
  }
  idx.showcase = out;
  fs.writeFileSync(idxFile, JSON.stringify(idx, null, 2) + "\n");
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("showcase.mjs")) {
  const s = buildShowcase();
  for (const [k, v] of Object.entries(s)) console.log(k, v.city, v.name.de);
}
