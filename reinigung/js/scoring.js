/* Anfrage-Gewichtung für die Reinigungs-Plattform. Läuft im Browser (window.Scoring),
   in Node (require) und später in einer Supabase Edge Function. Keine Abhängigkeiten.
   Punkte 0–100 je Paar (Anfrage × Betrieb). Gewichte/Richtsätze sind Startwerte. */
(function (root) {
  "use strict";

  const WEIGHTS = { distance: 25, value: 20, recurring: 20, urgency: 10, completeness: 10, reliability: 10, fit: 5 };

  // Grobe Richtsätze € je m² und Reinigung (Schätzwerte nur für die Sortierung, nie Kundenpreis)
  const RATES = {
    unterhalt: 0.35, treppenhaus: 0.4, praxis: 0.5, gastro: 0.6, buero: 0.35,
    grundreinigung: 2.5, bauend: 3.0, umzug_end: 3.0, fenster: 2.0, haushalt: 1.2, polster: 4.0,
  };
  const DEFAULT_RATE = 1.0;

  // Reinigungen pro Monat je Turnus
  const PER_MONTH = { mehrmals_woche: 13, woechentlich: 4.3, zweiwoechentlich: 2.15, monatlich: 1, einmalig: 1 };
  const RECURRING_POINTS = { mehrmals_woche: 20, woechentlich: 18, zweiwoechentlich: 14, monatlich: 10, einmalig: 0 };

  const DAY = 86400000;
  const toRad = (d) => (d * Math.PI) / 180;
  function km(a, b) {
    const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  /* Geschätzter Monatswert (wiederkehrend) bzw. Einmalwert in € */
  function estimateValue(req) {
    if (req.budget > 0) return req.budget;
    const area = req.area > 0 ? req.area : req.customerType === "gewerbe" ? 150 : 70;
    const rate = RATES[req.service] ?? DEFAULT_RATE;
    return area * rate * (PER_MONTH[req.frequency] ?? 1);
  }

  function urgencyPoints(req, now) {
    if (!req.startDate) return 1;
    const days = (new Date(req.startDate).getTime() - now) / DAY;
    if (days <= 3) return 10;
    if (days <= 7) return 7;
    if (days <= 14) return 4;
    return 2;
  }

  function completenessPoints(req) {
    let p = 0;
    if (req.area > 0) p += 3;
    if ((req.photos || 0) > 0) p += 3;
    if ((req.description || "").trim().length >= 40) p += 2;
    if (req.startDate) p += 1;
    if (req.address) p += 1;
    return p;
  }

  function reliabilityPoints(c = {}) {
    let p = 0;
    if (c.phoneVerified) p += 2;
    if (c.emailVerified) p += 2;
    p += Math.min(3, (c.completedJobs || 0)); // 1 Punkt je abgeschlossenem Auftrag, max. 3
    const cancels = c.cancellations || 0;
    p += cancels === 0 ? 3 : cancels === 1 ? 1 : 0;
    return clamp(p, 0, 10);
  }

  /* Punkte für Anfrage × Betrieb. Gibt { eligible, score, parts, distanceKm, reason } zurück. */
  function score(req, company, now = Date.now()) {
    if (!(company.services || []).includes(req.service)) return { eligible: false, score: 0, reason: "leistung" };
    if (req.customerType && company.customerTypes && !company.customerTypes.includes(req.customerType))
      return { eligible: false, score: 0, reason: "kundentyp" };
    const d = km(req.location, company.location);
    const radius = company.radiusKm || 25;
    if (d > radius) return { eligible: false, score: 0, distanceKm: d, reason: "entfernung" };

    const value = estimateValue(req);
    const parts = {
      distance: WEIGHTS.distance * (1 - d / radius),
      value: WEIGHTS.value * clamp(Math.log10(Math.max(value, 1)) / Math.log10(2000), 0, 1),
      recurring: RECURRING_POINTS[req.frequency] ?? 0,
      urgency: urgencyPoints(req, now),
      completeness: completenessPoints(req),
      reliability: reliabilityPoints(req.customer),
      fit: WEIGHTS.fit,
    };
    for (const k in parts) parts[k] = Math.round(parts[k] * 10) / 10;
    const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
    return { eligible: true, score: clamp(total, 0, 100), parts, distanceKm: Math.round(d * 10) / 10, value: Math.round(value) };
  }

  const PLAN_RANK = { business: 3, team: 2, pro: 1, start: 0 };

  /* Versand in Wellen. Welle 1: bezahlte Pakete zuerst, dann nach Punkten.
     Betriebe im Paket „start“ ohne freie Anfragen werden übersprungen. */
  function dispatch(req, companies, opts = {}) {
    const { wave1 = 3, wave2 = 5, max = 8, now = Date.now() } = opts;
    const ranked = companies
      .filter((c) => c.active !== false)
      .filter((c) => c.plan !== "start" || (c.freeLeftThisMonth ?? 0) > 0)
      .map((c) => ({ company: c, ...score(req, c, now) }))
      .filter((r) => r.eligible)
      .sort((a, b) =>
        (PLAN_RANK[b.company.plan] > 0) - (PLAN_RANK[a.company.plan] > 0) ||
        b.score - a.score ||
        a.distanceKm - b.distanceKm ||
        String(a.company.id).localeCompare(String(b.company.id)))
      .slice(0, max);
    return {
      wave1: ranked.slice(0, wave1).map(pick),
      wave2: ranked.slice(wave1, wave1 + wave2).map(pick),
    };
  }
  const pick = (r) => ({ companyId: r.company.id, score: r.score, distanceKm: r.distanceKm, parts: r.parts });

  /* Welle 2 nötig? Erst nach `afterMin` Minuten und wenn noch keine `enoughOffers` Angebote da sind */
  function needsWave2(sentAt, offersCount, now = Date.now(), afterMin = 30, enoughOffers = 3) {
    return offersCount < enoughOffers && now - new Date(sentAt).getTime() >= afterMin * 60000;
  }

  const api = { score, dispatch, needsWave2, estimateValue, km, WEIGHTS, RATES };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Scoring = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
