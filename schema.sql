-- OpenDailyReports schema.
--
-- A contractor's own daily record of each site: who worked, which machines ran,
-- the weather, what was done and how much of each contract item, with photos.
-- `org_id` is the only tenant key; the platform injects it on every request and
-- every query filters on it.
--
-- Conventions:
--
--   * A date is TEXT 'YYYY-MM-DD'; a moment is an ISO timestamp.
--   * A report is a draft until a person approves it. An approved report and
--     everything in it never change again: a correction is a new report that
--     names the one it corrects (`corrects_id`). The record is evidence, so it
--     is only ever added to.
--   * A quantity always belongs to an item of the site's bill of quantities.
--     An item is measured in units (m², m³, t) or, for lump-sum work, in
--     percent of the item (`measure`).
--   * Foremen are rarely members of the workspace. They are people with a
--     phone number, assigned to sites, so a message from a phone finds its
--     site and its person.
--
-- DDL only. A seed INSERT here fails the entire first deploy.

CREATE TABLE IF NOT EXISTS sites (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  name        TEXT NOT NULL,
  client      TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  -- The client's contract or tender reference, as it appears on their paperwork.
  reference   TEXT NOT NULL DEFAULT '',
  -- active | done
  status      TEXT NOT NULL DEFAULT 'active',
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sites_org_status ON sites (org_id, status);

-- The site's bill of quantities: what the contract pays for.
CREATE TABLE IF NOT EXISTS items (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  site_id       TEXT NOT NULL,
  code          TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL,
  -- quantity | percent
  measure       TEXT NOT NULL DEFAULT 'quantity',
  -- 'm²', 'm³', 't', 'm'. Empty for a percent item.
  unit          TEXT NOT NULL DEFAULT '',
  -- The contract quantity. For a percent item it is 100.
  contract_qty  REAL NOT NULL DEFAULT 0,
  position      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_site ON items (org_id, site_id, position);

CREATE TABLE IF NOT EXISTS foremen (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  name        TEXT NOT NULL,
  -- E.164 digits only ('393471234567'), so a WhatsApp sender matches it.
  phone       TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_foremen_phone ON foremen (org_id, phone);

-- Who reports for which site. A foreman on exactly one active site is where
-- their messages go; on none or on several, the agent asks.
CREATE TABLE IF NOT EXISTS site_foremen (
  org_id      TEXT NOT NULL,
  site_id     TEXT NOT NULL,
  foreman_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (org_id, site_id, foreman_id)
);

CREATE INDEX IF NOT EXISTS idx_site_foremen_foreman ON site_foremen (org_id, foreman_id);

CREATE TABLE IF NOT EXISTS reports (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  site_id       TEXT NOT NULL,
  date          TEXT NOT NULL,
  foreman_id    TEXT,
  -- draft | approved
  status        TEXT NOT NULL DEFAULT 'draft',
  -- What was done, in the foreman's terms, tidied.
  work          TEXT NOT NULL DEFAULT '',
  -- As reported on site ('dry, 14°C; rain from 14:00'). Never filled from a forecast.
  weather       TEXT NOT NULL DEFAULT '',
  -- Ground conditions, if they mattered ('subgrade wet after the rain').
  ground        TEXT NOT NULL DEFAULT '',
  -- What stopped or slowed the work, and who or what caused it.
  delays        TEXT NOT NULL DEFAULT '',
  -- Instructions received on site: who, when, what was said.
  instructions  TEXT NOT NULL DEFAULT '',
  -- Accidents and near misses.
  incidents     TEXT NOT NULL DEFAULT '',
  notes         TEXT NOT NULL DEFAULT '',
  -- whatsapp | app | email | other: how the foreman sent it.
  source        TEXT NOT NULL DEFAULT 'app',
  -- What the foreman actually sent, kept as written, so the draft can be checked against it.
  source_text   TEXT NOT NULL DEFAULT '',
  -- The approved report this one corrects, if any.
  corrects_id   TEXT,
  created_by    TEXT NOT NULL DEFAULT '',
  approved_by   TEXT NOT NULL DEFAULT '',
  approved_at   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_site_date ON reports (org_id, site_id, date);
CREATE INDEX IF NOT EXISTS idx_reports_date ON reports (org_id, date);
CREATE INDEX IF NOT EXISTS idx_reports_corrects ON reports (org_id, corrects_id);

-- Who worked: a trade or role, how many, how many hours each.
CREATE TABLE IF NOT EXISTS report_crew (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  report_id   TEXT NOT NULL,
  role        TEXT NOT NULL,
  -- A subcontractor's name when the crew is not ours.
  company     TEXT NOT NULL DEFAULT '',
  workers     INTEGER NOT NULL DEFAULT 1,
  hours       REAL NOT NULL DEFAULT 0,
  position    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_report_crew ON report_crew (org_id, report_id);

-- Which machines ran, and for how long they stood still.
CREATE TABLE IF NOT EXISTS report_equipment (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  report_id   TEXT NOT NULL,
  name        TEXT NOT NULL,
  hours       REAL NOT NULL DEFAULT 0,
  idle_hours  REAL NOT NULL DEFAULT 0,
  note        TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_report_equipment ON report_equipment (org_id, report_id);

-- How much of each contract item was done that day.
CREATE TABLE IF NOT EXISTS report_quantities (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  report_id   TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  quantity    REAL NOT NULL,
  -- Where on site: chainage, lane, grid, area.
  location    TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_report_quantities ON report_quantities (org_id, report_id);
CREATE INDEX IF NOT EXISTS idx_report_quantities_item ON report_quantities (org_id, item_id);

-- Photos from site. A photo nobody has placed yet has no site and no report:
-- it waits in "To sort" until a person or the agent places it.
CREATE TABLE IF NOT EXISTS photos (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  site_id       TEXT,
  report_id     TEXT,
  foreman_id    TEXT,
  -- The day it shows, as the sender said or the file was sent.
  taken_on      TEXT NOT NULL,
  caption       TEXT NOT NULL DEFAULT '',
  name          TEXT NOT NULL DEFAULT '',
  content_type  TEXT NOT NULL,
  size          INTEGER NOT NULL,
  storage_key   TEXT NOT NULL,
  uploaded_by   TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_photos_report ON photos (org_id, report_id);
CREATE INDEX IF NOT EXISTS idx_photos_site ON photos (org_id, site_id, taken_on);
