-- Reinigungs-Plattform – Datenmodell (Entwurf, Postgres/Supabase)
-- Noch nicht eingespielt. RLS-Regeln folgen beim Anlegen des Supabase-Projekts (EU).
-- Geld in Cent (integer), Zeiten als timestamptz, Dauer in Minuten.

create extension if not exists "pgcrypto";

-- ---------- Nutzer & Betriebe ----------
create table profiles (            -- 1:1 zu auth.users
  id uuid primary key references auth.users on delete cascade,
  full_name text, phone text, lang text default 'de',
  phone_verified boolean default false,
  created_at timestamptz default now()
);

create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null, slug text unique, vat_id text, tax_no text,
  address text, lat double precision, lon double precision,
  radius_km int default 25,
  services text[] not null default '{}',           -- unterhalt, haushalt, fenster, ...
  customer_types text[] default '{privat,gewerbe}',
  plan text not null default 'start' check (plan in ('start','pro','team','business')),
  free_leads_left int default 3,
  verified boolean default false,                  -- Prüfung durch Plattform
  active boolean default true,
  created_at timestamptz default now()
);

create table company_members (
  company_id uuid references companies on delete cascade,
  user_id uuid references profiles on delete cascade,
  role text not null check (role in ('owner','office','staff')),
  primary key (company_id, user_id)
);

-- ---------- Kunden & Objekte ----------
create table customers (           -- Kunde aus Sicht eines Betriebs (auch ohne Plattform-Konto)
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  user_id uuid references profiles,                -- falls über Marktplatz gekommen
  type text not null check (type in ('privat','gewerbe')),
  name text not null, contact_person text, email text, phone text,
  billing_address text, vat_id text, leitweg_id text, -- Leitweg-ID für E-Rechnung an Behörden
  created_at timestamptz default now()
);

create table sites (               -- Reinigungsobjekt
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  customer_id uuid references customers on delete cascade,
  name text, address text, lat double precision, lon double precision,
  area_m2 numeric, access_notes text,             -- Schlüssel/Zugang
  created_at timestamptz default now()
);

create table site_tasks (          -- Leistungsverzeichnis je Objekt → Checkliste in der App
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites on delete cascade,
  area text, task text not null, interval text,    -- z. B. "Küche", "Böden wischen", "täglich"
  planned_min int, sort int default 0
);

-- ---------- Marktplatz: Anfragen ----------
create table requests (
  id uuid primary key default gen_random_uuid(),
  customer_user_id uuid references profiles,
  customer_type text not null check (customer_type in ('privat','gewerbe')),
  service text not null,
  frequency text not null check (frequency in ('mehrmals_woche','woechentlich','zweiwoechentlich','monatlich','einmalig')),
  area_m2 numeric, rooms int, start_date date, budget_cents int,
  description text, postal_code text not null, address text,
  lat double precision not null, lon double precision not null,
  status text not null default 'offen' check (status in ('offen','vergeben','abgelaufen','storniert')),
  created_at timestamptz default now()
);

create table request_photos (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references requests on delete cascade,
  storage_path text not null
);

create table request_dispatch (    -- Versand an Betriebe mit Punkten (js/scoring.js)
  request_id uuid references requests on delete cascade,
  company_id uuid references companies on delete cascade,
  wave smallint not null, score smallint not null, parts jsonb, distance_km numeric,
  sent_at timestamptz default now(), seen_at timestamptz,
  status text not null default 'neu' check (status in ('neu','angesehen','angebot','gewonnen','verloren','abgelehnt')),
  lost_reason text,
  primary key (request_id, company_id)
);

-- ---------- Angebote ----------
create table offers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  customer_id uuid references customers,
  request_id uuid references requests,
  site_id uuid references sites,
  number text not null, version int not null default 1,
  status text not null default 'entwurf' check (status in ('entwurf','gesendet','geoeffnet','angenommen','abgelehnt','abgelaufen')),
  valid_until date, net_cents int, vat_rate numeric default 19,
  sent_at timestamptz, opened_at timestamptz, accepted_at timestamptz, accepted_by text,
  pdf_path text, created_at timestamptz default now(),
  unique (company_id, number, version)
);

