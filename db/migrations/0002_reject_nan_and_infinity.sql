-- Close the hole `CHECK (x >= 0)` leaves open in Postgres.
--
-- Postgres orders float8 as  -Infinity < ... < Infinity < NaN, so BOTH
-- `'NaN' >= 0` and `'Infinity' >= 0` are TRUE and every lower-bound CHECK in
-- 0001 lets them through. Under SQLite STRICT the equivalent value could not
-- arrive at all: `{"fte": "NaN"}` was TEXT in a REAL column and was rejected by
-- the storage engine. On Postgres the `::double precision[]` cast in
-- db/snapshot.ts's write path parses it happily, so a single NaN cell would
-- reach computeCost and NaN every euro in every view -- and persist, for every
-- user, until someone found it. Verified before this migration was written: a
-- `fte` of "NaN" was accepted and stored.
--
-- `x < 'Infinity'` is one comparison that rejects both, because NaN sorts ABOVE
-- Infinity so `NaN < Infinity` is FALSE. NULL stays NULL, so the nullable
-- columns are unaffected. -Infinity is already refused by the `>= 0` bounds.
--
-- One constraint per column rather than one per table: the error names the
-- column that was wrong.
--
-- project.secondary_pct is deliberately absent. Its `<= 100` upper bound already
-- rejects NaN and Infinity, and re-stating that would be a second way to say the
-- same thing.

ALTER TABLE rate_config
  ADD CONSTRAINT rate_config_baseline_threshold_md_finite CHECK (baseline_threshold_md < 'Infinity'::double precision),
  ADD CONSTRAINT rate_config_baseline_rate_finite         CHECK (baseline_rate         < 'Infinity'::double precision),
  ADD CONSTRAINT rate_config_flex_simple_rate_finite      CHECK (flex_simple_rate      < 'Infinity'::double precision),
  ADD CONSTRAINT rate_config_flex_premium_rate_finite     CHECK (flex_premium_rate     < 'Infinity'::double precision),
  ADD CONSTRAINT rate_config_new_flex_simple_rate_finite  CHECK (new_flex_simple_rate  < 'Infinity'::double precision),
  ADD CONSTRAINT rate_config_new_flex_premium_rate_finite CHECK (new_flex_premium_rate < 'Infinity'::double precision);

ALTER TABLE allocation
  ADD CONSTRAINT allocation_fte_finite CHECK (fte < 'Infinity'::double precision);

ALTER TABLE sow
  ADD CONSTRAINT sow_override_value_finite CHECK (override_value < 'Infinity'::double precision);

ALTER TABLE project
  ADD CONSTRAINT project_client_estimate_finite CHECK (client_estimate < 'Infinity'::double precision);

ALTER TABLE estimate_row
  ADD CONSTRAINT estimate_row_rate_override_finite CHECK (rate_override < 'Infinity'::double precision);

ALTER TABLE estimate
  ADD CONSTRAINT estimate_fte_finite CHECK (fte < 'Infinity'::double precision);
