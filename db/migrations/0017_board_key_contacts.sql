-- UF Key Contacts (RQ-0018): the person who owns each kind of work on a board,
-- Functional, Backend and Frontend, in place of the single board "Lead". One
-- person per role, one person may fill several roles; the roles are a fixed set
-- (TL_KEY_CONTACT_ROLES in src/domain/timelines.ts). Each is a column, not a
-- child table, so every board-field path already covers it: the field-level
-- board.update merge, the feed, activity, the time machine, the export and the
-- duplicate copy.
--
-- ON DELETE SET NULL like lead_id: db/timelinesOps.ts personDelete reassigns or
-- clears them before the person goes, so the foreign key is only the backstop.
--
-- NULLABLE, NO DEFAULT, NO BACKFILL, NO schema_version STEP (0014 says why: a
-- preview migrates production's database on first boot while production's
-- code never reads or writes these columns). Every existing board starts with
-- three empty contacts: the owner decided the old Lead is not copied into any
-- role. tl_board belongs to db/timelines*.ts, outside the snapshot, so
-- schema_version does not move (0011 says why).
--
-- lead_id IS KEPT BUT NO LONGER READ. Production's current build still reads
-- and writes it until this build is promoted; a later migration drops it (and
-- the importer's write of it, db/timelinesImport.ts). Its values stay
-- recoverable until then.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql.
ALTER TABLE tl_board
  ADD COLUMN functional_contact_id text NULL REFERENCES tl_person (id) ON DELETE SET NULL,
  ADD COLUMN backend_contact_id    text NULL REFERENCES tl_person (id) ON DELETE SET NULL,
  ADD COLUMN frontend_contact_id   text NULL REFERENCES tl_person (id) ON DELETE SET NULL;
