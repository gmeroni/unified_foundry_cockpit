-- THE SCHEMA OF RECORD for the Unified Foundry Resource & Contract Cockpit.
--
-- This file defines the shape of `data/cockpit.db`. It is applied verbatim as
-- migration 0001 to a fresh database; later changes ship as
-- db/migrations/NNNN_*.sql deltas AND are folded back into this file, so it
-- always describes the schema after every migration. db/schemaParity.test.ts
-- proves the two cannot drift: "fresh DB from schema.sql" must match
-- "empty DB + every migration in order", object for object.
--
-- Design notes:
--   * STRICT everywhere. An `fte` of "abc" is rejected by the storage engine,
--     not by a validator someone forgot to extend.
--   * `seq` records the position an entity held in its AppState array. It is not
--     cosmetic: summing floats in a different order can shift the last bits of a
--     total, so the snapshot assembler orders every collection by `seq` to
--     reproduce the array exactly.
--   * `ord` is the domain's own `order` field (display order). It is deliberately
--     separate from `seq` -- the live data has projects whose array position and
--     `order` disagree (a deleted project leaves a hole in `order`).
--   * Booleans are INTEGER 0/1 (STRICT has no BOOLEAN); NULL means "absent" for
--     the domain's nullable fields.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Enumerations. Lookup tables rather than CHECK lists so the TypeScript unions
-- can be GENERATED from them (scripts/gen-types.mjs) instead of hand-copied.
-- ---------------------------------------------------------------------------

CREATE TABLE funding_source (
  name TEXT PRIMARY KEY,
  seq  INTEGER NOT NULL UNIQUE
) STRICT;

-- ---------------------------------------------------------------------------
-- Singletons. The `id = 1` CHECKs make "exactly one row" a storage guarantee.
-- ---------------------------------------------------------------------------

CREATE TABLE meta (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  schema_version INTEGER NOT NULL,
  app_name       TEXT    NOT NULL,
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL,
  period_label   TEXT    NOT NULL,
  -- Bumped on every committed write. A PUT carrying a stale revision is
  -- rejected with 409 instead of silently overwriting another tab's work.
  revision       INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
) STRICT;

CREATE TABLE rate_config (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  currency              TEXT NOT NULL,
  baseline_threshold_md REAL NOT NULL CHECK (baseline_threshold_md >= 0),
  baseline_rate         REAL NOT NULL CHECK (baseline_rate         >= 0),
  flex_simple_rate      REAL NOT NULL CHECK (flex_simple_rate      >= 0),
  flex_premium_rate     REAL NOT NULL CHECK (flex_premium_rate     >= 0),
  new_flex_simple_rate  REAL NOT NULL CHECK (new_flex_simple_rate  >= 0),
  new_flex_premium_rate REAL NOT NULL CHECK (new_flex_premium_rate >= 0)
) STRICT;

