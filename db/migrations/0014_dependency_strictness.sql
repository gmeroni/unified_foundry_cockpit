-- Per-link strictness: each Timelines dependency may say, for itself, whether
-- its successor keeps the gap when the predecessor moves ('strict') or moves
-- only when the link breaks ('flexible'). NULL means "follow the board": the
-- board's dependency_mode, read at the moment a cascade runs, with 'none' (record
-- only) still winning over any value here.
--
-- NULLABLE, NO BACKFILL, NO schema_version STEP. A preview deployment shares
-- production's database and migrates it on first boot (README, "Deploying";
-- see 0012), while production still runs code that never reads this column and
-- never writes it. Every link that code creates in the meantime is NULL, which
-- is exactly what its author meant: behave as the board does. A backfill would
-- have to pick a value for links that already follow the board, and would then
-- freeze them when the board's mode changes. A NOT NULL or a default would break
-- the old code's INSERTs. And tl_dependency belongs to db/timelines*.ts, outside
-- the snapshot, so schema_version does not move (0011 says why).
--
-- The CHECK is named like 0011's constraints and allows NULL by SQL's own rule
-- (a CHECK that evaluates to NULL passes).
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql. 0013 belongs to
-- another branch.
ALTER TABLE tl_dependency
  ADD COLUMN strictness text NULL
  CONSTRAINT tl_dependency_strictness_known CHECK (strictness IN ('flexible', 'strict'));
