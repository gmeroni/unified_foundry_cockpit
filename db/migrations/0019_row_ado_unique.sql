-- One live row per DevOps work item per board. Until now `(board_id, ado_id)`
-- was unique only in the applier (db/timelinesOps.ts checkRow, adoTaken): a
-- restore, the importer or any second writer could put the same work item on
-- two live rows, and the database said nothing. This makes the rule the
-- database's.
--
-- PARTIAL: only live rows with an ADO id count. A soft-deleted row keeps its
-- link (a restore brings it back), and a row with no link is never a duplicate.
-- Different boards may share a work item.
--
-- THE PRE-CHECK FAILS LOUDLY. A live database that already holds a duplicate
-- would make CREATE UNIQUE INDEX fail with a bare "could not create unique
-- index"; the block below fails first, naming how many pairs there are and the
-- first few (board id, ADO id, row numbers), so the fix is obvious: unlink all
-- but one row of each pair in the app, then deploy again. Migrations run in a
-- transaction (db/pg.ts applyMigrations), so a refused run leaves nothing
-- behind and is retried on the next boot.
--
-- NO schema_version STEP. tl_row belongs to db/timelines*.ts, outside the
-- AppState snapshot, so schema_version does not move (0011 says why).
--
-- PRODUCTION'S OLDER CODE under this index: a preview migrates production's
-- database on first boot (README, "Deploying"). The older applier already
-- refuses a duplicate on create and update; a restore that would duplicate
-- becomes a constraint error, which the applier turns into a rejection, never
-- a 500 (db/timelinesOps.ts, "A CONSTRAINT ERROR IS A REJECTION"). The older
-- importer would fail an import that carries a duplicate, where the new one
-- drops the second link with a warning.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql.
DO $$
DECLARE
  pairs   integer;
  example text;
BEGIN
  SELECT count(*),
         string_agg(format('board %s, ADO %s, rows #%s', board_id, ado_id, nums), '; ')
    INTO pairs, example
    FROM (
      SELECT board_id, ado_id, string_agg(num::text, ', #' ORDER BY num) AS nums
        FROM tl_row
       WHERE ado_id IS NOT NULL AND deleted_at IS NULL
       GROUP BY board_id, ado_id
      HAVING count(*) > 1
       ORDER BY board_id, ado_id
       LIMIT 5
    ) dup;
  IF pairs > 0 THEN
    SELECT count(*) INTO pairs
      FROM (
        SELECT 1 FROM tl_row
         WHERE ado_id IS NOT NULL AND deleted_at IS NULL
         GROUP BY board_id, ado_id
        HAVING count(*) > 1
      ) d;
    RAISE EXCEPTION '0019_row_ado_unique: % DevOps work item(s) are linked to more than one live row of the same board (first: %). Unlink all but one row of each, then deploy again.', pairs, example;
  END IF;
END $$;

CREATE UNIQUE INDEX tl_row_board_ado_key ON tl_row (board_id, ado_id)
  WHERE ado_id IS NOT NULL AND deleted_at IS NULL;
