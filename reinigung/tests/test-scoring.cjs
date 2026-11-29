// Schnelltest Anfrage-Gewichtung: node reinigung/tests/test-scoring.cjs
const assert = require("assert");
const S = require("../js/scoring.js");

const now = new Date("2027-01-11T08:00:00Z").getTime();
const koeln = { lat: 50.9375, lon: 6.9603 };
const near = { lat: 50.95, lon: 6.97 };   // ~1,6 km
const far = { lat: 51.2277, lon: 6.7735 }; // Düsseldorf, ~35 km

const buero = {
  service: "unterhalt", customerType: "gewerbe", area: 400, frequency: "woechentlich",
  startDate: "2027-01-13", photos: 2, description: "Büro mit 12 Arbeitsplätzen, Küche, zwei WCs, Teppich und Fliesen.",
  address: "Musterstr. 1, Köln", location: koeln, customer: { phoneVerified: true, emailVerified: true },
};
const privatEinmal = {
  service: "haushalt", customerType: "privat", frequency: "einmalig", location: koeln, customer: {},
};

const firma = (id, o = {}) => ({
  id, plan: "pro", location: near, radiusKm: 20, services: ["unterhalt", "haushalt", "fenster"], ...o,
});

// Grundregeln
const a = S.score(buero, firma("a"), now);
assert.ok(a.eligible, "passt");
assert.ok(a.score >= 0 && a.score <= 100, "0–100");
assert.ok(a.score >= 80, "gute Gewerbeanfrage hoch bewertet: " + a.score);
assert.strictEqual(S.score(buero, firma("b", { services: ["fenster"] }), now).reason, "leistung");
assert.strictEqual(S.score(buero, firma("c", { location: far }), now).reason, "entfernung");
assert.strictEqual(S.score(buero, firma("d", { customerTypes: ["privat"] }), now).reason, "kundentyp");

// Privat und Gewerbe werden beide bedient; unvollständige Einmal-Anfrage niedriger
const p = S.score(privatEinmal, firma("a"), now);
assert.ok(p.eligible && p.score < a.score, "Einmal-Anfrage ohne Angaben niedriger");

// Näher = mehr Punkte
const close = S.score(buero, firma("x", { location: koeln }), now).score;
assert.ok(close > a.score, "näher besser");

// Wiederkehrend schlägt einmalig
assert.ok(S.score({ ...buero, frequency: "einmalig" }, firma("a"), now).score < a.score, "wiederkehrend besser");

// Wellen: bezahlte Pakete zuerst, Start ohne Kontingent übersprungen, max 8, reproduzierbar
const firms = [
  firma("start-leer", { plan: "start", location: koeln, freeLeftThisMonth: 0 }),
  firma("start-ok", { plan: "start", location: koeln, freeLeftThisMonth: 2 }),
  ...Array.from({ length: 10 }, (_, i) => firma("pro" + i, { location: { lat: 50.94 + i * 0.01, lon: 6.96 } })),
];
const d = S.dispatch(buero, firms, { now });
const all = [...d.wave1, ...d.wave2].map((x) => x.companyId);
assert.strictEqual(d.wave1.length, 3, "Welle 1 = 3");
assert.ok(all.length <= 8, "höchstens 8");
assert.ok(!all.includes("start-leer"), "Start ohne Kontingent nicht");
assert.ok(d.wave1.every((x) => x.companyId.startsWith("pro")), "bezahlte Pakete zuerst");
assert.deepStrictEqual(S.dispatch(buero, firms, { now }), d, "reproduzierbar");
for (let i = 1; i < d.wave1.length; i++) assert.ok(d.wave1[i - 1].score >= d.wave1[i].score, "sortiert");

// Welle 2 erst nach 30 Min. und nur ohne genug Angebote
const sent = new Date(now - 31 * 60000).toISOString();
assert.ok(S.needsWave2(sent, 1, now));
assert.ok(!S.needsWave2(sent, 3, now));
assert.ok(!S.needsWave2(new Date(now - 10 * 60000).toISOString(), 0, now));

console.log("Gewichtung OK – Beispiel Büro:", a.score, a.parts, "| privat einmalig:", p.score);
