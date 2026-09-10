-- Who may write the cockpit. Phase 6 replaces one shared password with named
-- Auth0 identities, and this is the half of that which is ours.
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
-- NO EXPLICIT CONSTRAINT NAMES, and that is a deliberate reading of the parity
-- test rather than an omission. Postgres auto-names `app_user_pkey` and
-- `app_user_role_check` deterministically from the table and column, and both
-- sides declare the same columns in the same order, so both sides get the same
-- names. 0002 named its constraints explicitly because it was an `ALTER TABLE`
-- adding six CHECKs to an existing table, where the auto-generated suffixes
-- (`_check`, `_check1`, ...) depend on what is already there. A fresh
-- `CREATE TABLE` has no such ambiguity. Verified by the parity test, not by
-- this paragraph.
--
-- WHY THERE IS NO SEED ROW. The obvious convenience -- insert the first admin
-- here -- would need a `sub`, and a `sub` is minted by Auth0 when a person
-- first signs in. Hard-coding one would either be a value from the developer's
-- own tenant (wrong everywhere else) or a placeholder that grants admin to
-- nobody and looks like it grants it to someone. `npm run role` is the explicit
-- act instead; README.md's runbook has the order.

CREATE TABLE app_user (
  sub        text PRIMARY KEY,
  email      text,
  role       text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  created_at text NOT NULL,
  updated_at text NOT NULL,
  updated_by text
);
