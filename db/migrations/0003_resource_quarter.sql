-- Give the capacity ROSTER the quarter dimension its cells already had.
--
-- Weekly capacity was always quarter-safe: `allocation.week_key` is
-- `${YYYY-MM}-W${1..4}`, so two quarters cannot collide on a cell, and the
-- primary key is (resource_id, week_key). The roster was not. `resource` had no
-- quarter dimension at all, so every quarter rendered the same people, and
-- removing someone "from this quarter" deleted the person and EVERY quarter's
-- cells with them. The Team Capacity view has promised per-quarter staffing in
-- its own caption since it was written; this is the dimension that makes the
-- promise true.
--
-- WHY A TABLE RATHER THAN A DERIVATION FROM THE CELLS. `allocation` is SPARSE:
-- a missing cell means 0 FTE. So "on the roster this quarter, at 0 FTE" -- a
-- real state, and the one you are in the moment you add someone -- has no
-- representation in it, and deriving membership from "has at least one
-- allocation" would make clearing a person's last cell silently unstaff them.
--
-- `quarter_key` is plain `text NOT NULL` with no format constraint, exactly as
-- `project_wo.quarter_key` is. There is no quarter table to reference; 'Q3.26'
-- is the app's format, and db/wire.ts checks the type and not the shape for the
-- same reason it does not check woByQuarter's keys.
--
-- WHAT THIS TABLE DOES NOT ENFORCE, said out loud rather than assumed: the
-- invariant "an allocation exists only for a (resource, quarter) that has
-- membership" is NOT a constraint here. Expressing it needs
-- `quarterKeyOf(week_key)` -- a cross-row derivation a CHECK cannot do and a
-- trigger could. This schema has no triggers and does not grow one for this,
-- because the failure mode would be severe: a constraint violation on PUT is
-- narrowed to a 400 (db/api.ts), the client keeps the snapshot, and queueSave
-- re-sends the same rejected payload on every later edit -- one orphan row would
-- make a session permanently unsaveable. src/state/slices/capacity.ts is the
-- enforcement point, and src/engine/capacity.test.ts labels the gap.

CREATE TABLE resource_quarter (
  resource_id text    NOT NULL REFERENCES resource(id) ON DELETE CASCADE,
  quarter_key text    NOT NULL,
  seq         integer NOT NULL UNIQUE,
  PRIMARY KEY (resource_id, quarter_key)
);

-- ---------------------------------------------------------------------------
-- BACKFILL, and why it lives here rather than in the TypeScript ladder.
--
-- The browser NEVER migrates a snapshot read at boot: app/(cockpit)/layout.tsx
-- reads the store server-side and `adoptBootSnapshot` (src/state/persistence.ts)
-- hands it straight to `replaceAll`. src/state/migrations.ts runs only on the
-- import and fetch paths. So for every database that already holds a snapshot --
-- Neon, a COCKPIT_PGDATA directory, a TEST_DATABASE_URL -- THIS is the
-- migration, and without the backfill the app comes up with an empty roster in
-- every quarter and every grid blank.
--
-- THE RULE, which this repo writes in three places and which they must agree on:
--
--   every quarter a resource has at least one allocation in, plus
--   `meta.period_label` for a resource with no allocations at all.
--
-- The second clause is what makes it safe: nobody visible before the migration
-- is invisible after it. The other two copies are `migrateV9toV10` in
-- src/state/migrations.ts (imported JSON) and the derived table in
-- db/sqliteSource.ts (the pre-Postgres file); db/migration0003.test.ts pins the
-- first two against each other from one fixture.
--
-- On a FRESH database every statement below selects nothing: `resource` is
-- empty. db/seed.sql supplies its own membership rows.
--
-- The quarter arithmetic matches quarterKeyOf() in src/engine/time.ts exactly:
-- q = floor((mm - 1) / 3) + 1, and a two-digit year. Postgres integer division
-- truncates toward zero and mm - 1 is in [0, 11], so it IS floor here.
-- week_key is 'YYYY-MM-Wn', so substring(...,6,2) is MM, substring(...,3,2) is
-- YY, and substring(...,1,7) is the month key.

WITH from_allocations AS (
  SELECT a.resource_id,
         'Q' || (((substring(a.week_key, 6, 2))::integer - 1) / 3 + 1)::text
             || '.' || substring(a.week_key, 3, 2)  AS quarter_key,
         min(substring(a.week_key, 1, 7))           AS first_month
    FROM allocation a
   GROUP BY 1, 2
),
-- Disjoint from the above by construction (the NOT EXISTS), so UNION ALL rather
-- than UNION: there is no duplicate for a dedupe to remove, and the primary key
-- is the backstop if that reasoning is ever wrong.
from_period AS (
  SELECT r.id                                      AS resource_id,
         m.period_label                            AS quarter_key,
         (SELECT min(month_key) FROM period_month) AS first_month
    FROM resource r
   CROSS JOIN meta m
   WHERE NOT EXISTS (SELECT 1 FROM allocation a WHERE a.resource_id = r.id)
),
membership AS (
  SELECT * FROM from_allocations
  UNION ALL
  SELECT * FROM from_period
)
INSERT INTO resource_quarter (resource_id, quarter_key, seq)
-- Ordered by the person's array position, then the quarter CHRONOLOGICALLY.
-- Ordering on quarter_key alone would be wrong across a year boundary --
-- 'Q1.27' < 'Q3.26' lexically -- so first_month carries the order and
-- quarter_key is only the tiebreak. `seq` is the AppState array index, so it
-- must start at 0 and have no gaps: assembleSnapshot reads ORDER BY seq.
SELECT m.resource_id,
       m.quarter_key,
       (row_number() OVER (ORDER BY r.seq, m.first_month, m.quarter_key) - 1)::integer
  FROM membership m
  JOIN resource r ON r.id = m.resource_id;
