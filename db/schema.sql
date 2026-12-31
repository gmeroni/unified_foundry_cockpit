-- THE SCHEMA OF RECORD for the Unified Foundry Cockpit.
--
-- This file defines the shape of the Postgres store (a Neon database in
-- production, an embedded PGlite one in tests and offline dev). It is applied
-- verbatim as migration 0001 to a fresh database; later changes ship as
-- db/migrations/NNNN_*.sql deltas AND are folded back into this file, so it
-- always describes the schema after every migration. db/schemaParity.test.ts
-- proves the two cannot drift: "fresh DB from schema.sql" must match
-- "empty DB + every migration in order", column for column and constraint for
-- constraint.
--
-- Design notes:
--   * No STRICT keyword. STRICT was how SQLite was told to reject an `fte` of
--     "abc" at the storage engine rather than in a validator someone forgot to
--     extend. Postgres does that unconditionally: a non-numeric value for a
--     `double precision` column is an error, always. Likewise `PRAGMA
--     foreign_keys` -- Postgres enforces foreign keys, always.
--
--     Postgres is stricter in one direction and LOOSER in another, and the
--     looser one is worth knowing before trusting this file as a validator.
--     Postgres COERCES rather than refuses where a cast exists: an `fte` of
--     "1.5" becomes 1.5, a name of 12345 becomes "12345", a `descoped` of "yes"
--     becomes true. STRICT refused all three. Nothing in the app sends them --
--     the wire contract is an AppState the app itself serialised -- and Phase 3
--     adds an explicit parsed schema at the API edge for the case where
--     something else does. What Postgres will NOT coerce is a value with no
--     cast, which is the case that mattered: "abc" is still an error.
--
--     The one coercion that was dangerous -- "NaN" and "Infinity", which satisfy
--     `>= 0` because Postgres sorts NaN above every value -- is closed by the
--     `_finite` constraints below (migration 0002). A single NaN cell would
--     otherwise NaN every euro in every view.
--   * `double precision`, NEVER `real`. SQLite's REAL was an 8-byte IEEE double
--     and so is Postgres's `double precision`; Postgres's `real` is a 4-byte
--     single and would quietly re-round every euro in the store. db/pg.test.ts
--     asserts pg_column_size() = 8 on a stored `fte` rather than trusting this
--     comment.
--   * `seq` records the position an entity held in its AppState array. It is not
--     cosmetic: summing floats in a different order can shift the last bits of a
--     total, so the snapshot assembler orders every collection by `seq` to
--     reproduce the array exactly.
--   * `ord` is the domain's own `order` field (display order). It is deliberately
--     separate from `seq` -- the live data has projects whose array position and
--     `order` disagree (a deleted project leaves a hole in `order`).
--   * Booleans are `boolean`. Under SQLite they were INTEGER 0/1 with a CHECK,
--     because STRICT has no BOOLEAN type; the CHECK is now the type. NULL still
--     means "absent" for the domain's nullable fields.

-- ---------------------------------------------------------------------------
-- Enumerations. Lookup tables rather than CHECK lists so the TypeScript unions
-- can be GENERATED from them (scripts/gen-types.mjs) instead of hand-copied.
-- ---------------------------------------------------------------------------

CREATE TABLE funding_source (
  name text PRIMARY KEY,
  seq  integer NOT NULL UNIQUE
);

-- ---------------------------------------------------------------------------
-- Singletons. The `id = 1` CHECKs make "exactly one row" a storage guarantee.
-- ---------------------------------------------------------------------------

