-- One durable row per committed Financials snapshot write: the audit trail
-- PR #87 left as its follow-up.
--
-- WHY. Financials keeps no version history and no author column. Since #87
-- every successful write logs one `[state] write` line (db/api.ts `logWrite`),
-- but a log line lives only as long as the platform keeps logs. This table
-- keeps the same facts, written INSIDE the transaction that commits the write
-- (db/store.ts `write`), so a write and its record commit or roll back together.
--
-- WHAT A ROW HOLDS, and what it never does:
--   * `revision`, the revision the write produced, and `basis`, the stored
--     revision the change was measured against (NULL when nothing was stored,
--     or for a caller that measured nothing);
--   * `actor_sub`, the `app_user` key of the session that sent it (NULL for an
--     embedded caller: tests, scripts). Not a foreign key, for `updated_by`'s
--     reason in 0003: deleting a person must not rewrite history;
--   * `units`, the change as `changeUnits` names it (src/state/pageOwnership.ts):
--     category labels such as "the rate card", a JSON array, or NULL when the
--     write was not measured. NEVER a submitted value, so the table holds no
--     client figures;
--   * `exact`, whether `units` describe exactly this write (revision = basis+1).
--
-- An identity key rather than `revision`: a point-in-time restore can bring
-- revisions back, and an audit insert must never be the reason a save fails.
--
-- OUTSIDE THE SNAPSHOT AND OUTSIDE CLEAR_ORDER, like `app_user`: no write path
-- clears it, and schema_version does not move. No retention yet: rows are a
-- few hundred bytes; a purge is a decision for later, not a default.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql. A preview
-- deployment shares production's database and creates this table on first
-- boot; production's older code never reads or writes it, so writes made by
-- it while a preview is live leave no row (the log line still exists).
CREATE TABLE state_write_log (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  written_at text    NOT NULL,
  revision   integer NOT NULL,
  basis      integer,
  actor_sub  text,
  units      jsonb,
  exact      boolean NOT NULL
);

CREATE INDEX state_write_log_written_at_idx ON state_write_log (written_at);
