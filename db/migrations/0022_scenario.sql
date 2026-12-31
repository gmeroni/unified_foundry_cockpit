-- What-if scenarios for the Financials plan (docs/design/2026-12-scenarios.md).
-- One row per scenario: a named copy of the live AppState snapshot that people
-- edit with the live editors, compare with the live plan, and may apply back.
--
-- OUTSIDE THE SNAPSHOT. The table is written only by db/scenarios.ts through
-- /api/scenarios, never by writeSnapshot: it is not in CLEAR_ORDER, and
-- db/snapshot.test.ts lists it in NOT_IN_THE_SNAPSHOT with that reason. An
-- autosave of the live plan therefore cannot erase a scenario, and editing a
-- scenario cannot touch the live plan.
--
-- SCHEMA_VERSION DOES NOT MOVE, as 0011-0018 did not: the table is additive and
-- the AppState snapshot's shape is unchanged, so the build already deployed
-- keeps reading and saving exactly as before, and never reads this table.
--
-- `base` AND `plan` ARE WHOLE AppState DOCUMENTS (jsonb), each carrying its own
-- schemaVersion, so a later schema bump does not strand them: the reader runs
-- them through the import migration chain (src/state/migrations.ts). `base` is
-- the live plan at creation; apply needs it to tell what the scenario changed
-- from what the live plan changed since. `base_fingerprint` is a hash of the
-- base's plan content (src/features/scenarios/engine/plan.ts), so a list can
-- say "the live plan has moved" without loading either document.
--
-- TIMESTAMPS ARE ISO TEXT, as every tl_* time column (0011 says why). The
-- `*_by` columns hold app_user subs; display names are derived at read time,
-- as the activity log's are, and no email leaves the server. No foreign key to
-- app_user: deleting a person must not delete the scenarios they made.
--
-- `rev` is the optimistic-concurrency token of the scenario API (If-Match),
-- bumped by every write.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql. A preview
-- deployment shares production's database and creates this table on first boot
-- (README, "Deploying"); production's older code never reads or writes it.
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