-- The capacity quarter (exactly 3 months) and the cached global estimate
-- horizon (the union of every project's own months, maintained by the store).
CREATE TABLE period_month (
  seq       INTEGER PRIMARY KEY,
  month_key TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE estimate_month (
  seq       INTEGER PRIMARY KEY,
  month_key TEXT NOT NULL UNIQUE
) STRICT;

-- ---------------------------------------------------------------------------
-- T1 -- capacity
-- ---------------------------------------------------------------------------

CREATE TABLE skill_profile (
  id           TEXT    PRIMARY KEY,
  seq          INTEGER NOT NULL UNIQUE,
  name         TEXT    NOT NULL,
  premium_flex INTEGER NOT NULL CHECK (premium_flex IN (0, 1)),
  ord          INTEGER NOT NULL
) STRICT;

CREATE TABLE resource (
  id               TEXT    PRIMARY KEY,
  seq              INTEGER NOT NULL UNIQUE,
  name             TEXT    NOT NULL,
  area             TEXT    NOT NULL,
  skill_profile_id TEXT    NOT NULL REFERENCES skill_profile(id),
  ord              INTEGER NOT NULL
) STRICT;

-- Sparse: a missing cell means 0 FTE.
CREATE TABLE allocation (
  resource_id TEXT    NOT NULL REFERENCES resource(id) ON DELETE CASCADE,
  week_key    TEXT    NOT NULL,
  fte         REAL    NOT NULL CHECK (fte >= 0),
  seq         INTEGER NOT NULL UNIQUE,
  PRIMARY KEY (resource_id, week_key)
) STRICT;

-- ---------------------------------------------------------------------------
-- Contract
-- ---------------------------------------------------------------------------

CREATE TABLE sow (
  code           TEXT    PRIMARY KEY,
  seq            INTEGER NOT NULL UNIQUE,
  label          TEXT,
  -- NULL => value is derived (sum of priced project cost).
  override_value REAL    CHECK (override_value IS NULL OR override_value >= 0),
  ord            INTEGER NOT NULL
) STRICT;

-- ---------------------------------------------------------------------------
-- T4 -- projects and estimates
-- ---------------------------------------------------------------------------

CREATE TABLE project (
  id               TEXT    PRIMARY KEY,
  seq              INTEGER NOT NULL UNIQUE,
  name             TEXT    NOT NULL,
  description      TEXT    NOT NULL,
  ord              INTEGER NOT NULL,
  created_at       TEXT    NOT NULL,
  funding_source   TEXT    NOT NULL REFERENCES funding_source(name),
  -- Dual funding split, opt-in. Both columns are set together or neither is.
  secondary_source TEXT    REFERENCES funding_source(name),
  secondary_pct    REAL    CHECK (secondary_pct IS NULL OR (secondary_pct >= 0 AND secondary_pct <= 100)),
  descoped         INTEGER NOT NULL CHECK (descoped IN (0, 1)),
  client_estimate  REAL    CHECK (client_estimate IS NULL OR client_estimate >= 0),
  -- Descoped projects only: the WO this project's estimate is credited against.
  credit_wo        TEXT    REFERENCES sow(code),
  CHECK ((secondary_source IS NULL) = (secondary_pct IS NULL)),
  CHECK (secondary_source IS NULL OR secondary_source <> funding_source)
) STRICT;

-- Per-project estimate horizon. `seq` is the position within the project's own
-- array, so the chronological order authored in the app is reproduced exactly.
CREATE TABLE project_estimate_month (
  project_id TEXT    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  month_key  TEXT    NOT NULL,
  PRIMARY KEY (project_id, seq),
  UNIQUE (project_id, month_key)
) STRICT;

-- woByQuarter: a quarter PRESENT here is contracted to that WO; absent = pipeline.
CREATE TABLE project_wo (
  project_id  TEXT    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  quarter_key TEXT    NOT NULL,
  sow_code    TEXT    NOT NULL REFERENCES sow(code),
  PRIMARY KEY (project_id, quarter_key),
  UNIQUE (project_id, seq)
) STRICT;

CREATE TABLE estimate_row (
  id               TEXT    PRIMARY KEY,
  seq              INTEGER NOT NULL UNIQUE,
  project_id       TEXT    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  role_label       TEXT    NOT NULL,
  skill_profile_id TEXT    NOT NULL REFERENCES skill_profile(id),
  ord              INTEGER NOT NULL,
  -- NULL => auto tiered rate; a number bills flat and skips the baseline pool.
  rate_override    REAL    CHECK (rate_override IS NULL OR rate_override >= 0)
) STRICT;

-- Sparse: a missing cell means 0 FTE.
CREATE TABLE estimate (
  row_id    TEXT    NOT NULL REFERENCES estimate_row(id) ON DELETE CASCADE,
  month_key TEXT    NOT NULL,
  fte       REAL    NOT NULL CHECK (fte >= 0),
  seq       INTEGER NOT NULL UNIQUE,
  PRIMARY KEY (row_id, month_key)
) STRICT;

CREATE TABLE business_day_override (
  month_key     TEXT    PRIMARY KEY,
  business_days INTEGER NOT NULL CHECK (business_days >= 0),
  seq           INTEGER NOT NULL UNIQUE
) STRICT;

-- ---------------------------------------------------------------------------
-- Migration bookkeeping. Created by the runner before the first migration, so
-- it is declared IF NOT EXISTS here too -- this file documents the whole store.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS schema_migrations (
  id         TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
) STRICT;

-- ---------------------------------------------------------------------------
-- Reference data. The enum lives here, not in TypeScript: scripts/gen-types.mjs
-- reads these rows to emit the FundingSource union, and project.funding_source
-- FKs to them, so an unknown source is rejected by the storage engine.
-- Adding a source is a migration, by design.
-- ---------------------------------------------------------------------------

INSERT INTO funding_source (name, seq) VALUES
  ('EOS Core',   0),
  ('EOS Growth', 1),
  ('EOS Value',  2),
  ('D&A',        3);
