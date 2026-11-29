# Retova – Projektkontext (kurz)

Kostenloser Routenplaner für Städtereisen (Arbeitsname „Retova“, nur in `content/site.json` ändern). Zweck: Traffic aufbauen und Besucher über eine gekennzeichnete Anzeige zur eSIM-Plattform führen. Eigene Marke, eigenes Repo, keine technische Verbindung zur eSIM-Plattform außer dem Anzeige-Link. Nutzer schreibt DE/TR.

## Grundregeln
- Keine Fremd-CDNs: Schrift (Overpass, OFL) liegt in `fonts/`. CSP in jeder HTML-Seite erlaubt nur `'self'`. Keine `style=`-Attribute und kein Inline-JS (CSP) → Farben über Klassen `.c1`–`.c7`.
- Öffnungszeiten nie erfinden. Fehlen sie, zeigt die Seite „vor Ort prüfen“. Von Hand bestätigte Werte nur über `tools/overrides/<stadt>.json`.
- Anzeigen immer als „Anzeige“ kennzeichnen, Links mit `rel="sponsored"`.
- Secrets nie ins Repo.

## Aufbau
- `index.html` (Suche), `plan.html` (Ergebnis), `impressum.html`, `datenschutz.html`, `404.html`.
- `js/planner.js`: Routen-Algorithmus ohne Abhängigkeiten (Browser + Node). Auswahl nach Beliebtheit × Interessen → Tage nach Nähe (Radius 2,5 km) → Reihenfolge (nächster Nachbar + 2-opt) → Uhrzeiten (Fußweg 4,5 km/h × 1,3; ab 30 Min. Annahme ÖPNV/Taxi), Mittagspause, Warten auf Öffnung ≤ 60 Min., Ausgeh-Orte ans Tagesende. Gleicher `seed` = gleicher Plan.
- `js/app.js`: rendert beide Seiten, Sprache (`?lang=` → localStorage `rv_lang` → Gerät → `de`), URL-Zustand (`city, from, to, i, pace, seed, d`). `d` = Orts-IDs je Tag (`,` je Ort, `|` je Tag) → geteilte Links zeigen exakt den bearbeiteten Plan.
- Inhalte: `content/ui.json` (Texte de/tr/en), `interests.json`, `languages.json`, `site.json` (Marke, Tempo, Anzeige), `content/cities/index.json` + `<slug>.json`.
- Ort: `{ id, name{de,tr,en}, lat, lon, cats[], pop 0–100, visit (Min.), hours (OSM-Text), week (7×[[von,bis]] Minuten, Mo zuerst, null = unbekannt), desc{}, web, wikidata }`.

## Daten-Abgleich
- `tools/sync-pois.mjs` (Node ≥ 22, `npm install`): Overpass (OSM) je Stadt-bbox aus `tools/cities.json` → Wikidata (Namen, Anzahl Wikipedia-Sprachen) → Seitenaufrufe en-Wikipedia für Top 80 → Beliebtheit → Öffnungszeiten mit `opening_hours` in typische Woche → schreibt `content/cities/<slug>.json` + `index.json` (ready ab 15 Orten). Texte (`desc`) und Overrides bleiben erhalten.
- Workflow „Daten abgleichen“: Sonntag 02:17 UTC + von Hand (Feld „Städte“). Committet Änderungen und stößt „Veröffentlichen“ an.
- Overpass-Regeln: wenige Abfragen, User-Agent, Pausen. Bei vielen Städten auf Geofabrik-Extrakte + osmium umstellen.
- `content/cities/istanbul.json` sind DEMO-Daten (von Hand, ohne Öffnungszeiten) bis zum ersten Lauf.

## Lokal / Deploy
- `node server.cjs` → http://localhost:5174 · Tests: `node tools/test-planner.cjs`
- Push auf main → Workflow „Veröffentlichen“ (Tests, dann GitHub Pages). In den Repo-Einstellungen Pages-Quelle „GitHub Actions“ wählen.

## Offen
- Name/Domain, Impressum/Datenschutz ausfüllen, eSIM-Shop: `?country=&days=&ref=` auswerten, Klickzählung (Supabase), SEO-Stadtseiten, Karte (Kachel-Anbieter wählen), Kurztexte für echte Orte (Claude), weitere Sprachen.

## Nebenprojekt: Reinigungs-Plattform (`reinigung/`)
- SaaS + Marktplatz für Reinigungsbetriebe (wie MyHammer, aber mit kompletter Auftragsabwicklung). Zielgruppe: alle Kunden (privat + gewerblich). Abo statt Gebühr pro Auftrag.
- Liegt vorerst hier, wird **nicht** mit Retova veröffentlicht (Deploy kopiert nur Retova-Dateien). Keine Verbindung zum Retova-Code.
- `reinigung/KONZEPT.md` (Entscheidungen, Module, Pakete, Backlog) · `reinigung/js/scoring.js` (Anfrage-Gewichtung 0–100 + Wellenversand, ohne Abhängigkeiten) · `reinigung/db/schema.sql` (Postgres/Supabase-Entwurf).
- Tests: `node reinigung/tests/test-scoring.cjs`
