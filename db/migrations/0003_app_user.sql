-- Who may read and write the cockpit. Phase 6 replaces one shared password with
-- named Auth0 identities, and this is the half of that which is ours.
--
-- AUTH0 OWNS IDENTITY; THIS TABLE OWNS AUTHORISATION. Auth0's own RBAC is a
-- paid feature (Essentials, from $35/mo) and is deliberately unused. Roles here
-- are domain logic -- who may change 23 client projects' euro figures -- so they
-- belong in the schema of record beside the data they govern, where a migration
-- and a code review are what change them.
--
-- FORWARD-ONLY, LIKE EVERY MIGRATION IN THIS CHAIN, and folded back into
-- db/schema.sql so that file still describes the store after every migration.
-- db/schemaParity.test.ts compares the two catalogue-for-catalogue -- columns in
-- ordinal order, constraints BY NAME, indexes -- so the DDL below and the block
-- in schema.sql have to be identical in effect, not merely equivalent.
--
-- THIS FILE WAS REWRITTEN RATHER THAN SUPERSEDED BY AN 0004, AND HERE IS THE
-- EVIDENCE THAT IT WAS SAFE TO. Forward-only protects migrations that have RUN;
-- a rewrite is only a lie if some database already recorded this id. Measured
-- against the live Neon branch on 2026-09-10, read-only:
--
--     SELECT id FROM schema_migrations ORDER BY id
--       -> 0001_initial_schema, 0002_reject_nan_and_infinity
--     app_user in information_schema.tables -> false
--
-- So `app_user` has never existed anywhere but in an unmerged WIP commit, and
-- the alternative -- shipping CREATE TABLE with the wrong CHECK list followed by
-- an 0004 that drops the constraint and adds two columns -- would be archaeology
-- of a table that was never built. If you are reading this and `0003_app_user`
-- IS recorded in a database you care about, the rewrite reached you too late:
-- add an 0004 instead.
--
-- FOUR STATES, NOT THREE, AND THE FOURTH IS THE POINT. An earlier draft of this
-- table had `CHECK (role IN ('admin','editor','viewer'))` and a default of
-- `viewer`, which is correct ONLY if the tenant admits nobody by accident. This
-- deployment has OPEN SELF-REGISTRATION on a PUBLIC production URL, so
-- "everyone Auth0 lets in may read" means "everyone on the internet may read 23
-- client projects with euro contract values". `pending` is the state that makes
-- open registration survivable: a new sign-in lands there, and `pending`
-- satisfies no requirement at all (db/roles.ts ranks it below `viewer`, and
-- nothing in the app ever requires it).
--
-- `revoked_at` IS NOT A ROLE, and that is deliberate. Demoting a revoked person
-- to `pending` would put them back in the admin panel's "awaiting approval"
-- queue, where the next admin would read them as a new sign-up rather than as
-- someone deliberately shut off -- and `ensureAppUser`'s conflict path would
-- have no way to tell the difference either. A separate timestamp survives every
-- later sign-in, records WHEN, and gives the authorisation check a second,
-- independent reason to refuse: a stranger has to get past `pending` AND past
-- `revoked_at IS NULL` to reach a byte of client data.
--
-- WHY THERE IS NO SEED ROW. The obvious convenience -- insert the first admin
-- here -- would need a `sub`, and a `sub` is minted by Auth0 when a person
-- first signs in. Hard-coding one would either be a value from the developer's
-- own tenant (wrong everywhere else) or a placeholder that grants admin to
-- nobody and looks like it grants it to someone. `COCKPIT_BOOTSTRAP_SUB` is
-- checked at row creation instead, and `npm run role` is the remedy when it was
-- unset or wrong; README.md's runbook has the order and the failure modes.
--
-- NO EXPLICIT CONSTRAINT NAMES, and that is a deliberate reading of the parity
-- test rather than an omission. Postgres auto-names `app_user_pkey` and
-- `app_user_role_check` deterministically from the table and column, and both
-- sides declare the same columns in the same order, so both sides get the same
-- names. 0002 named its constraints explicitly because it was an `ALTER TABLE`
-- adding six CHECKs to an existing table, where the auto-generated suffixes
-- (`_check`, `_check1`, ...) depend on what is already there. A fresh
-- `CREATE TABLE` has no such ambiguity. Verified by the parity test, not by
-- this paragraph.

CREATE TABLE app_user (
  sub          text PRIMARY KEY,
  email        text,
  role         text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer', 'pending')),
  created_at   text NOT NULL,
  updated_at   text NOT NULL,
  updated_by   text,
  last_seen_at text,
  revoked_at   text
);
