/* Retova – rendert Startseite und Planseite. Inhalte aus content/*.json, Algorithmus in planner.js. */
(async function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const get = (p) => fetch(p, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* privat-Modus */ } },
  };

  // Strich-Icons für die Interessen (24×24, currentColor)
  const ICONS = {
    museum: '<path d="M3 10 12 4l9 6M5 10v8m4-8v8m6-8v8m4-8v8M3 20h18"/>',
    column: '<path d="M6 4h12M7 4v16m10-16v16M5 20h14M10 8v8m4-8v8"/>',
    cup: '<path d="M4 9h12v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Zm12 1h2a2 2 0 0 1 0 4h-2M8 3v3m4-3v3"/>',
    fork: '<path d="M7 3v7a2 2 0 0 0 4 0V3M9 3v18M17 3c-2 2-2 6 0 8v10"/>',
    basket: '<path d="M4 10h16l-2 10H6L4 10Zm4 0 3-6m5 6-3-6M9 14v3m6-3v3"/>',
    leaf: '<path d="M5 19C5 10 10 5 20 4c-1 10-6 15-15 15Zm0 0 8-8"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    map: '<path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2V6Zm6-2v14m6-12v14"/>',
    dome: '<path d="M5 20v-6a7 7 0 0 1 14 0v6M3 20h18M12 7V3m-2 2h4"/>',
  };
  const icon = (n) => (ICONS[n] ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>` : "");

  const [site, ui, langs, interestData, index] = await Promise.all([
    get("content/site.json"), get("content/ui.json"), get("content/languages.json"),
    get("content/interests.json"), get("content/cities/index.json"),
  ]);
  const settings = Object.assign({}, site, { interests: interestData.interests });
  const params = new URLSearchParams(location.search);
  const codes = langs.languages.map((l) => l.code);
  const PAGE = document.body.dataset.page;
  const ready = index.cities.filter((c) => c.ready);
  const featured = () => { const f = index.cities.filter((c) => c.featured && c.ready); return f.length ? f : ready.slice(0, 11); };

  // Sprache: ?lang= → gespeicherte Wahl → Gerät → Standard
  function pickLang() {
    const q = params.get("lang");
    if (codes.includes(q)) { store.set("rv_lang", q); return q; }
    const s = store.get("rv_lang");
    if (codes.includes(s)) return s;
    const dev = (navigator.languages || [navigator.language || ""]).map((x) => String(x).slice(0, 2).toLowerCase()).find((x) => codes.includes(x));
    return dev || langs.default;
  }
  let L = pickLang();
  const chain = () => [L, ...langs.fallback, langs.default];
  function T(key, vars) {
    let s = "";
    for (const c of chain()) { if (ui[c] && ui[c][key] != null) { s = ui[c][key]; break; } }
    if (typeof s !== "string") return s;
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : k === "brand" ? site.brand : ""));
  }
  const loc = (o) => { if (!o) return ""; for (const c of chain()) if (o[c]) return o[c]; return Object.values(o)[0] || ""; };
  const locale = () => (langs.languages.find((l) => l.code === L) || {}).locale || L;
  const nf = (n) => new Intl.NumberFormat(locale()).format(n);
  const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const fmtDay = (iso, opt) => new Intl.DateTimeFormat(locale(), Object.assign({ weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }, opt)).format(new Date(iso + "T12:00:00Z"));
  const catName = (c) => (T("cat") || {})[c] || c;
  const lineColor = (i) => `c${(i % 7) + 1}`; // CSS-Klasse (CSP: keine style-Attribute)
  const isoPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const credit = (img) => img ? `<a href="${esc(img.page)}" rel="noopener" target="_blank">${esc(T("photoBy", { by: img.by, lic: img.lic }))}</a>` : "";
  const imgTag = (img, alt, cls, eager) => img ? `<img class="${cls || ""}" src="${esc(img.src)}" alt="${esc(alt)}" width="${img.w || 800}" height="${img.h || 600}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer">` : "";

  function toast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  // Städte nach Ländern gruppieren (Ländernamen vom Browser, in der gewählten Sprache)
  function byCountry(list) {
    let dn = null;
    try { dn = new Intl.DisplayNames([locale()], { type: "region" }); } catch (e) { /* alter Browser */ }
    const groups = {};
    list.forEach((c) => (groups[c.country] = groups[c.country] || []).push(c));
    return Object.entries(groups).map(([cc, cs]) => ({ cc, name: dn ? dn.of(cc) : cc, cities: cs.sort((a, b) => loc(a.name).localeCompare(loc(b.name), locale())) }))
      .sort((a, b) => a.name.localeCompare(b.name, locale()));
  }

  function planHref(slug, extra) {
    const q = new URLSearchParams(Object.assign({ city: slug, from: isoPlus(14), to: isoPlus(16), pace: "normal", lang: L }, extra || {}));
    return "plan.html?" + q.toString();
  }

  function applyStatic() {
    document.documentElement.lang = L;
    $$("[data-t]").forEach((el) => { const v = T(el.dataset.t); if (typeof v === "string" && v) el.textContent = v; });
    $$("[data-brand-name]").forEach((el) => (el.textContent = site.brand));
    const fc = $("#foot-cities");
    if (fc) fc.innerHTML = featured().map((c) => `<li><a href="${planHref(c.slug)}">${esc(loc(c.name))}</a></li>`).join("");
    const sel = $("#lang");
    if (sel && !sel.options.length) {
      langs.languages.forEach((l) => sel.add(new Option(l.name, l.code)));
      sel.addEventListener("change", () => {
        L = sel.value;
        store.set("rv_lang", L);
        const u = new URL(location.href);
        u.searchParams.set("lang", L);
        history.replaceState(null, "", u);
        render();
      });
    }
    if (sel) sel.value = L;
  }

  // Eine Tagesroute als Linie zeichnen. full=false → kompakt (Beispiel im Startbild)
  function lineHtml(day, color, full) {
    const out = [];
    let n = 0;
    day.items.forEach((x, idx) => {
      if (x.type === "lunch") {
        out.push(`<li class="pause"><span class="time">${hm(x.start)}</span><span class="dot"></span><div class="body"><p class="name">${esc(T("planLunch"))}</p>${full ? `<p class="meta">${esc(T("planLunchText"))}</p>` : ""}</div></li>`);
        return;
      }
      if (idx > 0 && x.move.min > 0) {
        const tr = x.move.mode === "transit";
        out.push(`<li class="walk${tr ? " transit" : ""}"><span></span><span></span><div class="body">${esc(T(tr ? "planTransit" : "planWalk", { min: x.move.walk }))}</div></li>`);
      }
      n++;
      const p = x.poi;
      const cats = p.cats.filter((c) => c !== "food" || !p.cats.includes("restaurant")).slice(0, 2).map(catName).join(", ");
      let hours = "";
      if (full) {
        if (x.hours.state === "open") hours = `<span class="hours open">${esc(T("planHoursOpen", { from: hm(x.hours.from), to: hm(x.hours.to) }))}</span>`;
        else if (x.hours.state === "closed") hours = `<span class="hours closed">${esc(T("planHoursClosed"))}</span>`;
        else hours = `<span class="hours">${esc(T("planHoursUnknown"))}</span>`;
      }
      const actions = full ? `<div class="actions"><button class="act" type="button" data-act="replace" data-id="${esc(p.id)}">${esc(T("planReplace"))}</button><button class="act" type="button" data-act="remove" data-id="${esc(p.id)}">${esc(T("planRemove"))}</button></div>` : "";
      const photo = full && p.img ? `<figure class="thumb">${imgTag(p.img, loc(p.name))}<figcaption class="credit">${credit(p.img)}</figcaption></figure>` : "";
      out.push(`<li><span class="time">${hm(x.start)}</span><span class="dot"><span>${n}</span></span><div class="body${photo ? " has-img" : ""}"><div class="txt"><p class="name">${esc(loc(p.name))}</p><p class="meta">${esc(T("planVisit", { min: p.visit }))}, ${esc(cats)}</p>${full && p.desc ? `<p class="desc">${esc(loc(p.desc))}</p>` : ""}${hours}${actions}</div>${photo}</div></li>`);
    });
    return `<ol class="line ${color}${full ? "" : " draw"}">${out.join("")}</ol>`;
  }

  // Vereinfachte Karte: Stationen nach Koordinaten, verbunden in Tagesfarbe
  function mapSvg(day, color) {
    const st = day.items.filter((x) => x.type === "stop").map((x) => x.poi);
    if (st.length < 2) return "";
    const lat0 = st.reduce((s, p) => s + p.lat, 0) / st.length, k = Math.cos((lat0 * Math.PI) / 180);
    const xs = st.map((p) => p.lon * k), ys = st.map((p) => -p.lat);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const W = 300, pad = 24, span = Math.max(maxX - minX, maxY - minY, 0.002);
    const H = Math.round(Math.max(170, Math.min(300, ((maxY - minY) / span) * (W - 2 * pad) + 2 * pad)));
    const sc = Math.min((W - 2 * pad) / Math.max(maxX - minX, 1e-6), (H - 2 * pad) / Math.max(maxY - minY, 1e-6));
    const ox = (W - (maxX - minX) * sc) / 2, oy = (H - (maxY - minY) * sc) / 2;
    const pts = st.map((p, i) => [Math.round(ox + (xs[i] - minX) * sc), Math.round(oy + (ys[i] - minY) * sc)]);
    return `<svg class="map ${color}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T("planMapTitle"))}"><rect x="0" y="0" width="${W}" height="${H}" rx="10" class="map-bg"/><polyline points="${pts.map((q) => q.join(",")).join(" ")}" class="map-line"/>${pts.map((q, i) => `<g><circle cx="${q[0]}" cy="${q[1]}" r="11" class="map-dot"/><text x="${q[0]}" y="${q[1] + 4}" text-anchor="middle" class="map-num">${i + 1}</text></g>`).join("")}</svg>`;
  }

  // ---------- Startseite ----------
  let demoCity = null;
  function interestHint() {
    const n = $$("#interests .chip[aria-pressed=true]").length;
    const only = ($('input[name="focus"]:checked') || {}).value === "only";
    $("#focus-hint").textContent = T(!n ? "focusHintNone" : only ? "focusHintOnly" : "focusHintMix");
  }

  async function renderHome() {
    document.title = T("metaTitle");
    const md = $('meta[name="description"]');
    if (md) md.content = T("metaDesc");

    const citySel = $("#city");
    const keepCity = citySel.value || params.get("city") || "";
    citySel.innerHTML = "";
    citySel.add(new Option(T("fieldCityPick"), ""));
    byCountry(index.cities).forEach((g) => {
      const og = document.createElement("optgroup");
      og.label = g.name;
      g.cities.forEach((c) => {
        const o = new Option(c.ready ? loc(c.name) : `${loc(c.name)} (${T("citiesSoon")})`, c.slug);
        o.disabled = !c.ready;
        og.appendChild(o);
      });
      citySel.appendChild(og);
    });
    citySel.value = ready.some((c) => c.slug === keepCity) ? keepCity : "";

    const from = $("#from"), to = $("#to");
    const today = new Date().toISOString().slice(0, 10);
    from.min = today; to.min = today;
    if (!from.value) from.value = params.get("from") || isoPlus(14);
    if (!to.value) to.value = params.get("to") || isoPlus(16);

    const box = $("#interests");
    const chosen = new Set($$("button[aria-pressed=true]", box).map((b) => b.dataset.id).concat(renderHome.done ? [] : (params.get("i") || "").split(",").filter(Boolean)));
    box.innerHTML = interestData.interests.map((i, k) => `<button type="button" class="chip k${(k % 4) + 1}" data-id="${i.id}" aria-pressed="${chosen.has(i.id)}">${icon(i.icon)}<span>${esc(loc(i.name))}</span></button>`).join("");
    if (!renderHome.done) {
      const pace = params.get("pace");
      if (pace && $(`#pace-${pace}`)) { $(`#pace-${pace}`).checked = true; $(".more").open = true; }
      if (params.get("f") === "only") { $("#focus-only").checked = true; $(".more").open = true; }
    }
    interestHint();

    // Vertrauensleiste: echte Zahlen
    const places = ready.reduce((sum, c) => sum + (c.count || 0), 0);
    $("#trust4").textContent = T("trust4Title", { n: nf(places), c: nf(ready.length) });

    // Wie reist du? – je Interesse ein echtes Foto aus den Daten
    const show = index.showcase || {};
    $("#tiles").innerHTML = interestData.interests.filter((i) => show[i.id]).map((i, k) => {
      const s = show[i.id], c = index.cities.find((x) => x.slug === s.city);
      return `<li class="k${(k % 4) + 1}"><a class="tile" href="${planHref(s.city, { i: i.id })}"><span class="media">${imgTag(s.img, loc(s.name))}</span><span class="tile-cap"><span class="tile-ico">${icon(i.icon)}</span><span><strong>${esc(loc(i.name))}</strong><small>${esc(loc(s.name))}, ${esc(T("tileIn", { city: loc(c && c.name) }).replace(/^in /, ""))}</small></span></span></a><p class="credit">${credit(s.img)}</p></li>`;
    }).join("");

    // Städte als Fotokarten
    $("#all-cities").innerHTML = index.cities.length > featured().length ? `<h3>${esc(T("allCitiesTitle", { n: nf(index.cities.length) }))}</h3><div class="country-groups">${byCountry(index.cities).map((g) => `<div class="cg"><h4>${esc(g.name)}</h4><p>${g.cities.map((c) => c.ready ? `<a href="${planHref(c.slug)}">${esc(loc(c.name))}</a>` : `<span>${esc(loc(c.name))}</span>`).join("")}</p></div>`).join("")}</div>` : "";
    $("#city-grid").innerHTML = featured().slice(0, 9).map((c, k) => {
      const media = c.img ? imgTag(c.img, loc(c.name)) : `<span class="ph" aria-hidden="true"></span>`;
      const inner = `<span class="media">${media}</span><span class="cap"><span class="cname">${esc(loc(c.name))}</span><small>${esc(c.ready ? T("citiesPlaces", { n: nf(c.count || 0) }) : T("citiesSoon"))}</small></span>${c.ready ? `<span class="pill">${esc(T("cityCta"))}</span>` : ""}`;
      return c.ready ? `<li class="${k === 0 ? "big" : ""}"><a class="city-card" href="${planHref(c.slug)}">${inner}</a>${c.img ? `<p class="credit">${credit(c.img)}</p>` : ""}</li>` : `<li><div class="city-card soon">${inner}</div></li>`;
    }).join("");

    $("#faq-list").innerHTML = (T("faq") || []).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("");

    if (!renderHome.done) {
      from.addEventListener("change", () => { if (to.value < from.value) to.value = from.value; to.min = from.value; });
      box.addEventListener("click", (e) => {
        const b = e.target.closest(".chip");
        if (!b) return;
        b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true");
        interestHint();
      });
      $$('input[name="focus"]').forEach((r) => r.addEventListener("change", interestHint));
      $("#planner").addEventListener("submit", (e) => {
        e.preventDefault();
        const err = $("#form-error");
        err.textContent = "";
        if (!citySel.value) { err.textContent = T("errCity"); citySel.focus(); return; }
        if (!from.value || !to.value || to.value < from.value) { err.textContent = T("errDates"); to.focus(); return; }
        const n = Planner.dateRange(from.value, to.value, 99).length;
        if (n > site.maxDays) { err.textContent = T("errMaxDays", { n: site.maxDays }); to.focus(); return; }
        const q = new URLSearchParams({ city: citySel.value, from: from.value, to: to.value, pace: ($('input[name="pace"]:checked') || {}).value || "normal", lang: L });
        const ints = $$(".chip[aria-pressed=true]", box).map((b) => b.dataset.id);
        if (ints.length) q.set("i", ints.join(","));
        if (ints.length && ($('input[name="focus"]:checked') || {}).value === "only") q.set("f", "only");
        location.href = "plan.html?" + q.toString();
      });
      renderHome.done = true;
    }

    // Startbild: großes Stadtfoto (wechselt täglich) + Handy mit echtem Beispieltag
    try {
      const pool = (site.heroCities || []).map((slug) => ready.find((c) => c.slug === slug && c.img)).filter(Boolean);
      const dayNo = Math.floor(Date.now() / 864e5);
      const hero = pool.length ? pool[dayNo % pool.length] : ready.find((c) => c.img);
      if (hero && hero.img) {
        const im = $("#hero-img");
        im.referrerPolicy = "no-referrer";
        im.src = hero.img.src;
        im.alt = loc(hero.name);
        im.hidden = false;
        $("#hero-place").textContent = hero.img.caption ? `${loc(hero.img.caption)}, ${loc(hero.name)}` : loc(hero.name);
        $("#hero-credit").innerHTML = credit(hero.img);
        if (!$("#city").value && !params.get("city")) $("#city").value = hero.slug; // Stadt aus dem Titelbild vorauswählen
      }
      const first = hero || ready[0];
      if (first) {
        $("#sample-link").href = planHref(first.slug);
        demoCity = demoCity && demoCity.slug === first.slug ? demoCity : await get(`content/cities/${first.slug}.json`);
        const iso = isoPlus(14);
        const [day] = Planner.plan(demoCity, { from: iso, to: iso, interests: [], pace: "normal", seed: 1 }, settings);
        const stops = day.items.filter((x) => x.type === "stop");
        $("#phone-title").textContent = loc(first.name);
        $("#phone-sub").textContent = T("phoneSub", { date: fmtDay(iso), n: stops.length });
        $("#phone-list").innerHTML = stops.slice(0, 5).map((x) => `<li>${x.poi.img ? imgTag(x.poi.img, "") : '<span class="noimg"></span>'}<div><b class="num">${hm(x.start)}</b><span>${esc(loc(x.poi.name))}</span><small>${esc(T("planVisit", { min: x.poi.visit }))}, ${esc(catName(x.poi.cats[0]))}</small></div></li>`).join("");
        $("#float-route").textContent = T("floatRoute", { n: stops.length, km: String(day.km).replace(".", L === "en" ? "." : ",") });
      }
    } catch (e) { console.warn(e); }
  }

  // ---------- Planseite ----------
  const S = { city: null, meta: null, opts: null, days: [], active: 0 };

  function syncUrl() {
    const u = new URL(location.href);
    u.searchParams.set("seed", S.opts.seed);
    u.searchParams.set("d", S.days.map((d) => Planner.idsOf(d).join(",")).join("|"));
    u.searchParams.set("lang", L);
    history.replaceState(null, "", u);
  }

  async function initPlan() {
    const slug = params.get("city") || "";
    const meta = index.cities.find((c) => c.slug === slug);
    const from = params.get("from"), to = params.get("to");
    const okDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
    if (!meta || !okDate(from) || !okDate(to) || to < from) { location.replace("./"); return false; }
    S.meta = meta;
    S.opts = {
      from, to,
      interests: (params.get("i") || "").split(",").filter((x) => interestData.interests.some((i) => i.id === x)),
      focus: params.get("f") === "only" ? "only" : "mix",
      pace: ["relaxed", "normal", "packed"].includes(params.get("pace")) ? params.get("pace") : "normal",
      seed: Math.max(1, parseInt(params.get("seed"), 10) || 1),
    };
    if (!meta.ready) return true;
    S.city = await get(`content/cities/${slug}.json`);
    const d = params.get("d");
    S.days = d ? Planner.fromIds(S.city, S.opts, settings, d.split("|").map((x) => x.split(",").filter(Boolean)))
      : Planner.plan(S.city, S.opts, settings);
    bindPlan();
    return true;
  }

  function renderPlan() {
    const o = S.opts, name = loc((S.city || S.meta).name);
    const n = Planner.dateRange(o.from, o.to, site.maxDays).length;
    const title = n === 1 ? T("planTitleOne", { city: name }) : T("planTitle", { city: name, days: n });
    $("#plan-title").textContent = title;
    document.title = `${title} – ${site.brand}`;
    const range = o.from === o.to ? fmtDay(o.from, { year: "numeric" }) : `${fmtDay(o.from)} – ${fmtDay(o.to, { year: "numeric" })}`;
    const ints = o.interests.map((id) => loc((interestData.interests.find((i) => i.id === id) || {}).name)).filter(Boolean);
    const paceName = T({ relaxed: "paceRelaxed", normal: "paceNormal", packed: "pacePacked" }[o.pace]);
    $("#plan-sub").textContent = [range, paceName, ...(ints.length && o.focus === "only" ? [T("focusOnly")] : []), ...ints].join(", ");
    const back = new URLSearchParams({ city: params.get("city"), from: o.from, to: o.to, pace: o.pace, lang: L });
    if (o.interests.length) back.set("i", o.interests.join(","));
    if (o.focus === "only") back.set("f", "only");
    $("#back").href = "./?" + back.toString();
    $("#edit").href = "./?" + back.toString() + "#planner";

    if (S.meta.img) {
      $("#plan-img").src = S.meta.img.src;
      $("#plan-img").alt = name;
      $("#plan-credit").innerHTML = credit(S.meta.img);
      $("#plan-photo").hidden = false;
    }

    const notice = $("#notice");
    if (!S.city) {
      notice.hidden = false; notice.textContent = T("planNotReady");
      $("#days").innerHTML = ""; $("#day-panel").innerHTML = ""; $("#side").innerHTML = "";
      $(".plan-tools").hidden = true;
      return;
    }
    notice.hidden = !S.city.demo;
    if (S.city.demo) notice.textContent = T("planDemo");

    $("#days").innerHTML = S.days.map((d, i) => `<button class="day-tab ${lineColor(i)}" role="tab" id="tab-${i}" aria-controls="day-panel" aria-selected="${i === S.active}" tabindex="${i === S.active ? 0 : -1}" data-day="${i}"><span class="badge">${i + 1}</span>${esc(T("planDay", { n: i + 1 }))} <small>${esc(fmtDay(d.date))}</small></button>`).join("");
    renderDay();
  }

  function renderDay() {
    const i = S.active, day = S.days[i];
    const panel = $("#day-panel");
    panel.setAttribute("aria-labelledby", `tab-${i}`);
    const stops = day.items.filter((x) => x.type === "stop");
    const maps = Planner.mapsUrl(day);
    const empty = S.opts.focus === "only" ? T("planEmptyOnly") : T("planEmpty");
    panel.innerHTML = `<h2>${esc(T("planDay", { n: i + 1 }))} – ${esc(fmtDay(day.date, { weekday: "long", month: "long" }))}</h2>
      ${stops.length ? lineHtml(day, lineColor(i), true) : `<p class="empty">${esc(empty)}</p>`}
      <div class="day-foot">
        <span class="sum num">${stops.length ? esc(T("planEnd", { time: hm(day.end), km: String(day.km).replace(".", L === "en" ? "." : ",") })) : ""}</span>
        <span class="foot-actions">
          ${maps ? `<a class="btn btn-line btn-small" href="${esc(maps)}" target="_blank" rel="noopener">${esc(T("planMaps"))}</a>` : ""}
          <button class="btn btn-line btn-small" type="button" data-act="redo">${esc(T("planDayRedo"))}</button>
        </span>
      </div>`;
    renderSide();
  }

  function renderSide() {
    const day = S.days[S.active], color = lineColor(S.active);
    const map = mapSvg(day, color);
    let html = map ? `<div class="map-card"><h3>${esc(T("planMapTitle"))}</h3>${map}<p class="small">${esc(T("planMapNote"))}</p></div>` : "";
    const p = site.partner || {};
    const country = S.city.country;
    if (p.enabled && p.url && (p.countries || []).includes(country)) {
      const n = S.days.length;
      const url = p.url.replace("{country}", encodeURIComponent(country)).replace("{days}", n).replace("{city}", encodeURIComponent(S.city.slug));
      const pr = (p.priceFrom || {})[country];
      const price = pr ? new Intl.NumberFormat(locale(), { style: "currency", currency: pr.currency }).format(pr.amount) : "";
      html += `<div class="ad" aria-label="${esc(T("adLabel"))}">
        <span class="tag">${esc(T("adLabel"))}</span>
        <h3>${esc(T("adTitle", { days: n }))}</h3>
        <p>${esc(T("adText"))}</p>
        ${price ? `<p class="price num">${esc(T("adPrice", { price }))}</p>` : ""}
        <a class="btn btn-main" href="${esc(url)}" target="_blank" rel="sponsored noopener">${esc(T("adCta"))}</a>
      </div>`;
    }
    $("#side").innerHTML = html;
  }

  function bindPlan() {
    $("#days").addEventListener("click", (e) => {
      const b = e.target.closest(".day-tab");
      if (!b) return;
      S.active = +b.dataset.day;
      renderPlan();
      $(`#tab-${S.active}`).focus();
    });
    $("#days").addEventListener("keydown", (e) => {
      if (!["ArrowRight", "ArrowLeft"].includes(e.key)) return;
      S.active = (S.active + (e.key === "ArrowRight" ? 1 : -1) + S.days.length) % S.days.length;
      renderPlan();
      $(`#tab-${S.active}`).focus();
    });
    $("#day-panel").addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const act = b.dataset.act, i = S.active;
      let next = null;
      if (act === "replace") {
        next = Planner.replace(S.city, S.days, i, b.dataset.id, S.opts, settings);
        if (!next) { toast(T("planNoReplace")); return; }
      } else if (act === "remove") next = Planner.remove(S.city, S.days, i, b.dataset.id, S.opts, settings);
      else if (act === "redo") next = Planner.redoDay(S.city, S.days, i, S.opts, settings, (Date.now() % 1e9) + i);
      if (!next) return;
      S.days[i] = next;
      syncUrl();
      renderDay();
    });
    $("#shuffle").addEventListener("click", () => {
      S.opts.seed = 2 + Math.floor(Math.random() * 1e6);
      S.days = Planner.plan(S.city, S.opts, settings);
      S.active = 0;
      syncUrl();
      renderPlan();
    });
    $("#share").addEventListener("click", async () => {
      syncUrl();
      try { await navigator.clipboard.writeText(location.href); toast(T("planCopied")); }
      catch (e) { prompt(T("planShare"), location.href); }
    });
  }

  async function render() {
    applyStatic();
    if (PAGE === "home") await renderHome();
    if (PAGE === "plan") renderPlan();
  }

  if (PAGE === "plan" && !(await initPlan())) return;
  await render();
})().catch((e) => console.error(e));
