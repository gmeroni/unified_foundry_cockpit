-- Delivery plans: which quotations belong to which plan, and the imported files
-- those plans come from.
--
-- THREE TABLES, AND THEY ARE TWO KINDS OF THING. That difference is the
-- design, so it comes first.
--
--   plan_link      SNAPSHOT CONTENT. A person's decision ("this quotation is
--                  delivered by that plan"), edited in the app, autosaved with
--                  the rest of AppState (`AppState.planLinks`), cleared and
--                  re-inserted by writeSnapshot like every collection. It is
--                  in db/snapshot.ts's CLEAR_ORDER.
--   devops_tag_rule SNAPSHOT CONTENT, like plan_link. A person's ruling ("the
--                  DevOps tag `PMO/SM` counts as project name X", or "as not
--                  project work"), edited in the app and autosaved with the rest
--                  (`AppState.tagRules`). In CLEAR_ORDER.
--   source_import  NOT SNAPSHOT CONTENT. A file somebody uploaded, kept as it
--                  arrived. Append-only, owned by this migration and by
--                  db/sources.ts, and OUTSIDE CLEAR_ORDER exactly as `app_user`
--                  is -- db/snapshot.test.ts names it in NOT_IN_THE_SNAPSHOT.
--
-- WHY source_import IS NOT IN THE SNAPSHOT. Three failures, each one real for a
-- table in the snapshot and none possible for one outside it.
--
--   * AUTOSAVE WOULD RE-SEND IT. The app saves the whole AppState every few
--     seconds. An import is a few hundred kilobytes of JSON; riding along it
--     would multiply every save's payload by that and make the 2 MB request cap
--     a limit on how many plans the cockpit can remember.
--   * DATA -> IMPORT AND RESET WOULD ERASE IT. Both replace the AppState
--     wholesale. A plan export is not something a person can re-create by
--     re-importing a cockpit backup; it is gone until someone uploads it again.
--   * A STALE TAB WOULD ERASE IT, which is the incident db/snapshot.ts
--     describes under `LockedMeta`: writeSnapshot trusts the client's AppState,
--     and a client that never heard of a collection sends none of it.
--
-- plan_link is the opposite case and is in the snapshot on purpose: it is small,
-- it is edited alongside the quotations it points at, and a link must disappear
-- WITH its quotation, which `ON DELETE CASCADE` does and a separate store could
-- not.
--
-- devops_tag_rule is in the snapshot for the first two of those reasons: a few
-- rows, a person's edit made in the app, saved with everything else. The third
-- does not apply to it (it points at no table), and the stale-tab argument above
-- covers it exactly as it covers plan_link: a tab that never heard of `tagRules`
-- sends none, and writeSnapshot, which trusts the client, would erase every
-- ruling. Being in CLEAR_ORDER and in the wire's refusal of a missing collection
-- is what stops that.
--
-- plan_link, modelled on resource_quarter (0003):
--
--   project_id  the quotation. CASCADE, as every child of `project`.
--   plan_id     the planning tool's own project uid (`PlanProject.id`,
--               src/domain/plan.ts). NO FOREIGN KEY, because the plans live in
--               a JSON payload, not in a table, and because a plan that vanishes
--               from the next export must not turn every autosave into a 400.
--               A link to a plan that is no longer in the latest import is
--               shown as such (the view's job) and is never refused.
--   seq         the AppState array position, as on every table.
--   PRIMARY KEY (project_id, plan_id): many-to-many, the pair unique.
--
-- ONE CONSTRAINT beyond the key: plan_id is trimmed and non-empty. An empty id
-- matches no plan and lists as a blank row. `btrim` strips spaces only where
-- JavaScript's `trim` strips every kind of whitespace, so the app's rule
-- (src/state/validation.ts) is the stricter and nothing the app writes can reach
-- this CHECK; it is a backstop, as project_name's is.
--
-- devops_tag_rule:
--
--   tag           the DevOps tag as it is spelled, trimmed and whitespace-
--                 collapsed (`normaliseProjectName`, src/derive/projectNames.ts).
--                 PRIMARY KEY. The app's identity is the tag's KEY
--                 (`projectNameKey`: case folded as well), so "PMO/SM" and
--                 "pmo/sm" are ONE rule. That is validation.ts's refusal and not
--                 an index here: a case-folding index would be a second source
--                 of truth for what the key is. The key here is the exact text.
--   project_name  the project name the tag counts under, or NULL for "not
--                 project work". NO FOREIGN KEY: project names are open strings
--                 (a quotation's `project_name` is free text), and a rule to a
--                 name that no longer exists is shown as stale by the view,
--                 never refused. Removing a project prunes nothing here.
--   seq           the AppState array position, as on every table.
--
-- Two CHECKs, backstops as plan_link's is: tag is trimmed and non-empty, and
-- project_name is trimmed and non-empty WHEN PRESENT. NULL is the one way to say
-- "not project work"; an empty string is a bug, not a second spelling of it.
--
-- source_import:
--
--   id            a nanoid, like every entity.
--   kind          'plan' (the planning tool's HTML export) or 'devops' (the
--                 DevOps CSV extract). A CHECK list and not a lookup table, for
--                 the reason `app_user.role` gives: nothing generates from it.
--   imported_at   `text`, an ISO 8601 timestamp WRITTEN BY THE APP, and not
--                 `timestamptz` or a DEFAULT now(). The repo has a recorded
--                 incident with driver-parsed dates (db/pg.ts `keepDateText`):
--                 the Neon driver parsed a Postgres date into a JavaScript Date
--                 inside a batch, the Date was serialised back with the
--                 server's time zone, and a save answered 400. A timestamptz is
--                 the same trap, wider. Here the value is the `asOf` of every
--                 burn figure computed from the import (src/domain/plan.ts), so
--                 it must come back byte for byte as written, and text does.
--                 It sorts correctly as text because it is always
--                 `YYYY-MM-DDTHH:MM:SS.sssZ`, as `meta.created_at` is.
--   imported_by   the uploader's `app_user.sub`, or NULL. NOT a foreign key,
--                 for the reason `app_user.updated_by` is not: removing a user
--                 must not delete or rewrite what they uploaded.
--   source_label  the uploaded file's name, shown beside the import date.
--   payload_hash  sha256 of the payload's canonical JSON (db/sources.ts).
--                 UNIQUE, so uploading the same file twice is a conflict the
--                 route answers 200 { duplicate: true } rather than a second
--                 row that would put a burn-history sample on the chart for no
--                 new information. The hash is of the PAYLOAD, not the file:
--                 the same export saved again under another name is a duplicate.
--   payload       `jsonb`, the parsed PlanExport / DevopsExport. NOT the raw
--                 file: the parsers (src/plans) are the only code that reads a
--                 raw file, and what is kept is what they accepted.
--
-- The index on (kind, imported_at DESC) serves the one query there is: the
-- newest imports of one kind.
--
-- CREATED EMPTY. There is nothing to backfill: no plan was ever linked, no tag
-- was ever ruled on and no file was ever imported.
--
-- FORWARD-ONLY, LIKE EVERY MIGRATION IN THIS CHAIN, and folded back into
-- db/schema.sql.
CREATE TABLE plan_link (
  project_id text    NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  plan_id    text    NOT NULL,
  seq        integer NOT NULL UNIQUE,
  PRIMARY KEY (project_id, plan_id),
  CONSTRAINT plan_link_plan_id_trimmed CHECK (plan_id <> '' AND plan_id = btrim(plan_id))
);

CREATE TABLE devops_tag_rule (
  tag          text    PRIMARY KEY,
  project_name text,
  seq          integer NOT NULL UNIQUE,
  CONSTRAINT devops_tag_rule_tag_trimmed CHECK (tag <> '' AND tag = btrim(tag)),
  CONSTRAINT devops_tag_rule_project_name_trimmed
    CHECK (project_name IS NULL OR (project_name <> '' AND project_name = btrim(project_name)))
);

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

-- THE STORE STEPS ITS OWN SCHEMA VERSION, as 0005, 0006 and 0007 did and for the
-- same reason: writeSnapshot clears every table in CLEAR_ORDER -- `plan_link` and
-- `devops_tag_rule` now among them -- and re-inserts from the client's AppState. A tab still running
-- the v14 bundle has no `planLinks` or `tagRules` at all, so its next autosave would erase
-- every link and every ruling. db/store.ts refuses a write whose schemaVersion is below
-- meta.schema_version (StaleSchemaError, a recoverable 409), and this line is
-- what moves meta the moment the table exists rather than whenever a v15 client
-- happens to write first. db/wire.ts refuses a missing `planLinks` or `tagRules` too, so a
-- v14 body is stopped twice.
--
-- On a brand-new database there is no meta row yet and this updates nothing;
-- db/seed.sql already says 15.
UPDATE meta SET schema_version = 15 WHERE schema_version < 15;
