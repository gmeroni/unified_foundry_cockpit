-- The Azure DevOps iteration path pattern (RQ-0005): one workspace setting an
-- admin edits next to the ADO base URL, with the tokens {yyyy}, {pp} and
-- {sprint}. The path itself is DERIVED from a row's start date by
-- src/engine/timelines/sprint.ts and never stored, so a date change can never
-- leave a stale path behind. The pattern is data, not code, because the root
-- and folder layout of the client's iteration tree are the client's.
--
-- NULLABLE, NO DEFAULT, NO BACKFILL, NO schema_version STEP (0014 says why: a
-- preview migrates production's database on first boot while production's
-- code never reads or writes the column). NULL means "no pattern": the Sprint
-- column still shows, the Iteration Path does not. tl_workspace belongs to
-- db/timelines*.ts, outside the snapshot, so schema_version does not move
-- (0011 says why).
--
-- The length cap matches the wire's NAME_MAX (db/timelinesWire.ts). Whether the
-- pattern carries {pp} and {sprint} is the wire's question, answered with a
-- sentence; the database only bounds the size.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql.
ALTER TABLE tl_workspace
  ADD COLUMN ado_iteration_pattern text NULL
  CONSTRAINT tl_workspace_ado_iteration_pattern_length CHECK (char_length(ado_iteration_pattern) <= 255);
