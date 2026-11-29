# Reinigungs-Plattform – Produktkonzept (Arbeitsstand)

Arbeitsname: offen. Liegt vorerst im Retova-Repo im Ordner `reinigung/`.
Wird **nicht** mit Retova veröffentlicht (der Workflow „Veröffentlichen“ kopiert nur die Retova-Dateien).

## Entscheidungen
| Datum | Entscheidung |
|---|---|
| 2026-11-29 | Entwicklung vorerst im Retova-Repo, Ordner `reinigung/`. Später eigenes Repo möglich. |
| 2026-11-29 | Zielgruppe von Anfang an: **alle Kunden** – Privathaushalte **und** Gewerbe (Büro, Praxis, Hausverwaltung, Gastro, Bau). |
| 2026-11-29 | Einnahmen über Abo-Pakete, **keine Gebühr pro Auftrag/Kontakt** (Abgrenzung zu MyHammer). |

Noch offen: Name/Domain, Startregion, Technik-Freigabe (Vorschlag unten), Preise final.

## Positionierung
Erste Plattform, die **Auftragsvermittlung + komplette Auftragsabwicklung** für Reinigungsbetriebe verbindet:
Anfrage → Angebot → Auftrag → Einsatz mit Nachweis → Rechnung → Zahlungserinnerung – in einem System.

Lücken am Markt (Recherche 11/2026):
1. Portale (MyHammer, Helpling, Verzeichnisse) liefern ungefilterte Leads, aber keine Abwicklung; Gebühren für Kleinbetriebe zu hoch.
2. Branchensoftware (Quick-GDLx, Profacilo, A.S.E., MR.Clean …) hat Abwicklung, aber keine Vermittlung, oft veraltet/teuer.
3. Internationale Tools (Jobber, ZenMaid, Swept) ohne deutsche Pflichten (E-Rechnung, GoBD, DATEV).
4. Kaum jemand: digitaler Leistungsnachweis mit Fotos, Material, Mehraufwand → direkt auf die Rechnung.
5. Mitarbeiter-App mehrsprachig (DE/TR/PL/RO/AR/…).
6. E-Rechnungspflicht B2B 2027/2028 → Wechselfenster für Betriebe.

## Rollen
- **Auftraggeber privat** – Wohnung, Haus, Umzug/Endreinigung, Fenster, Polster.
- **Auftraggeber gewerblich** – Unterhaltsreinigung, Praxis, Treppenhaus (Hausverwaltung), Bauendreinigung, Gastro. Mehrere Objekte, Ansprechpartner, Rechnungsadresse, E-Rechnung.
- **Betrieb – Inhaber/Admin** – alles.
- **Betrieb – Büro/Disposition** – Anfragen, Angebote, Planung, Rechnungen (ab Paket Team).
- **Betrieb – Mitarbeiter/Reinigungskraft** – nur eigene Einsätze in der App (ab Paket Team).
- **Plattform-Admin** – Prüfung Betriebe, Bewertungen, Missbrauch.

## Module
### 1. Marktplatz
- Anfrage-Assistent je Leistungsart (Fragen unterscheiden privat/gewerblich): Leistung, Fläche m², Räume, Turnus, Wunschtermin, Fotos, PLZ/Adresse, Freitext.
- Kontaktdaten des Kunden erst nach Freigabe an angefragte Betriebe (Datenschutz, Spam-Schutz).
- Firmenprofil: Leistungen, Einsatzgebiet (Radius), Nachweise (Meisterbetrieb, Versicherung), Bewertungen.
- Bewertungen nur nach abgeschlossenem Auftrag über die Plattform.

### 2. Anfrage-Manager (Kern) – siehe `js/scoring.js`
Punkte 0–100 je Paar (Anfrage × Betrieb):

| Faktor | Punkte | Logik |
|---|---|---|
| Entfernung | 25 | linear: 0 km = 25, Rand des Einsatzgebiets = 0; außerhalb → kein Versand |
| Auftragswert | 20 | geschätzter Wert (m² × Richtsatz × Turnus/Monat), logarithmisch, ab 2.000 € = 20 |
| Wiederkehrend | 20 | mehrmals/Woche 20 · wöchentlich 18 · 14-tägig 14 · monatlich 10 · einmalig 0 |
| Dringlichkeit | 10 | ≤ 3 Tage 10 · ≤ 7 Tage 7 · ≤ 14 Tage 4 · später 2 · flexibel 1 |
| Vollständigkeit | 10 | m², Fotos, Beschreibung, Wunschtermin, Adresse |
| Verlässlichkeit Kunde | 10 | verifiziert (Telefon/E-Mail), abgeschlossene Aufträge, Stornos |
| Passung | 5 | Leistung im Profil = 5; nicht angeboten → kein Versand |

Versand in Wellen: Welle 1 sofort an die besten 3 Betriebe (bezahlte Pakete zuerst, Push + E-Mail), Welle 2 nach 30 Min. an die nächsten 5, wenn noch keine 3 Angebote vorliegen. Höchstens 8 Betriebe je Anfrage. Richtsätze und Gewichte sind Startwerte und werden mit echten Gewinnquoten nachjustiert.

Status: neu → angesehen → Angebot gesendet → gewonnen / verloren (mit Grund) / abgelehnt.

