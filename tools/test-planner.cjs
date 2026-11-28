// Schnelltest für den Routen-Algorithmus: node tools/test-planner.cjs
const fs = require("fs"), path = require("path"), assert = require("assert");
const P = require("../js/planner.js");
const R = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
const site = R("content/site.json");
site.interests = R("content/interests.json").interests;
const city = R("tools/fixtures/istanbul-demo.json") // feste Testdaten, unabhängig vom Daten-Abgleich;

// Testdaten: Topkapı montags geschlossen, Galataturm erst ab 10:00
const t = JSON.parse(JSON.stringify(city));
const week = (mon, rest) => [mon, rest, rest, rest, rest, rest, rest];
t.pois.find((p) => p.id === "demo-topkapi").week = week([], [[540, 1080]]);
t.pois.find((p) => p.id === "demo-galata").week = week([[600, 1200]], [[600, 1200]]);

const opts = { from: "2027-01-11", to: "2027-01-13", interests: [], pace: "normal", seed: 1 }; // 11.1.2027 = Montag
const days = P.plan(t, opts, site);
assert.strictEqual(days.length, 3, "3 Tage");
const ids = days.map(P.idsOf);
assert.ok(!ids[0].includes("demo-topkapi"), "Topkapı nicht am Montag");
assert.strictEqual(new Set(ids.flat()).size, ids.flat().length, "kein Ort doppelt");
days.forEach((d) => d.items.filter((x) => x.type === "stop" && x.id === "demo-galata").forEach((x) => assert.ok(x.start >= 600, "Galata nicht vor 10:00")));
days.forEach((d) => assert.ok(d.end <= 21 * 60, "Tag endet vor 21 Uhr"));

// gleicher seed → gleicher Plan; Ersetzen/Entfernen/Neu planen
assert.deepStrictEqual(P.plan(t, opts, site).map(P.idsOf), ids, "reproduzierbar");
const rep = P.replace(t, days, 1, ids[1][0], opts, site);
assert.ok(rep && !P.idsOf(rep).includes(ids[1][0]), "Ersetzen");
assert.strictEqual(P.idsOf(P.remove(t, days, 1, ids[1][0], opts, site)).length, ids[1].length - 1, "Entfernen");
const redo = P.redoDay(t, days, 2, opts, site, 77);
assert.ok(P.idsOf(redo).every((id) => !ids[0].includes(id) && !ids[1].includes(id)), "Neu planen ohne Orte anderer Tage");
assert.deepStrictEqual(P.fromIds(t, opts, site, ids).map(P.idsOf), ids, "Plan aus Link");
// Cafés/Restaurants: Restaurant zur Mittagszeit, keine generische Pause; "nur Auswahl" filtert streng
const f = JSON.parse(JSON.stringify(t));
[["r1", 41.0095, 28.9760], ["r2", 41.0255, 28.9750], ["r3", 41.0340, 28.9775]].forEach(([id, lat, lon]) => f.pois.push({ id, name: { de: id }, lat, lon, cats: ["restaurant", "food"], pop: 40, visit: 75, week: null }));
[["k1", 41.0110, 28.9790], ["k2", 41.0260, 28.9745]].forEach(([id, lat, lon]) => f.pois.push({ id, name: { de: id }, lat, lon, cats: ["cafe"], pop: 35, visit: 40, week: null }));
const mix = P.plan(f, { ...opts, interests: ["restaurants", "cafes", "history"], focus: "mix" }, site);
mix.forEach((d) => {
  const st = d.items.filter((x) => x.type === "stop");
  const r = st.filter((x) => x.poi.cats.includes("restaurant"));
  assert.ok(r.length <= 1, "max. 1 Restaurant/Tag im Mix");
  if (r.length) { assert.ok(r[0].start >= 11 * 60 && r[0].start <= 15 * 60, "Restaurant zur Mittagszeit: " + r[0].start); assert.ok(!d.items.some((x) => x.type === "lunch"), "keine doppelte Pause"); }
  assert.ok(st.filter((x) => x.poi.cats.includes("cafe")).length <= 2, "max. 2 Cafés/Tag");
});
assert.ok(mix.some((d) => d.items.some((x) => x.type === "stop" && x.poi.cats.includes("restaurant"))), "Restaurant kommt vor");
const only = P.plan(f, { ...opts, interests: ["nature"], focus: "only" }, site);
only.forEach((d) => d.items.filter((x) => x.type === "stop").forEach((x) => assert.ok(x.poi.cats.some((c) => ["nature", "park", "water"].includes(c)), "nur Natur: " + x.poi.name.de)));
const none = P.plan(f, { ...opts, interests: [], focus: "mix" }, site);
assert.ok(none.every((d) => d.items.every((x) => x.type !== "stop" || !x.poi.cats.includes("restaurant"))), "ohne Wunsch keine Restaurants");

console.log("Alle Tests bestanden:", ids.map((d) => d.length).join("/"), "Orte je Tag");
