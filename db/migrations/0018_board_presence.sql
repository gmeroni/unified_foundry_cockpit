-- Board presence (RQ-0022): who else has a plan open, and which task they have
-- selected. One row per open TAB, not per person: a person with two tabs on a
-- plan has two rows, and the read (db/timelinesPresence.ts) shows one entry per
-- person, the most recent. The change feed route upserts the row on every call
-- (`tab`, `row` query parameters), so `seen_at` is the tab's last poll.
--
-- EPHEMERAL. A row older than 30 s does not count as present; the retention
-- purge (server/timelines/retention.ts) hard-deletes rows older than a day.
-- Nothing else reads the table, and losing it loses nothing but a few seconds
-- of initials in the toolbar.
--
-- TIMESTAMPS ARE ISO TEXT, as every tl_* time column (0011 says why).
-- `user_sub` is the app_user sub; the display name is derived at read time,
-- like the activity log's, and no email ever leaves the server.
--
-- It belongs to db/timelines*.ts, outside the AppState snapshot, so
-- schema_version does not move (0011 says why).
--
-- ON DELETE CASCADE from tl_board: a purged board takes its presence with it.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql. A preview
-- deployment shares production's database and creates this table on first boot
-- (README, "Deploying"); production's older code never reads or writes it.
CREATE TABLE tl_presence (
  board_id text NOT NULL REFERENCES tl_board (id) ON DELETE CASCADE,
  tab_id   text NOT NULL,
  user_sub text NOT NULL,
  row_id   text NULL,
  seen_at  text NOT NULL,
  CONSTRAINT tl_presence_pkey PRIMARY KEY (board_id, tab_id)
);

CREATE INDEX tl_presence_board_seen_idx ON tl_presence (board_id, seen_at);