CREATE TABLE meta (
  id             integer PRIMARY KEY CHECK (id = 1),
  schema_version integer NOT NULL,
  app_name       text    NOT NULL,
  created_at     text    NOT NULL,
  updated_at     text    NOT NULL,
  period_label   text    NOT NULL,
  -- Bumped on every committed write. A PUT carrying a stale revision is
  -- rejected with 409 instead of silently overwriting another tab's work. Two
  -- writers serialise rather than interleave -- on an advisory lock rather than
  -- on THIS row, because the write path deletes and re-inserts it. See
  -- lockRevision in db/snapshot.ts for why that distinction matters.
  revision       integer NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

CREATE TABLE rate_config (
  id                    integer PRIMARY KEY CHECK (id = 1),
  currency              text NOT NULL,
  baseline_threshold_md double precision NOT NULL CHECK (baseline_threshold_md >= 0),
  baseline_rate         double precision NOT NULL CHECK (baseline_rate         >= 0),
  flex_simple_rate      double precision NOT NULL CHECK (flex_simple_rate      >= 0),
  flex_premium_rate     double precision NOT NULL CHECK (flex_premium_rate     >= 0),
  new_flex_simple_rate  double precision NOT NULL CHECK (new_flex_simple_rate  >= 0),
  new_flex_premium_rate double precision NOT NULL CHECK (new_flex_premium_rate >= 0),
  -- NaN and Infinity both satisfy `>= 0` -- Postgres sorts NaN above every
  -- value. See db/migrations/0002_reject_nan_and_infinity.sql.
  CONSTRAINT rate_config_baseline_threshold_md_finite CHECK (baseline_threshold_md < 'Infinity'::double precision),
  CONSTRAINT rate_config_baseline_rate_finite         CHECK (baseline_rate         < 'Infinity'::double precision),
  CONSTRAINT rate_config_flex_simple_rate_finite      CHECK (flex_simple_rate      < 'Infinity'::double precision),
  CONSTRAINT rate_config_flex_premium_rate_finite     CHECK (flex_premium_rate     < 'Infinity'::double precision),
  CONSTRAINT rate_config_new_flex_simple_rate_finite  CHECK (new_flex_simple_rate  < 'Infinity'::double precision),
  CONSTRAINT rate_config_new_flex_premium_rate_finite CHECK (new_flex_premium_rate < 'Infinity'::double precision)
);

-- The capacity quarter (exactly 3 months) and the cached global estimate
-- horizon (the union of every project's own months, maintained by the store).
CREATE TABLE period_month (
  seq       integer PRIMARY KEY,
  month_key text NOT NULL UNIQUE
);

CREATE TABLE estimate_month (
  seq       integer PRIMARY KEY,
  month_key text NOT NULL UNIQUE
);

-- ---------------------------------------------------------------------------
-- T1 -- capacity
-- ---------------------------------------------------------------------------

CREATE TABLE skill_profile (
  id           text    PRIMARY KEY,
  seq          integer NOT NULL UNIQUE,
  name         text    NOT NULL,
  premium_flex boolean NOT NULL,
  ord          integer NOT NULL
);

CREATE TABLE resource (
  id               text    PRIMARY KEY,
  seq              integer NOT NULL UNIQUE,
  name             text    NOT NULL,
  area             text    NOT NULL,
  skill_profile_id text    NOT NULL REFERENCES skill_profile(id),
  ord              integer NOT NULL
);

-- Sparse: a missing cell means 0 FTE.
CREATE TABLE allocation (
  resource_id text             NOT NULL REFERENCES resource(id) ON DELETE CASCADE,
  week_key    text             NOT NULL,
  fte         double precision NOT NULL CHECK (fte >= 0),
  seq         integer          NOT NULL UNIQUE,
  PRIMARY KEY (resource_id, week_key),
  CONSTRAINT allocation_fte_finite CHECK (fte < 'Infinity'::double precision)
);

-- Roster membership: a quarter PRESENT here staffs that resource for that
-- quarter; ABSENT means they are not on it -- the same contract project_wo has.
-- NOT derivable from `allocation`, which is sparse: "on the roster at 0 FTE" has
-- no cell to be. `quarter_key` is unconstrained text, as project_wo's is.
-- The invariant "an allocation exists only for a (resource, quarter) with
-- membership" is enforced in the STORE, not here; see the header of
-- db/migrations/0003_resource_quarter.sql for why not a trigger.
CREATE TABLE resource_quarter (
  resource_id text    NOT NULL REFERENCES resource(id) ON DELETE CASCADE,
  quarter_key text    NOT NULL,
  seq         integer NOT NULL UNIQUE,
  PRIMARY KEY (resource_id, quarter_key)
);

-- ---------------------------------------------------------------------------
-- Contract
-- ---------------------------------------------------------------------------

CREATE TABLE sow (
  code           text    PRIMARY KEY,
  seq            integer NOT NULL UNIQUE,
  label          text,
  -- NULL => the Contract page derives the value: the client estimate of the
  -- project-quarters contracted to this WO, less any descoped credit against it
  -- (src/derive/contractOfficial.ts). Not priced FTE x rate cost -- that is the
  -- engine's internal Actual, and the Contract page shows it separately.
  override_value double precision CHECK (override_value IS NULL OR override_value >= 0),
  ord            integer NOT NULL,
  -- Who answers for the WO, and the term it runs between. NULL = not stated,
  -- and no end date reads as OPEN (src/derive/workOrderTerm.ts). Annotation
  -- only: nothing in src/engine reads any of the three. `date`, which db/pg.ts
  -- hands back as 'YYYY-MM-DD' text in both drivers rather than as a Date.
  -- Last columns for the parity reason `project.archived` gives; 0006 adds them.
  owner          text,
  start_date     date,
  end_date       date,
  CONSTRAINT sow_override_value_finite CHECK (override_value < 'Infinity'::double precision),
  -- Half a term passes; a whole one must run forwards. 0006 has the argument.
  CONSTRAINT sow_term_runs_forward
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

-- ---------------------------------------------------------------------------
-- T4 -- projects and estimates
-- ---------------------------------------------------------------------------

CREATE TABLE project (
  id               text    PRIMARY KEY,
  seq              integer NOT NULL UNIQUE,
  name             text    NOT NULL,
  description      text    NOT NULL,
  ord              integer NOT NULL,
  created_at       text    NOT NULL,
  funding_source   text    NOT NULL REFERENCES funding_source(name),
  -- Dual funding split, opt-in. Both columns are set together or neither is.
  secondary_source text    REFERENCES funding_source(name),
  secondary_pct    double precision CHECK (secondary_pct IS NULL OR (secondary_pct >= 0 AND secondary_pct <= 100)),
  descoped         boolean NOT NULL,
  client_estimate  double precision CHECK (client_estimate IS NULL OR client_estimate >= 0),
  -- Descoped projects only: the WO this project's estimate is credited against.
  credit_wo        text    REFERENCES sow(code),
  -- Shelved: kept in the store, excluded from every figure. NOT a second
  -- `descoped` -- descoped is a priced thing removed from scope, and its client
  -- estimate still lands as a negative adjustment; archived contributes
  -- nothing at all. LAST COLUMN ON PURPOSE: 0004 adds it with ALTER TABLE ADD
  -- COLUMN, which appends, and db/schemaParity.test.ts compares columns by
  -- ordinal_position. Moving it up the list breaks parity, not readability.
  archived         boolean NOT NULL,
  -- The order a person dragged the Quotations cards into. NULL = never
  -- placed by hand. NOT `ord`: that is the cost engine's baseline-cutoff walk,
  -- and a display order written there reprices projects. Nothing in
  -- src/engine reads this. Last column for the same parity reason as
  -- `archived`; 0005 adds it.
  manual_rank      integer CHECK (manual_rank IS NULL OR manual_rank >= 0),
  CHECK ((secondary_source IS NULL) = (secondary_pct IS NULL)),
  CHECK (secondary_source IS NULL OR secondary_source <> funding_source),
  -- secondary_pct needs no `_finite` twin: its <= 100 bound already rejects
  -- NaN and Infinity, which sort above every finite value.
  CONSTRAINT project_client_estimate_finite CHECK (client_estimate < 'Infinity'::double precision)
);

-- Per-project estimate horizon. `seq` is the position within the project's own
-- array, so the chronological order authored in the app is reproduced exactly.
CREATE TABLE project_estimate_month (
  project_id text    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  seq        integer NOT NULL,
  month_key  text    NOT NULL,
  PRIMARY KEY (project_id, seq),
  UNIQUE (project_id, month_key)
);

-- woByQuarter: a quarter PRESENT here is contracted to that WO; absent = pipeline.
CREATE TABLE project_wo (
  project_id  text    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  seq         integer NOT NULL,
  quarter_key text    NOT NULL,
  sow_code    text    NOT NULL REFERENCES sow(code),
  PRIMARY KEY (project_id, quarter_key),
  UNIQUE (project_id, seq)
);

CREATE TABLE estimate_row (
  id               text    PRIMARY KEY,
  seq              integer NOT NULL UNIQUE,
  project_id       text    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  role_label       text    NOT NULL,
  skill_profile_id text    NOT NULL REFERENCES skill_profile(id),
  ord              integer NOT NULL,
  -- NULL => auto tiered rate; a number bills flat and skips the baseline pool.
  rate_override    double precision CHECK (rate_override IS NULL OR rate_override >= 0),
  CONSTRAINT estimate_row_rate_override_finite CHECK (rate_override < 'Infinity'::double precision)
);

-- Sparse: a missing cell means 0 FTE.
CREATE TABLE estimate (
  row_id    text             NOT NULL REFERENCES estimate_row(id) ON DELETE CASCADE,
  month_key text             NOT NULL,
  fte       double precision NOT NULL CHECK (fte >= 0),
  seq       integer          NOT NULL UNIQUE,
  PRIMARY KEY (row_id, month_key),
  CONSTRAINT estimate_fte_finite CHECK (fte < 'Infinity'::double precision)
);

CREATE TABLE business_day_override (
  month_key     text    PRIMARY KEY,
  business_days integer NOT NULL CHECK (business_days >= 0),
  seq           integer NOT NULL UNIQUE
);

-- The project-name masterdata: the names a project is SUPPOSED to be called by.
-- Names only -- no aliases -- and deliberately NO foreign key from
-- `project.name`: an off-list name is allowed, marked and listed
-- (src/domain/projectNames.ts), never refused. Trimmed, non-empty and unique
-- ignoring case; the app refuses all three first, these are the backstops.
-- db/migrations/0007_project_name.sql carries the argument.
CREATE TABLE project_name (
  id   text    PRIMARY KEY,
  seq  integer NOT NULL UNIQUE,
  name text    NOT NULL,
  CONSTRAINT project_name_name_trimmed CHECK (name <> '' AND name = btrim(name))
);

CREATE UNIQUE INDEX project_name_name_lower_key ON project_name (lower(name));

-- Quotation <-> plan links: snapshot content (AppState.planLinks), many-to-many,
-- the pair unique. `plan_id` is the planning tool's own uid and has NO foreign
-- key -- plans live in source_import's payload, and a plan missing from the next
-- export must not turn an autosave into a 400. db/migrations/0008_plans.sql
-- carries the argument.
CREATE TABLE plan_link (
  project_id text    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  plan_id    text    NOT NULL,
  seq        integer NOT NULL UNIQUE,
  PRIMARY KEY (project_id, plan_id),
  CONSTRAINT plan_link_plan_id_trimmed CHECK (plan_id <> '' AND plan_id = btrim(plan_id))
);

-- A person's ruling on a DevOps tag (AppState.tagRules): "counts as project name
-- X", or NULL = not project work. Snapshot content, in CLEAR_ORDER. `tag` is the
-- exact normalised text; case-insensitive identity is validation.ts's rule. No
-- foreign key on project_name: names are open strings, a rule to a vanished name
-- is shown stale, never refused. db/migrations/0008_plans.sql carries the argument.
CREATE TABLE devops_tag_rule (
  tag          text    PRIMARY KEY,
  project_name text,
  seq          integer NOT NULL UNIQUE,
  CONSTRAINT devops_tag_rule_tag_trimmed CHECK (tag <> '' AND tag = btrim(tag)),
  CONSTRAINT devops_tag_rule_project_name_trimmed
    CHECK (project_name IS NULL OR (project_name <> '' AND project_name = btrim(project_name)))
);

-- Delivery plans' settings (AppState.deliveryConfig): a singleton like rate_config.
-- `md_per_sp` is the man-days one DevOps story point is worth, strictly positive
-- and finite (NaN and Infinity both pass `> 0`; see 0002). Snapshot content, in
-- CLEAR_ORDER. db/migrations/0009_delivery_settings.sql carries the argument.
CREATE TABLE delivery_config (
  id        integer          PRIMARY KEY CHECK (id = 1),
  md_per_sp double precision NOT NULL DEFAULT 1 CHECK (md_per_sp > 0),
  CONSTRAINT delivery_config_md_per_sp_finite CHECK (md_per_sp < 'Infinity'::double precision)
);

-- Project names whose burn line is archived, i.e. hidden (AppState.burnArchive).
-- Snapshot content, in CLEAR_ORDER. `project_name` is the exact normalised text;
-- case-insensitive identity is validation.ts's rule. No foreign key: names are open
-- strings. db/migrations/0009_delivery_settings.sql carries the argument.
CREATE TABLE burn_archive (
  project_name text    PRIMARY KEY,
  seq          integer NOT NULL UNIQUE,
  CONSTRAINT burn_archive_project_name_trimmed CHECK (project_name <> '' AND project_name = btrim(project_name))
);

-- Imported planning exports and DevOps extracts: append-only, OUTSIDE the
-- snapshot and outside CLEAR_ORDER, like app_user -- so autosave does not
-- re-send them and Data -> Import, Reset and a stale tab cannot erase them.
-- `imported_at` is app-written ISO text, never timestamptz (db/pg.ts
-- keepDateText); `payload_hash` makes a repeat upload a conflict, not a row.
CREATE TABLE source_import (
  id           text  PRIMARY KEY,
  kind         text  NOT NULL CHECK (kind IN ('plan', 'devops')),
  imported_at  text  NOT NULL,
  imported_by  text,
  source_label text  NOT NULL,
  payload_hash text  NOT NULL UNIQUE,
  payload      jsonb NOT NULL
);

CREATE INDEX source_import_kind_imported_at_idx ON source_import (kind, imported_at DESC);

-- ---------------------------------------------------------------------------
-- Authorisation. WHO MAY WRITE THE COCKPIT -- and nothing else about who they
-- are, which is Auth0's job.
--
-- KEYED BY THE AUTH0 `sub` AND NOTHING ELSE. The `sub` is the only identifier
-- Auth0 promises is stable and unique for a user, and it is the only value that
-- crosses from the identity provider into this database. An email is a display
-- convenience that a user can change; keying on one would silently re-point a
-- role at whoever takes the address next.
--
-- NOT IN `CLEAR_ORDER`. db/snapshot.ts DELETEs every snapshot table and re-inserts
-- the whole snapshot on every save, so a role table caught in that would delete
-- every permission on every autosave -- roughly every five seconds, in a shared
-- editor. This table is reference data owned by the migrations, exactly like
-- `funding_source` above it, and db/snapshot.test.ts asserts it stays out.
--
-- `role` IS A CHECK LIST AND NOT A LOOKUP TABLE, which is the opposite of the
-- choice `funding_source` made ten lines up, so the difference is worth stating.
-- `funding_source` is a table because scripts/gen-types.mjs READS ITS ROWS to
-- emit the `FundingSource` union -- the enum is data the domain layer needs.
-- These four values are not domain data: nothing generates from them, they
-- appear in `db/roles.ts` as a hard-coded ordering, and a fifth role would be a
-- code change in every place that ranks them. A CHECK keeps the constraint in
-- the storage engine without pretending the list is extensible.
--
-- FOUR STATES, AND THE FOURTH IS WHAT MAKES OPEN REGISTRATION SURVIVABLE. This
-- deployment self-registers anyone Auth0 admits, on a public production URL, so
-- a default of `viewer` would hand 23 client projects and 15 named people to
-- any stranger who registers a passkey. A new sign-in lands in `pending`, which
-- satisfies no requirement anywhere in the app; an admin promotes from there.
-- db/migrations/0003_app_user.sql carries the whole argument.
-- ---------------------------------------------------------------------------

CREATE TABLE app_user (
  -- The Auth0 `sub`, e.g. `auth0|68b1…`. Text, because Auth0 does not promise a
  -- shape and this table must not care what one looks like.
  sub          text PRIMARY KEY,
  -- Display only. Nullable because a passkey user need not have a verified
  -- email, and because nothing here may depend on it being present.
  email        text,
  -- Ranked in db/roles.ts: pending < viewer < editor < admin. `pending` grants
  -- nothing, and is where every self-registration starts.
  role         text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer', 'pending')),
  -- ISO 8601, like `meta.created_at`. `text` rather than `timestamptz` because
  -- scripts/gen-types.mjs maps `text` to `string` and has no entry for a
  -- timestamp type -- an unmapped type silently generates `unknown`, which
  -- compiles and then fails at the one call site that reads it.
  created_at   text NOT NULL,
  -- When the role was last changed, and by whom. Not an audit log: it is one
  -- row per user, overwritten, so it answers "who granted this" and not "what
  -- happened when". A real log belongs in Auth0, which already keeps one.
  updated_at   text NOT NULL,
  -- The `sub` of the admin who last set `role`, or NULL for the row this user's
  -- own first sign-in created. Deliberately NOT a foreign key to `sub` above:
  -- an admin whose row is later deleted must not take everyone they promoted
  -- with them, and ON DELETE SET NULL would silently rewrite history.
  updated_by   text,
  -- When this identity last passed a session check -- "last used the cockpit",
  -- which is what an admin deciding whether an account is still needed wants to
  -- know, and which costs no Auth0 API call because the same upsert that reads
  -- the role writes it. NULL until the first authorised request: `npm run role`
  -- can create a row before its owner has ever signed in.
  last_seen_at text,
  -- When an admin revoked this identity, or NULL. NOT a role, deliberately --
  -- db/migrations/0003_app_user.sql has why. A revoked row survives every later
  -- sign-in, so revocation is not undone by signing in again, and it is a
  -- SECOND independent reason the authorisation check can refuse.
  revoked_at   text,
  -- Whether the identity provider verified `email` (migration 0020). Display
  -- evidence for the admin panel only; it decides no access. False until the
  -- owner's next request stores the session's value.
  email_verified boolean NOT NULL DEFAULT false
);

-- ---------------------------------------------------------------------------
-- Per-module permissions (0010). A second axis beside app_user.role: the role
-- still decides the cockpit, this decides each other module (today: timelines).
-- An absent row means none. OUTSIDE CLEAR_ORDER like app_user, so no autosave
-- can erase a grant; the FK cascade is safe because app_user is never cleared.
-- ---------------------------------------------------------------------------

CREATE TABLE user_module_permission (
  sub        text NOT NULL REFERENCES app_user (sub) ON DELETE CASCADE,
  module     text NOT NULL,
  level      text NOT NULL,
  updated_at text NOT NULL,
  updated_by text,
  CONSTRAINT user_module_permission_pkey PRIMARY KEY (sub, module),
  CONSTRAINT user_module_permission_module_known CHECK (module IN ('timelines')),
  CONSTRAINT user_module_permission_level_known CHECK (level IN ('none', 'read', 'write'))
);

-- ---------------------------------------------------------------------------
-- Per-page access (0012): view or edit, per user, per page of the two
-- workspaces. What the app asks; app_user.role is read only for 'admin', and
-- user_module_permission stays for the code that ran before it. OUTSIDE
-- CLEAR_ORDER for the same reason as the grants above.
-- ---------------------------------------------------------------------------

CREATE TABLE user_page_access (
  sub        text NOT NULL REFERENCES app_user (sub) ON DELETE CASCADE,
  page       text NOT NULL,
  level      text NOT NULL,
  updated_at text NOT NULL,
  updated_by text,
  CONSTRAINT user_page_access_pkey PRIMARY KEY (sub, page),
  CONSTRAINT user_page_access_page_known CHECK (page IN (
    'team', 'estimates', 'roadmap', 'contracting', 'financials_settings',
    'delivery_monitor', 'project_planning', 'planning_settings'
  )),
  CONSTRAINT user_page_access_level_known CHECK (level IN ('none', 'view', 'edit'))
);

-- One row per committed snapshot write, written in the write's own
-- transaction (db/store.ts `write`). Category labels only, never values.
-- Outside the snapshot and CLEAR_ORDER. db/migrations/0021_state_write_log.sql
-- carries the argument.
CREATE TABLE state_write_log (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  written_at text    NOT NULL,
  revision   integer NOT NULL,
  basis      integer,
  actor_sub  text,
  units      jsonb,
  exact      boolean NOT NULL
);

CREATE INDEX state_write_log_written_at_idx ON state_write_log (written_at);

-- ---------------------------------------------------------------------------
-- Timelines (0011): planning boards, rows, dependencies, baselines, people,
-- quotation links and the change feed. ALL OUTSIDE THE SNAPSHOT and outside
-- CLEAR_ORDER -- written row by row through /api/timelines under a per-board
-- row lock, never by writeSnapshot. db/migrations/0011_timelines.sql carries
-- the whole argument (one row table for three levels, no FK to project, names
-- but never addresses, rev counters for the change feed, tenths of a man-day).
-- ---------------------------------------------------------------------------

CREATE TABLE tl_workspace (
  id           text    PRIMARY KEY,
  rev          integer NOT NULL DEFAULT 0,
  timezone     text    NOT NULL DEFAULT 'Europe/Rome',
  ado_base_url text,
  updated_at   text    NOT NULL,
  -- migration 0016: the Azure DevOps iteration path pattern (RQ-0005)
  ado_iteration_pattern text,
  CONSTRAINT tl_workspace_singleton CHECK (id = 'default'),
  CONSTRAINT tl_workspace_rev_non_negative CHECK (rev >= 0),
  CONSTRAINT tl_workspace_ado_iteration_pattern_length CHECK (char_length(ado_iteration_pattern) <= 255)
);

INSERT INTO tl_workspace (id, rev, timezone, ado_base_url, updated_at)
VALUES ('default', 0, 'Europe/Rome', NULL, '1970-01-01T00:00:00.000Z');

CREATE TABLE tl_area (
  id         text    PRIMARY KEY,
  name       text    NOT NULL,
  position   integer NOT NULL,
  created_at text    NOT NULL,
  updated_at text    NOT NULL,
  CONSTRAINT tl_area_name_trimmed CHECK (name <> '' AND name = btrim(name) AND char_length(name) <= 120)
);

CREATE UNIQUE INDEX tl_area_name_lower_key ON tl_area (lower(name));

CREATE TABLE tl_person (
  id          text    PRIMARY KEY,
  name        text    NOT NULL,
  full_name   text,
  area_id     text,
  role        text,
  kind        text    NOT NULL DEFAULT 'member',
  color       text,
  active      boolean NOT NULL DEFAULT true,
  legacy_name text,
  created_at  text    NOT NULL,
  updated_at  text    NOT NULL,
  CONSTRAINT tl_person_name_trimmed CHECK (name <> '' AND name = btrim(name) AND char_length(name) <= 120),
  CONSTRAINT tl_person_kind_known CHECK (kind IN ('member', 'vendor'))
);

CREATE UNIQUE INDEX tl_person_name_lower_key ON tl_person (lower(name));

-- Work emails, apart from tl_person so no viewer payload can carry one
-- (migration 0013 says why; only /api/timelines/people/emails reads it).
CREATE TABLE tl_person_email (
  person_id  text NOT NULL REFERENCES tl_person (id) ON DELETE CASCADE,
  email      text NOT NULL,
  updated_at text NOT NULL,
  updated_by text,
  CONSTRAINT tl_person_email_pkey PRIMARY KEY (person_id),
  CONSTRAINT tl_person_email_normalised CHECK (
    email = lower(btrim(email))
    AND char_length(email) <= 254
    AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  )
);

CREATE TABLE tl_budget_group (
  id                text    PRIMARY KEY,
  name              text    NOT NULL,
  planned_md_tenths integer,
  created_at        text    NOT NULL,
  updated_at        text    NOT NULL,
  CONSTRAINT tl_budget_group_name_trimmed CHECK (name <> '' AND name = btrim(name) AND char_length(name) <= 120),
  CONSTRAINT tl_budget_group_md_non_negative CHECK (planned_md_tenths IS NULL OR planned_md_tenths >= 0)
);

CREATE TABLE tl_board (
  id                text    PRIMARY KEY,
  name              text    NOT NULL,
  lead_id           text    REFERENCES tl_person (id) ON DELETE SET NULL,
  planned_md_tenths integer,
  budget_group_id   text,
  dependency_mode   text    NOT NULL DEFAULT 'flexible',
  working_days      integer NOT NULL DEFAULT 31,
  ado_feature_id    integer,
  ado_area_path     text,
  position          integer NOT NULL,
  rev               integer NOT NULL DEFAULT 0,
  legacy_id         text    UNIQUE,
  archived_at       text,
  deleted_at        text,
  deleted_by        text,
  created_at        text    NOT NULL,
  created_by        text,
  updated_at        text    NOT NULL,
  -- 0017: UF Key Contacts. lead_id above is kept but no longer read.
  functional_contact_id text REFERENCES tl_person (id) ON DELETE SET NULL,
  backend_contact_id    text REFERENCES tl_person (id) ON DELETE SET NULL,
  frontend_contact_id   text REFERENCES tl_person (id) ON DELETE SET NULL,
  CONSTRAINT tl_board_name_trimmed CHECK (name <> '' AND name = btrim(name) AND char_length(name) <= 255),
  CONSTRAINT tl_board_md_non_negative CHECK (planned_md_tenths IS NULL OR planned_md_tenths >= 0),
  CONSTRAINT tl_board_dependency_mode_known CHECK (dependency_mode IN ('none', 'flexible', 'strict')),
  CONSTRAINT tl_board_working_days_mask CHECK (working_days BETWEEN 1 AND 127),
  CONSTRAINT tl_board_ado_feature_positive CHECK (ado_feature_id IS NULL OR ado_feature_id > 0),
  CONSTRAINT tl_board_rev_non_negative CHECK (rev >= 0)
);

CREATE TABLE tl_row (
  id              text    PRIMARY KEY,
  board_id        text    NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  parent_id       text    REFERENCES tl_row (id) ON DELETE CASCADE,
  level           integer NOT NULL,
  position        integer NOT NULL,
  num             integer NOT NULL,
  name            text    NOT NULL DEFAULT '',
  color           text,
  owner_id        text    REFERENCES tl_person (id) ON DELETE SET NULL,
  co_owner_id     text    REFERENCES tl_person (id) ON DELETE SET NULL,
  status          text    NOT NULL DEFAULT 'not-started',
  status_override text,
  start_date      date,
  end_date        date,
  pct             integer NOT NULL DEFAULT 0,
  effort_tenths   integer,
  milestone       boolean NOT NULL DEFAULT false,
  tags            text    NOT NULL DEFAULT '',
  ado_id          integer,
  ado_snapshot    text,
  legacy_id       text,
  updated_rev     integer NOT NULL DEFAULT 0,
  deleted_at      text,
  deleted_by      text,
  created_at      text    NOT NULL,
  updated_at      text    NOT NULL,
  CONSTRAINT tl_row_level_range CHECK (level BETWEEN 1 AND 3),
  CONSTRAINT tl_row_level_parent CHECK ((level = 1) = (parent_id IS NULL)),
  CONSTRAINT tl_row_num_positive CHECK (num > 0),
  CONSTRAINT tl_row_name_length CHECK (char_length(name) <= 255),
  CONSTRAINT tl_row_status_known CHECK (status IN ('not-started', 'in-progress', 'done', 'on-hold')),
  CONSTRAINT tl_row_status_override_known CHECK (status_override IS NULL OR status_override IN ('not-started', 'in-progress', 'done', 'on-hold')),
  CONSTRAINT tl_row_dates_ordered CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date),
  CONSTRAINT tl_row_pct_range CHECK (pct BETWEEN 0 AND 100),
  CONSTRAINT tl_row_effort_scale CHECK (effort_tenths IS NULL OR effort_tenths IN (0, 5) OR (effort_tenths BETWEEN 10 AND 300 AND effort_tenths % 10 = 0)),
  CONSTRAINT tl_row_ado_positive CHECK (ado_id IS NULL OR ado_id > 0),
  CONSTRAINT tl_row_tags_length CHECK (char_length(tags) <= 2000)
);

CREATE UNIQUE INDEX tl_row_board_num_key ON tl_row (board_id, num) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX tl_row_board_legacy_key ON tl_row (board_id, legacy_id) WHERE legacy_id IS NOT NULL;
-- One live row per DevOps work item per board (migration 0019).
CREATE UNIQUE INDEX tl_row_board_ado_key ON tl_row (board_id, ado_id) WHERE ado_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX tl_row_board_parent_idx ON tl_row (board_id, parent_id, position);
CREATE INDEX tl_row_parent_idx ON tl_row (parent_id);

CREATE TABLE tl_dependency (
  id          text    PRIMARY KEY,
  board_id    text    NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  pred_id     text    NOT NULL REFERENCES tl_row (id) ON DELETE CASCADE,
  succ_id     text    NOT NULL REFERENCES tl_row (id) ON DELETE CASCADE,
  type        text    NOT NULL DEFAULT 'FS',
  lag_days    integer NOT NULL DEFAULT 0,
  updated_rev integer NOT NULL DEFAULT 0,
  created_at  text    NOT NULL,
  updated_at  text    NOT NULL,
  strictness  text,
  CONSTRAINT tl_dependency_pair_key UNIQUE (pred_id, succ_id),
  CONSTRAINT tl_dependency_not_self CHECK (pred_id <> succ_id),
  CONSTRAINT tl_dependency_type_known CHECK (type IN ('FS', 'SS', 'FF', 'SF')),
  CONSTRAINT tl_dependency_lag_range CHECK (lag_days BETWEEN -365 AND 365),
  CONSTRAINT tl_dependency_strictness_known CHECK (strictness IN ('flexible', 'strict'))
);

CREATE INDEX tl_dependency_board_idx ON tl_dependency (board_id);
CREATE INDEX tl_dependency_succ_idx ON tl_dependency (succ_id);

CREATE TABLE tl_baseline (
  id         text PRIMARY KEY,
  board_id   text NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  name       text NOT NULL,
  created_at text NOT NULL,
  created_by text,
  CONSTRAINT tl_baseline_name_trimmed CHECK (name <> '' AND name = btrim(name) AND char_length(name) <= 120)
);

CREATE INDEX tl_baseline_board_idx ON tl_baseline (board_id);

CREATE TABLE tl_baseline_row (
  baseline_id   text    NOT NULL REFERENCES tl_baseline (id) ON DELETE CASCADE,
  row_id        text    NOT NULL,
  start_date    date,
  end_date      date,
  effort_tenths integer,
  status        text    NOT NULL,
  pct           integer NOT NULL,
  CONSTRAINT tl_baseline_row_pkey PRIMARY KEY (baseline_id, row_id)
);

CREATE TABLE tl_board_quotation (
  board_id   text    NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  project_id text    NOT NULL,
  position   integer NOT NULL,
  linked_at  text    NOT NULL,
  linked_by  text,
  CONSTRAINT tl_board_quotation_pkey PRIMARY KEY (board_id, project_id),
  CONSTRAINT tl_board_quotation_project_trimmed CHECK (project_id <> '' AND project_id = btrim(project_id))
);

CREATE INDEX tl_board_quotation_project_idx ON tl_board_quotation (project_id);

CREATE TABLE tl_change (
  scope     text    NOT NULL,
  scope_id  text    NOT NULL,
  rev       integer NOT NULL,
  seq       integer NOT NULL,
  at        text    NOT NULL,
  actor     text,
  entity    text    NOT NULL,
  entity_id text    NOT NULL,
  op        text    NOT NULL,
  diff      jsonb   NOT NULL,
  CONSTRAINT tl_change_pkey PRIMARY KEY (scope, scope_id, rev, seq),
  CONSTRAINT tl_change_scope_known CHECK (scope IN ('board', 'workspace'))
);

CREATE INDEX tl_change_entity_idx ON tl_change (scope_id, entity_id);
CREATE INDEX tl_change_at_idx ON tl_change (at);

CREATE TABLE tl_op (
  op_id      text  PRIMARY KEY,
  scope      text  NOT NULL,
  scope_id   text  NOT NULL,
  applied_at text  NOT NULL,
  result     jsonb NOT NULL
);

CREATE INDEX tl_op_applied_at_idx ON tl_op (applied_at);

-- Board versions for the time machine (migration 0015): the board's editable
-- state just before each editing session, kept 30 days.
CREATE TABLE tl_board_version (
  id         text    PRIMARY KEY,
  board_id   text    NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  rev        integer NOT NULL,
  taken_at   text    NOT NULL,
  actor      text,
  reason     text    NOT NULL,
  row_count  integer NOT NULL,
  payload    jsonb   NOT NULL,
  CONSTRAINT tl_board_version_reason_known CHECK (reason IN ('session', 'restore')),
  CONSTRAINT tl_board_version_rev_non_negative CHECK (rev >= 0),
  CONSTRAINT tl_board_version_row_count_non_negative CHECK (row_count >= 0)
);

CREATE INDEX tl_board_version_board_taken_idx ON tl_board_version (board_id, taken_at DESC);
CREATE INDEX tl_board_version_taken_idx ON tl_board_version (taken_at);

-- Who else has a board open (migration 0018): one row per open tab, refreshed by
-- every change-feed call; older than 30 s is absent, older than a day purged.
CREATE TABLE tl_presence (
  board_id text NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  tab_id   text NOT NULL,
  user_sub text NOT NULL,
  row_id   text NULL,
  seen_at  text NOT NULL,
  CONSTRAINT tl_presence_pkey PRIMARY KEY (board_id, tab_id)
);

CREATE INDEX tl_presence_board_seen_idx ON tl_presence (board_id, seen_at);
-- What-if scenarios (migration 0022): a named copy of the live AppState that
-- people edit, compare and may apply back. Outside the snapshot: written only by
-- db/scenarios.ts through /api/scenarios, never by writeSnapshot.
CREATE TABLE scenario (
  id               text    PRIMARY KEY,
  name             text    NOT NULL,
  description      text    NOT NULL DEFAULT '',
  created_by       text    NOT NULL,
  created_at       text    NOT NULL,
  updated_by       text    NOT NULL,
  updated_at       text    NOT NULL,
  archived         boolean NOT NULL DEFAULT false,
  base_fingerprint text    NOT NULL,
  base             jsonb   NOT NULL,
  plan             jsonb   NOT NULL,
  rev              integer NOT NULL DEFAULT 1,
  applied_at       text,
  applied_by       text,
  applied_revision integer,
  CONSTRAINT scenario_id_trimmed CHECK (id <> '' AND id = btrim(id)),
  CONSTRAINT scenario_name_trimmed CHECK (name <> '' AND name = btrim(name) AND char_length(name) <= 80),
  CONSTRAINT scenario_description_length CHECK (char_length(description) <= 600),
  CONSTRAINT scenario_rev_positive CHECK (rev >= 1),
  CONSTRAINT scenario_applied_together CHECK ((applied_at IS NULL) = (applied_by IS NULL))
);

CREATE INDEX scenario_updated_idx ON scenario (archived, updated_at DESC);


-- ---------------------------------------------------------------------------
-- Migration bookkeeping. Created by the runner before the first migration, so
-- it is declared IF NOT EXISTS here too -- this file documents the whole store.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS schema_migrations (
  id         text PRIMARY KEY,
  applied_at text NOT NULL
);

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
