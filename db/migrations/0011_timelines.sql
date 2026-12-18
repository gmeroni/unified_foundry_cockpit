-- Timelines: the planning and Gantt module's own store. Boards, their rows
-- (groups, items, sub-items), dependencies, baselines, the people they name, the
-- quotations a board is linked to, and the change feed that keeps several open
-- tabs in step.
--
-- OUTSIDE THE SNAPSHOT, ALL OF IT. That is the design, so it comes first.
-- writeSnapshot (db/snapshot.ts) deletes and re-inserts every table in
-- CLEAR_ORDER on every autosave, trusting the client's whole AppState. A planning
-- board edited by several people at once cannot live like that: one stale tab
-- would erase everybody else's edits, and every keystroke in a 500-row plan would
-- re-send the whole cockpit. So these tables are owned by db/timelines*.ts and
-- written row by row through /api/timelines, under a per-board row lock, and
-- db/snapshot.test.ts names every one of them in NOT_IN_THE_SNAPSHOT. No
-- schema_version step, for the same reason.
--
-- ONE ROW TABLE FOR THREE LEVELS (tl_row.level 1 = group, 2 = item, 3 =
-- sub-item), because that is how the planning tool this replaces stores a plan
-- and because a dependency may point at a group as well as at an item: one
-- table gives every row one id space, one `num` sequence per board and one
-- foreign key for tl_dependency. A level-1 row has no parent; every other row
-- has one (tl_row_level_parent).
--
-- NO FOREIGN KEY TO project. tl_board_quotation.project_id names a quotation by
-- its id, and writeSnapshot DELETEs every `project` row on every autosave before
-- re-inserting it: a cascade would wipe every link each time, and a plain key
-- would make every autosave fail. The same choice plan_link.plan_id made in
-- 0008. A link whose quotation has gone is shown as such and never refused.
--
-- people (tl_person) ARE NAMES, NEVER ADDRESSES. Timelines plans by owner, so it
-- stores the names a plan already shows -- and nothing else about a person: no
-- email, no Auth0 sub. PRODUCT.md records this as the one argued exception to
-- "stores no people". Who made a change is tl_change.actor, an app_user sub,
-- resolved to a display name when read.
--
-- OWNERS, CO-OWNERS AND LEADS ARE KEYS TO tl_person, ON DELETE SET NULL. A board
-- batch checks a person exists without locking the workspace, so a person.delete
-- racing an assignment could otherwise leave a row naming nobody; the key turns
-- that race into an empty owner the next poll shows, never a dangling id.
--
-- CONCURRENCY. tl_board.rev and tl_workspace.rev are counters bumped once per
-- committed batch while the batch holds that row FOR UPDATE, so commit order and
-- rev order are the same order and a poller reading `rev > n` never skips a
-- change (a bigserial would not promise that). tl_op remembers each batch's
-- client-chosen id so a retried batch is answered, not applied twice.
--
-- TYPES FOLLOW THE HOUSE RULES. Timestamps are app-written ISO text (gen-types
-- has no timestamp mapping). Plan dates are SQL `date`, read back as
-- 'YYYY-MM-DD' text by db/pg.ts. Man-days are INTEGER TENTHS (effort 0.5 MD is
-- 5): db/schemaParity.test.ts pins the number of floating-point money columns,
-- and an estimate is not money. Tags are one `;`-joined text, as the source
-- tool stores them.
--
-- SOFT DELETION. Rows and boards carry deleted_at so an undo or a restore within
-- 30 days is a write, not a re-creation; db/timelinesOps.ts purges older ones.
-- tl_row_board_num_key only covers live rows, so a deleted row's number is free.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql.
CREATE TABLE tl_workspace (
  id           text    PRIMARY KEY,
  rev          integer NOT NULL DEFAULT 0,
  timezone     text    NOT NULL DEFAULT 'Europe/Rome',
  ado_base_url text,
  updated_at   text    NOT NULL,
  CONSTRAINT tl_workspace_singleton CHECK (id = 'default'),
  CONSTRAINT tl_workspace_rev_non_negative CHECK (rev >= 0)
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
  CONSTRAINT tl_dependency_pair_key UNIQUE (pred_id, succ_id),
  CONSTRAINT tl_dependency_not_self CHECK (pred_id <> succ_id),
  CONSTRAINT tl_dependency_type_known CHECK (type IN ('FS', 'SS', 'FF', 'SF')),
  CONSTRAINT tl_dependency_lag_range CHECK (lag_days BETWEEN -365 AND 365)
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