### 3. Angebote
- Vorlagen je Leistungsart, Kalkulation (Leistung m²/h, Stundensatz, Material, Anfahrt).
- Angebotsablage mit Versionen, PDF, digitale Annahme durch den Kunden (Klick + Name, Zeitstempel).
- Erinnerung an den Kunden: Tag 3, 7, 14 (einstellbar). Erinnerung an den Betrieb: Angebot läuft ab / Kunde hat geöffnet.

### 4. Aufträge, Objekte, Einsätze
- Objektakte: Adresse, Zugang/Schlüssel, Räume/Flächen, Leistungsverzeichnis (was, wie oft), Ansprechpartner.
- Einsatzplanung: Kalender, wiederkehrende Termine, Zuweisung an Mitarbeiter, Vertretung.
- Mitarbeiter-App (PWA, mehrsprachig): Einsatz starten/beenden (Dauer automatisch, GPS nur mit Einwilligung), Checkliste aus dem Leistungsverzeichnis, Fotos vorher/nachher, Reinigungsmittel + Menge, **Mehraufwand** (Grund, Minuten, Foto), Schäden/Mängel melden.
- Kunde sieht Leistungsnachweis (Portal-Link), kann bestätigen oder reklamieren.

### 5. Rechnung & Zahlung
- Rechnung aus Auftrag/Einsätzen; bestätigter Mehraufwand als eigene Position.
- E-Rechnung (XRechnung/ZUGFeRD) für Gewerbe, PDF für Privat; fortlaufende Nummern (GoBD), keine Löschung, nur Storno.
- Offene Posten, Zahlungserinnerung → 1. Mahnung → 2. Mahnung (Fristen einstellbar).
- Später: Online-Zahlung, DATEV-Export.

### 6. Benachrichtigungen
Web-Push (PWA), E-Mail; später SMS. Ereignisse: neue Anfrage (mit Punkten), Angebot geöffnet/angenommen, Einsatz morgen, Einsatz nicht gestartet, Rechnung fällig/überfällig.

### 7. Auswertung
Soll-Ist je Objekt (Stunden, Material), Marge je Objekt, Gewinnquote Angebote, Umsatz/offene Posten.

## Pakete (Entwurf)
| Paket | Preis/Monat | Inhalt |
|---|---|---|
| Start | 0 € | Profil, 3 Anfragen/Monat, Angebote ohne Erinnerungen |
| Pro | 39–59 € | unbegrenzte Anfragen, Welle 1, Angebots-/Rechnungserinnerungen, E-Rechnung, 1 Nutzer |
| Team | 99–149 € | + bis 10 Mitarbeiter, App, Objektakte, Leistungsnachweis, Mehraufwand, Soll-Ist |
| Business | auf Anfrage | unbegrenzt Mitarbeiter, Standorte, Rollen, DATEV |

Für Auftraggeber immer kostenlos.

## Technik (Vorschlag, Freigabe offen)
- **Supabase** (Postgres, Auth, Speicher für Fotos, Row-Level-Security, Edge Functions, Cron für Erinnerungen) – war für Retova ohnehin vorgesehen. Server in der EU (Frankfurt).
- Frontend als **PWA** (eine App für Kunde, Büro, Mitarbeiter; installierbar, Web-Push, offline für Einsätze).
- Fachlogik ohne Abhängigkeiten in `reinigung/js/` (wie `planner.js`): läuft im Browser, in Node-Tests und in Edge Functions.
- Datenmodell: `db/schema.sql`.
- E-Mail über EU-Anbieter (z. B. Brevo/Mailjet), E-Rechnung über Open-Source-Bibliothek – Auswahl offen.
- Secrets nie ins Repo.

## Fahrplan
1. **Phase 0 (2–4 Wochen):** 10–15 Interviews (5 Betriebe privat, 5 gewerblich, 3–5 Auftraggeber), Klick-Prototyp, Name.
2. **MVP (ca. 3 Monate):** Anfrage-Assistent → Gewichtung → Push/E-Mail → Angebot + Erinnerungen → einfache Rechnung + Zahlungserinnerung. Eine Startregion.
3. **V1:** Mitarbeiter-App mit Leistungsnachweis, Material, Mehraufwand; Objektakte; Kundenportal.
4. **V2:** E-Rechnung, DATEV, Online-Zahlung, Auswertungen, weitere Regionen.

## MVP-Backlog (Reihenfolge)
- [x] Gewichtung + Wellenversand als Fachlogik mit Tests (`js/scoring.js`)
- [x] Datenmodell-Entwurf (`db/schema.sql`)
- [ ] Supabase-Projekt (EU) anlegen, Schema + RLS einspielen
- [ ] Registrierung/Login (Kunde, Betrieb), Firmenprofil mit Einsatzgebiet und Leistungen
- [ ] Anfrage-Assistent (privat/gewerblich)
- [ ] Versand: Edge Function berechnet Punkte, Web-Push + E-Mail, Welle 2 per Cron
- [ ] Anfrage-Eingang im Betrieb (sortiert nach Punkten), Statuswechsel
- [ ] Angebot erstellen, PDF, Annahme-Link, Erinnerungs-Cron
- [ ] Rechnung aus Angebot, Zahlungserinnerung/Mahnstufen
- [ ] Impressum/Datenschutz/AGB (Vermittler-Rolle)

## Risiken
- Henne-Ei: zuerst Betriebe über nützliche Software gewinnen, Marktplatz regional öffnen.
- Umgehung der Plattform: durch Abo statt Provision unkritisch.
- Recht: DSGVO (Standort der Mitarbeiter nur mit Einwilligung, Auftragsverarbeitung), GoBD, Bewertungen (UWG), Vermittler-AGB.
