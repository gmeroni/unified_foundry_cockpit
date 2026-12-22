-- Board versions: the Project Planning time machine (RQ-0004). One row is the
-- whole editable state of one board as it stood just BEFORE an editing session
-- began -- board fields, live rows, dependencies and quotation links -- kept
-- for 30 days so the board can be put back to it.
--
-- WHY A FULL COPY, NOT A REPLAY OF tl_change. A delete is logged with no
-- before-image (`fields: {}`, `after: null`), a board created before the 90-day
-- change window has no create entries at all, and a replay would have to know
-- every op kind forever. A full copy is self-contained: restoring it is a diff
-- of two states, fed through the ordinary op applier (db/timelinesVersions.ts).
--
-- CALLED "version", NOT "snapshot", so it cannot be confused with the AppState
-- snapshot of db/snapshot.ts. It belongs to db/timelines*.ts, outside that
-- snapshot, so schema_version does not move (0011 says why).
--
-- WHEN ONE IS TAKEN. Under the board lock, by the batch that opens a session:
-- the board's latest tl_change is missing, by another actor, or older than 30
-- minutes. Only a batch that bumps the board's rev keeps its version. A restore
-- always takes one first (reason 'restore'), so a restore can itself be undone.
--
-- TIMESTAMPS ARE ISO TEXT, as everywhere in 0011; ordering by text orders by
-- time. No floating-point column: the counts are integers and the payload is
-- the same JSON shapes the API already serves.
--
-- PAYLOAD IS jsonb. A 300-row board is about 100 KB raw and TOAST compresses it
-- to roughly a third. The purge (db/timelinesOps.ts purgeExpired) hard-deletes
-- versions older than 30 days, which bounds the table by age; reads filter on
-- the same cutoff, so a quiet board never shows an older one.
--
-- ON DELETE CASCADE from tl_board: when the purge hard-deletes a board, its
-- versions go with it.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql. A preview
-- deployment shares production's database and creates this table on first boot
-- (README, "Deploying"); production's older code never reads or writes it.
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
