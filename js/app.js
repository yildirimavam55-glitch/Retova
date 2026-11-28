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

  const [site, ui, langs, interestData, index] = await Promise.all([
    get("content/site.json"), get("content/ui.json"), get("content/languages.json"),
    get("content/interests.json"), get("content/cities/index.json"),
  ]);
  const settings = Object.assign({}, site, { interests: interestData.interests });
  const params = new URLSearchParams(location.search);
  const codes = langs.languages.map((l) => l.code);
  const PAGE = document.body.dataset.page;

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
  const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const fmtDay = (iso, opt) => new Intl.DateTimeFormat(locale(), Object.assign({ weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }, opt)).format(new Date(iso + "T12:00:00Z"));
  const catName = (c) => (T("cat") || {})[c] || c;
  const lineColor = (i) => `c${(i % 7) + 1}`; // CSS-Klasse mit der Linienfarbe (CSP: keine style-Attribute)

  function toast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function applyStatic() {
    document.documentElement.lang = L;
    $$("[data-t]").forEach((el) => { const v = T(el.dataset.t); if (typeof v === "string" && v) el.textContent = v; });
    $$("[data-brand-name]").forEach((el) => (el.textContent = site.brand));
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
        day.items.forEach((x, idx) => {
      if (x.type === "lunch") {
        out.push(`<li class="pause"><span class="time">${hm(x.start)}</span><span class="dot"></span><div class="body"><p class="name">${esc(T("planLunch"))}</p>${full ? `<p class="meta">${esc(T("planLunchText"))}</p>` : ""}</div></li>`);
        return;
      }
      if (idx > 0 && x.move.min > 0) {
        const tr = x.move.mode === "transit";
        out.push(`<li class="walk${tr ? " transit" : ""}"><span></span><span></span><div class="body">${esc(T(tr ? "planTransit" : "planWalk", { min: x.move.walk }))}</div></li>`);
      }
      const p = x.poi;
      const cats = p.cats.slice(0, 2).map(catName).join(", ");
      let hours = "";
      if (full) {
        if (x.hours.state === "open") hours = `<span class="hours open">${esc(T("planHoursOpen", { from: hm(x.hours.from), to: hm(x.hours.to) }))}</span>`;
        else if (x.hours.state === "closed") hours = `<span class="hours closed">${esc(T("planHoursClosed"))}</span>`;
        else if (!S.city || !S.city.demo) hours = `<span class="hours">${esc(T("planHoursUnknown"))}</span>`;
      }
      const actions = full ? `<div class="actions"><button class="act" type="button" data-act="replace" data-id="${esc(p.id)}">${esc(T("planReplace"))}</button><button class="act" type="button" data-act="remove" data-id="${esc(p.id)}">${esc(T("planRemove"))}</button></div>` : "";
      out.push(`<li><span class="time">${hm(x.start)}</span><span class="dot"></span><div class="body"><p class="name">${esc(loc(p.name))}</p><p class="meta">${esc(T("planVisit", { min: p.visit }))}, ${esc(cats)}</p>${full && p.desc ? `<p class="desc">${esc(loc(p.desc))}</p>` : ""}${hours}${actions}</div></li>`);
    });
    return `<ol class="line ${color}${full ? "" : " draw"}">${out.join("")}</ol>`;
  }

  // ---------- Startseite ----------
  let demoCity = null;
  async function renderHome() {
    document.title = T("metaTitle");
    const md = $('meta[name="description"]');
    if (md) md.content = T("metaDesc");

    const citySel = $("#city");
    const keepCity = citySel.value || params.get("city") || "";
    citySel.innerHTML = "";
    citySel.add(new Option(T("fieldCityPick"), ""));
    index.cities.forEach((c) => {
      const o = new Option(c.ready ? loc(c.name) : `${loc(c.name)} (${T("citiesSoon")})`, c.slug);
      o.disabled = !c.ready;
      citySel.add(o);
    });
    citySel.value = index.cities.some((c) => c.slug === keepCity && c.ready) ? keepCity : "";

    const from = $("#from"), to = $("#to");
    const today = new Date().toISOString().slice(0, 10);
    const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    from.min = today; to.min = today;
    if (!from.value) from.value = params.get("from") || plus(14);
    if (!to.value) to.value = params.get("to") || plus(16);
    from.addEventListener("change", () => { if (to.value < from.value) to.value = from.value; to.min = from.value; });

    const box = $("#interests");
    const chosen = new Set($$("button[aria-pressed=true]", box).map((b) => b.dataset.id).concat((params.get("i") || "").split(",").filter(Boolean)));
    box.innerHTML = interestData.interests.map((i) => `<button type="button" class="chip" data-id="${i.id}" aria-pressed="${chosen.has(i.id)}">${esc(loc(i.name))}</button>`).join("");
    const pace = params.get("pace");
    if (pace && $(`#pace-${pace}`) && !renderHome.done) $(`#pace-${pace}`).checked = true;

    $("#city-list").innerHTML = index.cities.map((c) => c.ready
      ? `<li><a href="#planner" data-city="${c.slug}"><span class="cname">${esc(loc(c.name))}</span><small>${esc(T("citiesPlaces", { n: c.count || "" }))}</small></a></li>`
      : `<li><span class="city">${esc(loc(c.name))}<small>${esc(T("citiesSoon"))}</small></span></li>`).join("");

    if (!renderHome.done) {
      box.addEventListener("click", (e) => {
        const b = e.target.closest(".chip");
        if (b) b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true");
      });
      $("#city-list").addEventListener("click", (e) => {
        const a = e.target.closest("a[data-city]");
        if (!a) return;
        citySel.value = a.dataset.city;
        setTimeout(() => citySel.focus(), 300);
      });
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
        location.href = "plan.html?" + q.toString();
      });
      renderHome.done = true;
    }

    // Beispiel: ein Tag in der ersten verfügbaren Stadt
    try {
      const first = index.cities.find((c) => c.ready);
      if (first) {
        demoCity = demoCity || await get(`content/cities/${first.slug}.json`);
        const iso = new Date().toISOString().slice(0, 10);
        const [day] = Planner.plan(demoCity, { from: iso, to: iso, interests: [], pace: "normal", seed: 1 }, settings);
        day.items = day.items.slice(0, 7);
        $("#demo-title").textContent = T("demoTitle");
        $("#demo-line").outerHTML = lineHtml(day, lineColor(0), false).replace("<ol ", '<ol id="demo-line" ');
      }
    } catch (e) { console.warn(e); }
  }

  // ---------- Planseite ----------
  const S = { city: null, opts: null, days: [], active: 0 };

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
    S.opts = {
      from, to,
      interests: (params.get("i") || "").split(",").filter((x) => interestData.interests.some((i) => i.id === x)),
      pace: ["relaxed", "normal", "packed"].includes(params.get("pace")) ? params.get("pace") : "normal",
      seed: Math.max(1, parseInt(params.get("seed"), 10) || 1),
    };
    if (!meta.ready) { S.notReady = meta; return true; }
    S.city = await get(`content/cities/${slug}.json`);
    const d = params.get("d");
    S.days = d ? Planner.fromIds(S.city, S.opts, settings, d.split("|").map((x) => x.split(",").filter(Boolean)))
      : Planner.plan(S.city, S.opts, settings);
    bindPlan();
    return true;
  }

  function renderPlan() {
    const o = S.opts, name = S.city ? loc(S.city.name) : loc(S.notReady.name);
    const n = Planner.dateRange(o.from, o.to, site.maxDays).length;
    const title = n === 1 ? T("planTitleOne", { city: name }) : T("planTitle", { city: name, days: n });
    $("#plan-title").textContent = title;
    document.title = `${title} – ${site.brand}`;
    const range = o.from === o.to ? fmtDay(o.from, { year: "numeric" }) : `${fmtDay(o.from)} – ${fmtDay(o.to, { year: "numeric" })}`;
    const ints = o.interests.map((id) => loc((interestData.interests.find((i) => i.id === id) || {}).name)).filter(Boolean);
    const paceName = T({ relaxed: "paceRelaxed", normal: "paceNormal", packed: "pacePacked" }[o.pace]);
    $("#plan-sub").textContent = [range, paceName, ...ints].join(", ");
    const back = new URLSearchParams({ city: params.get("city"), from: o.from, to: o.to, pace: o.pace, lang: L });
    if (o.interests.length) back.set("i", o.interests.join(","));
    $("#back").href = "./?" + back.toString();

    const notice = $("#notice");
    if (!S.city) {
      notice.hidden = false; notice.textContent = T("planNotReady");
      $("#days").innerHTML = ""; $("#day-panel").innerHTML = ""; $("#side").innerHTML = "";
      $(".plan-tools").hidden = true;
      return;
    }
    notice.hidden = !S.city.demo;
    if (S.city.demo) notice.textContent = T("planDemo");

    $("#days").innerHTML = S.days.map((d, i) => `<button class="day-tab ${lineColor(i)}" role="tab" id="tab-${i}" aria-controls="day-panel" aria-selected="${i === S.active}" tabindex="${i === S.active ? 0 : -1}" data-day="${i}" ><span class="badge">${i + 1}</span>${esc(T("planDay", { n: i + 1 }))} <small>${esc(fmtDay(d.date))}</small></button>`).join("");
    renderDay();
    renderSide();
  }

  function renderDay() {
    const i = S.active, day = S.days[i];
    const panel = $("#day-panel");
    panel.setAttribute("aria-labelledby", `tab-${i}`);
    const stops = day.items.filter((x) => x.type === "stop");
    const maps = Planner.mapsUrl(day);
    panel.innerHTML = `<h2>${esc(T("planDay", { n: i + 1 }))} – ${esc(fmtDay(day.date, { weekday: "long", month: "long" }))}</h2>
      ${stops.length ? lineHtml(day, lineColor(i), true) : `<p class="empty">${esc(T("planEmpty"))}</p>`}
      <div class="day-foot">
        <span class="sum num">${stops.length ? esc(T("planEnd", { time: hm(day.end), km: String(day.km).replace(".", L === "en" ? "." : ",") })) : ""}</span>
        <span class="chips">
          ${maps ? `<a class="btn btn-line btn-small" href="${esc(maps)}" target="_blank" rel="noopener">${esc(T("planMaps"))}</a>` : ""}
          <button class="btn btn-line btn-small" type="button" data-act="redo">${esc(T("planDayRedo"))}</button>
        </span>
      </div>`;
  }

  function renderSide() {
    const p = site.partner || {};
    const country = S.city.country;
    const side = $("#side");
    if (!p.enabled || !p.url || !(p.countries || []).includes(country)) { side.innerHTML = ""; return; }
    const n = S.days.length;
    const url = p.url.replace("{country}", encodeURIComponent(country)).replace("{days}", n).replace("{city}", encodeURIComponent(S.city.slug));
    const pr = (p.priceFrom || {})[country];
    const price = pr ? new Intl.NumberFormat(locale(), { style: "currency", currency: pr.currency }).format(pr.amount) : "";
    side.innerHTML = `<div class="ad" aria-label="${esc(T("adLabel"))}">
      <span class="tag">${esc(T("adLabel"))}</span>
      <h3>${esc(T("adTitle", { days: n }))}</h3>
      <p>${esc(T("adText"))}</p>
      ${price ? `<p class="price num">${esc(T("adPrice", { price }))}</p>` : ""}
      <a class="btn btn-main" href="${esc(url)}" target="_blank" rel="sponsored noopener">${esc(T("adCta"))}</a>
    </div>`;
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
