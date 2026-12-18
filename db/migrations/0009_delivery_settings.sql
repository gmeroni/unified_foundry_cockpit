-- Delivery plans, settings and archive: the story-point conversion factor and the
-- burn lines a person has stopped monitoring.
--
-- TWO TABLES, BOTH SNAPSHOT CONTENT, like plan_link and devops_tag_rule (0008): a
-- person's decision, edited in the app, autosaved with the rest of AppState,
-- cleared and re-inserted by writeSnapshot, both in db/snapshot.ts's CLEAR_ORDER.
--
--   delivery_config  A SINGLETON, exactly as `rate_config` is (`AppState.
--                    deliveryConfig`). `id = 1` makes "exactly one row" a storage
--                    guarantee.
--                    md_per_sp  man-days one DevOps story point is worth. DevOps
--                    Effort arrives in story points and the quotations are in
--                    man-days; Delivery plans multiplies by this so the two
--                    compare. ONE global factor, not one per project. STRICTLY
--                    POSITIVE: 0 would silently zero every burn figure. NaN and
--                    Infinity both satisfy `> 0` (Postgres sorts NaN above every
--                    value), so the finite CHECK is as load-bearing here as on
--                    rate_config -- see 0002_reject_nan_and_infinity.sql. `< 'Infinity'`
--                    refuses NaN too, for the same reason.
--   burn_archive     A COLLECTION (`AppState.burnArchive`): the project names whose
--                    burn line is hidden because nobody needs to monitor its burn
--                    rate any more. Archiving hides the line and deletes nothing:
--                    no plan, link or quotation is touched.
--                    project_name  as `normaliseProjectName` spells it; PRIMARY KEY.
--                    The app's identity is its KEY (`projectNameKey`, case folded
--                    as well) and that is validation.ts's refusal, not an index
--                    here -- the same split devops_tag_rule makes. NO FOREIGN KEY:
--                    project names are open strings, and an archived name that no
--                    longer exists is harmless, never refused.
--                    seq  the AppState array position, as on every table.
--                    One CHECK, a backstop as devops_tag_rule's is: trimmed and
--                    non-empty.
--
-- ADDITIVE ONLY: no existing table or row is touched. The one row of
-- delivery_config is INSERTED here so databases that exist already have it (a
-- fresh database gets it from db/seed.sql); factor 1 means "a story point is a
-- man-day", which changes no number until a person sets a real one.
--
-- FORWARD-ONLY, LIKE EVERY MIGRATION IN THIS CHAIN, and folded back into
-- db/schema.sql.
CREATE TABLE delivery_config (
  id        integer          PRIMARY KEY CHECK (id = 1),
  md_per_sp double precision NOT NULL DEFAULT 1 CHECK (md_per_sp > 0),
  CONSTRAINT delivery_config_md_per_sp_finite CHECK (md_per_sp < 'Infinity'::double precision)
);

INSERT INTO delivery_config (id, md_per_sp) VALUES (1, 1);

CREATE TABLE burn_archive (
  project_name text    PRIMARY KEY,
  seq          integer NOT NULL UNIQUE,
  CONSTRAINT burn_archive_project_name_trimmed CHECK (project_name <> '' AND project_name = btrim(project_name))
);

-- THE STORE STEPS ITS OWN SCHEMA VERSION, as 0008 did and for the same reason:
-- writeSnapshot clears every table in CLEAR_ORDER and re-inserts from the client's
-- AppState, and a tab still running the v15 bundle has no `deliveryConfig` or
-- `burnArchive`. db/store.ts refuses a write whose schemaVersion is below
-- meta.schema_version (StaleSchemaError, a recoverable 409), and this line moves
-- meta the moment the tables exist. db/wire.ts refuses a missing `deliveryConfig`
-- or `burnArchive` too, so a v15 body is stopped twice.
--
-- On a brand-new database there is no meta row yet and this updates nothing;
-- db/seed.sql already says 16.
UPDATE meta SET schema_version = 16 WHERE schema_version < 16;
