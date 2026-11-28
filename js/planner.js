/* Routen-Algorithmus. Läuft im Browser (window.Planner) und in Node (require) –
   später unverändert in einer Supabase-Funktion nutzbar. Keine Abhängigkeiten.
   Zeiten in Minuten ab Mitternacht (570 = 09:30). week[0] = Montag. */
(function (root) {
  "use strict";

  const toRad = (d) => (d * Math.PI) / 180;
  function km(a, b) {
    const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }

  // Kleiner, reproduzierbarer Zufall (gleicher seed = gleicher Plan → teilbare Links)
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function dateRange(from, to, max) {
    const out = [];
    const d = new Date(from + "T12:00:00Z"), end = new Date(to + "T12:00:00Z");
    while (d <= end && out.length < max) {
      out.push(d.toISOString().slice(0, 10));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
  }
  const weekday = (iso) => (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7;

  function intervals(poi, iso) {
    if (!Array.isArray(poi.week)) return null; // unbekannt
    return poi.week[weekday(iso)] || [];
  }
  const openThatDay = (poi, iso) => { const iv = intervals(poi, iso); return iv === null || iv.length > 0; };

  function hoursState(poi, iso, start, end) {
    const iv = intervals(poi, iso);
    if (iv === null) return { state: "unknown" };
    const hit = iv.find(([a, b]) => a <= start && end <= b);
    if (hit) return { state: "open", from: hit[0], to: hit[1] };
    return { state: "closed" };
  }

  const walkMin = (dist, w) => Math.max(1, Math.round(((dist * w.detour) / w.kmh) * 60));
  // Lange Strecken: Annahme Tram/Bus/Fähre/Taxi (10 Min. Warten + 18 km/h)
  function travel(dist, w) {
    const walk = walkMin(dist, w);
    if (walk <= w.transitFromMinutes) return { min: walk, mode: "walk", walk };
    return { min: Math.round(10 + ((dist * w.detour) / 18) * 60), mode: "transit", walk };
  }

  function interestCats(ids, catalog) {
    const set = new Set();
    (catalog || []).forEach((i) => { if (ids.includes(i.id)) i.cats.forEach((c) => set.add(c)); });
    return set;
  }

  const isMeal = (p) => p.cats.includes("restaurant") || p.cats.includes("cafe");
  // focus "only" = nur Orte, die zu den gewählten Interessen passen; "mix" = Interessen bevorzugt, Rest gemischt
  function baseScore(poi, cats, rand, jitter, focus) {
    let s = poi.pop || 30;
    const hits = cats.size ? poi.cats.filter((c) => cats.has(c)).length : 0;
    if (cats.size) {
      if (focus === "only" && !hits) return 0;
      s *= hits ? 1 + 0.35 * hits : 0.45;
    }
    if (isMeal(poi) && !hits) s *= 0.2; // Cafés/Restaurants nur, wenn gewünscht (oder sehr bekannt)
    return s * (1 + rand() * jitter);
  }
  // Höchstens so viele Cafés/Restaurants pro Tag
  function mealCaps(focus) { return { restaurant: focus === "only" ? 2 : 1, cafe: 2 }; }
  function fitsCaps(list, p, caps) {
    for (const c of ["restaurant", "cafe"]) if (p.cats.includes(c) && list.filter((x) => x.cats.includes(c)).length >= caps[c]) return false;
    return true;
  }
  // Restaurant zur Mittagszeit (Ziel 12:30), Café am Nachmittag (Ziel 15:30), zweites Restaurant am Abend.
  // Probiert jede Einfügestelle mit echten Uhrzeiten und nimmt die, die am nächsten am Ziel liegt.
  function placeMeals(list, settings, paceKey, iso) {
    const restaurants = list.filter((p) => p.cats.includes("restaurant"));
    const cafes = list.filter((p) => p.cats.includes("cafe") && !p.cats.includes("restaurant"));
    let out = list.filter((p) => !isMeal(p));
    const insert = (p, target, minStart) => {
      let best = null, bestD = Infinity;
      for (let i = 0; i <= out.length; i++) {
        const cand = out.slice(); cand.splice(i, 0, p);
        const st = schedule(iso || "2027-01-04", cand, settings, paceKey).items.find((x) => x.id === p.id);
        const d = Math.abs(st.start - target) + (st.start < minStart ? 600 : 0);
        if (d < bestD) { bestD = d; best = cand; }
      }
      out = best;
    };
    if (restaurants[0]) insert(restaurants[0], settings.lunch.after - 30, 11 * 60 + 30);
    cafes.forEach((c, k) => insert(c, 15 * 60 + 30 + k * 90, 14 * 60));
    restaurants.slice(1).forEach((r) => out.push(r));
    return out;
  }

  // Offener Weg: nächster Nachbar ab einem Randpunkt, danach 2-opt
  function order(stops) {
    if (stops.length < 3) return stops.slice();
    const c = { lat: avg(stops, "lat"), lon: avg(stops, "lon") };
    let first = stops.reduce((m, s) => (km(s, c) > km(m, c) ? s : m), stops[0]);
    const rest = stops.filter((s) => s !== first), path = [first];
    while (rest.length) {
      const last = path[path.length - 1];
      let bi = 0;
      rest.forEach((s, i) => { if (km(last, s) < km(last, rest[bi])) bi = i; });
      path.push(rest.splice(bi, 1)[0]);
    }
    let better = true;
    while (better) {
      better = false;
      for (let i = 0; i < path.length - 2; i++) {
        for (let j = i + 2; j < path.length - 1; j++) {
          const d0 = km(path[i], path[i + 1]) + km(path[j], path[j + 1]);
          const d1 = km(path[i], path[j]) + km(path[i + 1], path[j + 1]);
          if (d1 + 1e-9 < d0) { path.splice(i + 1, j - i, ...path.slice(i + 1, j + 1).reverse()); better = true; }
        }
      }
    }
    return path;
  }
  function avg(arr, k) { return arr.reduce((s, x) => s + x[k], 0) / arr.length; }

  // Uhrzeiten einsetzen: Fußwege, Mittagspause, Warten auf Öffnung (max. 60 Min.)
  function schedule(iso, pois, settings, paceKey) {
    const pace = settings.pace[paceKey] || settings.pace.normal;
    const items = [];
    let t = pace.start, prev = null, dist = 0, lunch = pois.some((p) => p.cats.includes("restaurant"));
    for (const p of pois) {
      let move = { min: 0, mode: "walk", walk: 0 }, d = 0;
      if (prev) { d = km(prev, p); dist += d; move = travel(d, settings.walk); }
      t += move.min;
      const iv = intervals(p, iso);
      if (iv && iv.length) {
        const next = iv.find(([a, b]) => b >= t + p.visit);
        if (next && next[0] > t && next[0] - t <= 60) t = next[0];
      }
      const start = t, end = t + p.visit;
      items.push({ type: "stop", id: p.id, poi: p, move, km: d, start, end, hours: hoursState(p, iso, start, end) });
      t = end;
      prev = p;
      if (!lunch && t >= settings.lunch.after && p !== pois[pois.length - 1]) {
        items.push({ type: "lunch", start: t, end: t + settings.lunch.minutes });
        t += settings.lunch.minutes;
        lunch = true;
      }
    }
    return { date: iso, items, end: t, km: Math.round(dist * settings.walk.detour * 10) / 10 };
  }

  // Reparatur: Orte, die zur geplanten Zeit geschlossen sind, an eine andere Stelle im Tag schieben
  function fixHours(iso, pois, settings, paceKey) {
    let best = schedule(iso, pois, settings, paceKey);
    const closed = (d) => d.items.filter((x) => x.type === "stop" && x.hours.state === "closed").length;
    let bestClosed = closed(best), list = pois.slice();
    for (let round = 0; round < 2 && bestClosed > 0; round++) {
      for (let i = 0; i < list.length; i++) {
        if (isMeal(list[i])) continue; // Essen bleibt zur Essenszeit
        for (let j = 0; j < list.length; j++) {
          if (i === j) continue;
          const cand = list.slice(), [m] = cand.splice(i, 1);
          cand.splice(j, 0, m);
          const d = schedule(iso, cand, settings, paceKey), c = closed(d);
          if (c < bestClosed || (c === bestClosed && c > 0 && d.km < best.km)) { best = d; bestClosed = c; list = cand; }
        }
      }
    }
    return best;
  }

  const cost = (p) => p.visit + 12; // Besuch + durchschnittlicher Weg
  function dayCap(settings, paceKey) {
    const pace = settings.pace[paceKey] || settings.pace.normal;
    return pace.minutes - (pace.minutes > 300 ? settings.lunch.minutes : 0);
  }

  /* Hauptfunktion.
     opts = { from, to, interests:[], pace, seed, exclude:[] }
     settings = site.json + { interests: interests.json.interests } */
  function plan(city, opts, settings) {
    const days = dateRange(opts.from, opts.to, settings.maxDays || 7);
    const rand = rng(opts.seed);
    const cats = interestCats(opts.interests || [], settings.interests);
    const exclude = new Set(opts.exclude || []);
    const cap = dayCap(settings, opts.pace);
    const jitter = opts.seed > 1 ? 0.6 : 0.15;

    const focus = opts.focus === "only" && cats.size ? "only" : "mix";
    const caps = mealCaps(focus);
    const ranked = city.pois.filter((p) => !exclude.has(p.id))
      .map((p) => ({ p, s: baseScore(p, cats, rand, jitter, focus) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s);

    // 1. Auswahl: so viele Orte, wie Zeit da ist (mit Puffer für Umwege)
    const budget = days.length * cap * 1.05;
    const pick = [];
    let used = 0;
    for (const r of ranked) {
      if (used + cost(r.p) > budget) continue;
      pick.push(r);
      used += cost(r.p);
    }

    // 2. Auf Tage verteilen: Schwerpunkte = beliebte Orte, die weit genug auseinander liegen
    const k = Math.min(days.length, Math.max(1, pick.length));
    let centers = [];
    for (const minGap of [2.2, 1.2, 0]) {
      for (const r of pick) {
        if (centers.length >= k) break;
        if (centers.every((c) => c !== r.p && km(c, r.p) >= minGap)) centers.push(r.p);
      }
    }
    if (!centers.length && city.center) centers = [{ lat: city.center[0], lon: city.center[1] }];
    centers = centers.map((c) => ({ lat: c.lat, lon: c.lon }));

    let buckets = [];
    for (let iter = 0; iter < 5; iter++) {
      buckets = days.map(() => ({ list: [], load: 0 }));
      for (const r of pick) {
        const near = days.map((iso, i) => ({ i, d: centers[i] ? km(centers[i], r.p) : 0 })).sort((a, b) => a.d - b.d);
        const choice = near.find(({ i, d }) => d <= near[0].d + RADIUS && d <= RADIUS * 1.6 && openThatDay(r.p, days[i]) && buckets[i].load + cost(r.p) <= cap && fitsCaps(buckets[i].list, r.p, caps));
        if (!choice) continue;
        buckets[choice.i].list.push(r.p);
        buckets[choice.i].load += cost(r.p);
      }
      centers = buckets.map((b, i) => (b.list.length ? { lat: avg(b.list, "lat"), lon: avg(b.list, "lon") } : centers[i]));
    }

    // 3. Auffüllen: Tage mit freier Zeit bekommen weitere Orte aus ihrer Nähe
    const taken = new Set(buckets.flatMap((b) => b.list.map((p) => p.id)));
    for (const radius of [RADIUS, RADIUS * 1.5]) buckets.forEach((b, i) => {
      const c = centers[i];
      if (!c || (radius > RADIUS && b.load > cap * 0.7)) return;
      ranked.filter((r) => !taken.has(r.p.id) && openThatDay(r.p, days[i]) && km(c, r.p) <= radius)
        .sort((x, y) => y.s / (1 + km(c, y.p)) - x.s / (1 + km(c, x.p)))
        .forEach((r) => {
          if (b.load + cost(r.p) > cap || !fitsCaps(b.list, r.p, caps)) return;
          b.list.push(r.p); b.load += cost(r.p); taken.add(r.p.id);
        });
    });

    // 4. Essens-Slots: wer Restaurants/Cafés gewählt hat, bekommt pro Tag eins in der Nähe (ersetzt die Mittagspause)
    const wants = { restaurant: cats.has("restaurant"), cafe: cats.has("cafe") };
    buckets.forEach((b, i) => {
      const c = centers[i];
      if (!c) return;
      for (const kind of ["restaurant", "cafe"]) {
        if (!wants[kind] || b.list.some((p) => p.cats.includes(kind))) continue;
        const r = ranked.filter((x) => x.p.cats.includes(kind) && !taken.has(x.p.id) && openThatDay(x.p, days[i]) && km(c, x.p) <= RADIUS * 1.5)
          .sort((x, y) => y.s / (1 + km(c, y.p)) - x.s / (1 + km(c, x.p)))[0];
        if (!r) continue;
        b.list.push(r.p); taken.add(r.p.id); b.load += kind === "cafe" ? cost(r.p) : 0;
        // Zu voll? Schwächste Sehenswürdigkeit weglassen
        while (b.load > cap + 20) {
          const weakest = b.list.filter((p) => !isMeal(p)).sort((x, y) => x.pop - y.pop)[0];
          if (!weakest) break;
          b.list.splice(b.list.indexOf(weakest), 1); b.load -= cost(weakest); taken.delete(weakest.id);
        }
      }
    });

    return days.map((iso, i) => fixHours(iso, placeMeals(eveningLast(order(buckets[i].list)), settings, opts.pace, iso), settings, opts.pace));
  }
  // Ausgeh-Orte ans Tagesende
  const eveningLast = (list) => list.filter((p) => !p.cats.includes("nightlife")).concat(list.filter((p) => p.cats.includes("nightlife")));
  const RADIUS = 2.5; // km: so weit darf ein Ort vom Tages-Schwerpunkt entfernt sein

  // Plan aus gespeicherten IDs wiederherstellen (Teilen-Link nach Änderungen)
  function fromIds(city, opts, settings, idsPerDay) {
    const byId = new Map(city.pois.map((p) => [p.id, p]));
    const days = dateRange(opts.from, opts.to, settings.maxDays || 7);
    return days.map((iso, i) => schedule(iso, (idsPerDay[i] || []).map((id) => byId.get(id)).filter(Boolean), settings, opts.pace));
  }

  const idsOf = (day) => day.items.filter((x) => x.type === "stop").map((x) => x.id);
  const allIds = (days) => new Set(days.flatMap(idsOf));

  // Einen Ort durch den besten unbenutzten Ort in der Nähe ersetzen
  function replace(city, days, dayIndex, id, opts, settings) {
    const day = days[dayIndex], ids = idsOf(day), pos = ids.indexOf(id);
    if (pos < 0) return null;
    const used = allIds(days), old = city.pois.find((p) => p.id === id);
    const cats = interestCats(opts.interests || [], settings.interests);
    const rand = rng((opts.seed || 1) + used.size * 7 + pos);
    const excluded = new Set(opts.exclude || []);
    const focus = opts.focus === "only" && cats.size ? "only" : "mix";
    const kind = ["restaurant", "cafe"].find((c) => old.cats.includes(c));
    let best = null, bestS = -1;
    for (const p of city.pois) {
      if (used.has(p.id) || excluded.has(p.id) || !openThatDay(p, day.date)) continue;
      if (p.visit > old.visit + 45) continue;
      if (kind ? !p.cats.includes(kind) : isMeal(p)) continue; // Restaurant ↔ Restaurant, Sehenswürdigkeit ↔ Sehenswürdigkeit
      const s = baseScore(p, cats, rand, 0.3, focus) / (1 + km(old, p) * 0.8);
      if (s <= 0) continue;
      if (s > bestS) { bestS = s; best = p; }
    }
    if (!best) return null;
    ids[pos] = best.id;
    return fromIds(city, opts, settings, days.map((d, i) => (i === dayIndex ? ids : idsOf(d))))[dayIndex];
  }

  function remove(city, days, dayIndex, id, opts, settings) {
    const ids = idsOf(days[dayIndex]).filter((x) => x !== id);
    return fromIds(city, opts, settings, days.map((d, i) => (i === dayIndex ? ids : idsOf(d))))[dayIndex];
  }

  // Einen Tag neu planen: andere Orte rund um denselben Schwerpunkt
  function redoDay(city, days, dayIndex, opts, settings, seed) {
    const day = days[dayIndex], current = idsOf(day);
    const others = new Set(days.filter((_, i) => i !== dayIndex).flatMap(idsOf));
    const byId = new Map(city.pois.map((p) => [p.id, p]));
    const cur = current.map((id) => byId.get(id)).filter(Boolean);
    const c = cur.length ? { lat: avg(cur, "lat"), lon: avg(cur, "lon") } : { lat: city.center[0], lon: city.center[1] };
    const cats = interestCats(opts.interests || [], settings.interests);
    const rand = rng(seed);
    const excluded = new Set(opts.exclude || []);
    const cap = dayCap(settings, opts.pace);
    const focus = opts.focus === "only" && cats.size ? "only" : "mix";
    const caps = mealCaps(focus);
    const ranked = city.pois
      .filter((p) => !others.has(p.id) && !excluded.has(p.id) && openThatDay(p, day.date) && km(c, p) <= RADIUS * 2)
      .map((p) => ({ p, s: (baseScore(p, cats, rand, 0.9, focus) * (current.includes(p.id) ? 0.55 : 1)) / (1 + km(c, p) * 0.35) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s);
    const list = [];
    let load = 0;
    for (const r of ranked) { if (load + cost(r.p) <= cap && fitsCaps(list, r.p, caps)) { list.push(r.p); load += cost(r.p); } }
    return fixHours(day.date, placeMeals(eveningLast(order(list)), settings, opts.pace, day.date), settings, opts.pace);
  }

  function mapsUrl(day) {
    const s = day.items.filter((x) => x.type === "stop").map((x) => `${x.poi.lat},${x.poi.lon}`);
    if (!s.length) return null;
    const u = new URL("https://www.google.com/maps/dir/");
    u.searchParams.set("api", "1");
    u.searchParams.set("origin", s[0]);
    u.searchParams.set("destination", s[s.length - 1]);
    if (s.length > 2) u.searchParams.set("waypoints", s.slice(1, -1).slice(0, 9).join("|"));
    u.searchParams.set("travelmode", "walking");
    return u.toString();
  }

  const api = { plan, fromIds, replace, remove, redoDay, mapsUrl, idsOf, dateRange, km, schedule, order };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Planner = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
