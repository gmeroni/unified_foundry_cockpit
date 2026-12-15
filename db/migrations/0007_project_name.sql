-- The project-name masterdata: the list of names a project is SUPPOSED to be
-- called by.
--
-- Project names were free text, and the live store had drifted into tranche
-- suffixes and near-duplicates ("Upload Hub", "Upload Hub - Q4.26", "Upload
-- HUB"). The decision is one standard name per piece of work, with NO tranche
-- suffix -- so two projects with the same name is now the intended state, and
-- the project's quarters, its Work Order and its funding are what tell them
-- apart. This table is the list those names come from.
--
-- NAMES ONLY. No aliases, no mapping from an old spelling to a standard one,
-- and NO FOREIGN KEY from `project.name`. A project whose name is not on this
-- list is ALLOWED: it is marked on the Demand page and listed on the Data page
-- (src/derive/projectNames.ts), so the drift can be watched and closed by a
-- person rather than refused by a constraint. A foreign key would turn "this
-- project has a new name nobody has registered yet" into a 400 on every
-- autosave, which is the failure db/migrations/0003_resource_quarter.sql
-- declines a trigger to avoid.
--
--   id    a nanoid, like every other entity. NOT the name: renaming a standard
--         name is an edit (src/state/slices/projectNames.ts renames every
--         project that used it), and a name-keyed row would make that a
--         delete-and-insert.
--   seq   the AppState array position, as on every table (db/schema.sql's
--         header). The list has no `ord` of its own: its order IS its array
--         order, which is the order the names were added in.
--   name  the standard name itself.
--
-- TWO CONSTRAINTS, and both are backstops for rules the app states first.
--
--   * TRIMMED AND NON-EMPTY. An empty standard name matches nothing and lists
--     as a blank row; a name with a stray space would never equal the trimmed
--     project name it was meant to standardise. `btrim` strips spaces only,
--     where JavaScript's `trim` strips every kind of whitespace, so the app's
--     rule (src/state/validation.ts, the slice) is the STRICTER of the two and
--     nothing the app writes can reach this CHECK.
--   * UNIQUE IGNORING CASE, as an index on `lower(name)`. "Upload Hub" and
--     "Upload HUB" on one list would make the list itself the drift it exists
--     to measure. The app refuses the same pair first, with `toLowerCase()`.
--     The two folds agree on every name in Latin script; they can part on a
--     handful of special cases (a dotted capital I under a Turkish collation),
--     and there the index is the backstop. A violation is SQLSTATE 23505,
--     which db/api.ts narrows to a 400.
--
-- CREATED EMPTY. There is nothing to backfill: which names are standard is a
-- decision, not something derivable from the projects, and the user makes it
-- in the Data page panel. `migrateV13toV14` (src/state/migrations.ts) and
-- db/sqliteSource.ts present the same empty list.
--
-- FORWARD-ONLY, LIKE EVERY MIGRATION IN THIS CHAIN, and folded back into
-- db/schema.sql.
CREATE TABLE project_name (
  id   text    PRIMARY KEY,
  seq  integer NOT NULL UNIQUE,
  name text    NOT NULL,
  CONSTRAINT project_name_name_trimmed CHECK (name <> '' AND name = btrim(name))
);

CREATE UNIQUE INDEX project_name_name_lower_key ON project_name (lower(name));

-- THE STORE STEPS ITS OWN SCHEMA VERSION, as 0005 and 0006 did and for the same
-- reason: writeSnapshot clears every table in CLEAR_ORDER -- `project_name` now
-- among them -- and re-inserts from the client's AppState. A tab still running
-- the v13 bundle has no `projectNames` at all, so its next autosave would erase
-- the whole list. db/store.ts refuses a write whose schemaVersion is below
-- meta.schema_version (StaleSchemaError, a recoverable 409), and this line is
-- what moves meta the moment the table exists rather than whenever a v14 client
-- happens to write first. db/wire.ts refuses a missing `projectNames` too, so a
-- v13 body is stopped twice.
--
-- On a brand-new database there is no meta row yet and this updates nothing;
-- db/seed.sql already says 14.
UPDATE meta SET schema_version = 14 WHERE schema_version < 14;