create table offer_items (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid references offers on delete cascade,
  title text not null, qty numeric not null, unit text, unit_cents int not null,
  interval text                                    -- monatlich / einmalig
);

-- ---------- Aufträge & Einsätze ----------
create table jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  customer_id uuid references customers, site_id uuid references sites, offer_id uuid references offers,
  title text, recurrence text,                     -- RRULE, z. B. FREQ=WEEKLY;BYDAY=MO,TH
  start_date date, end_date date,
  status text default 'aktiv' check (status in ('aktiv','pausiert','beendet')),
  created_at timestamptz default now()
);

create table visits (              -- einzelner Einsatz
  id uuid primary key default gen_random_uuid(),
  job_id uuid references jobs on delete cascade,
  planned_start timestamptz not null, planned_min int,
  started_at timestamptz, ended_at timestamptz,
  start_lat double precision, start_lon double precision, -- nur mit Einwilligung
  status text default 'geplant' check (status in ('geplant','laeuft','erledigt','ausgefallen')),
  customer_confirmed_at timestamptz, customer_complaint text, notes text
);

create table visit_staff (
  visit_id uuid references visits on delete cascade,
  user_id uuid references profiles,
  primary key (visit_id, user_id)
);

create table visit_checks (        -- abgehakte Punkte aus dem Leistungsverzeichnis
  visit_id uuid references visits on delete cascade,
  site_task_id uuid references site_tasks on delete cascade,
  done boolean not null, note text,
  primary key (visit_id, site_task_id)
);

create table products (            -- Reinigungsmittel/Material je Betrieb
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  name text not null, unit text default 'ml', cost_cents_per_unit numeric
);

create table visit_materials (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid references visits on delete cascade,
  product_id uuid references products, amount numeric not null
);

create table visit_extras (        -- Mehraufwand
  id uuid primary key default gen_random_uuid(),
  visit_id uuid references visits on delete cascade,
  reason text not null, minutes int not null, photo_path text,
  billable boolean default true, approved_by_customer_at timestamptz,
  invoice_item_id uuid                             -- gesetzt, sobald abgerechnet
);

create table visit_photos (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid references visits on delete cascade,
  kind text check (kind in ('vorher','nachher','mangel','schaden')),
  storage_path text not null, taken_at timestamptz default now()
);

-- ---------- Rechnungen ----------
create table invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete restrict,
  customer_id uuid references customers,
  job_id uuid references jobs,
  number text not null,                            -- fortlaufend (GoBD), nie löschen, nur Storno
  issue_date date not null, due_date date not null,
  net_cents int not null, vat_cents int not null, gross_cents int not null,
  format text default 'pdf' check (format in ('pdf','xrechnung','zugferd')),
  status text default 'offen' check (status in ('entwurf','offen','teilbezahlt','bezahlt','storniert')),
  dunning_level smallint default 0,                -- 0 = keine, 1 = Erinnerung, 2/3 = Mahnung
  cancels_invoice_id uuid references invoices,
  file_path text, created_at timestamptz default now(),
  unique (company_id, number)
);

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references invoices on delete restrict,
  title text not null, qty numeric not null, unit text, unit_cents int not null, vat_rate numeric default 19
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references invoices on delete restrict,
  amount_cents int not null, paid_at date not null, method text
);

-- ---------- Erinnerungen, Push, Bewertungen ----------
create table reminders (           -- von Cron abgearbeitet
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  kind text not null check (kind in ('angebot_kunde','angebot_betrieb','einsatz','einsatz_nicht_gestartet','rechnung_faellig','mahnung','welle2')),
  ref_id uuid not null, due_at timestamptz not null,
  channel text default 'email' check (channel in ('email','push','sms')),
  sent_at timestamptz, cancelled_at timestamptz
);
create index reminders_due on reminders (due_at) where sent_at is null and cancelled_at is null;

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles on delete cascade,
  endpoint text unique not null, p256dh text not null, auth text not null,
  created_at timestamptz default now()
);

create table reviews (             -- nur nach abgeschlossenem Auftrag über die Plattform
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,
  request_id uuid references requests, author_user_id uuid references profiles,
  stars smallint not null check (stars between 1 and 5), text text,
  reply text, created_at timestamptz default now(),
  unique (request_id, author_user_id)
);
