-- THE SEED DATASET: the demo data a fresh database starts from.
--
-- Loaded by db/store.ts into a new embedded database, and by scripts/gen-seed.mjs
-- to regenerate src/state/seed.generated.json (which is what the browser reads
-- when there is no server, and what resetToSeed() restores). ONE dataset, two
-- readers -- db/seed.test.ts fails if the fixture drifts from this file.
--
-- Ids are stable slugs, not nanoids: the same seed must produce the same store
-- every time. Project created_at values are load-bearing (they select the flex
-- rate tier -- see src/domain/rates.ts), so do not "tidy" them.
--
-- Generated once from the literal tables that used to live in src/state/seed.ts
-- (`npm run gen:seed -- --from-legacy-ts`); hand-edit from here on.

-- meta (1)
INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision) VALUES
  (1, 16, 'Unified Foundry Resource & Contract Cockpit', '2026-07-07T00:00:00.000Z', '2026-07-07T00:00:00.000Z', 'Q3.26', 0);

-- rate_config (1)
--
-- INVENTED, and every value is a round hundred so that it reads as illustrative
-- rather than as somebody's commercial terms. The names above were scrubbed on
-- 2026-09-10; this card was the last real thing in the file, and it is the one
-- `src/state/store.ts` imports at module scope -- so it shipped in a public
-- `/_next/static/` chunk that `server/auth/gate.ts` serves with no session.
--
-- The previous card was 420 / 833 / 520 / 1120 / 395 / 840, of which the first
-- four were the live day rates exactly. The last two were NOT flagged by
-- `npm run check:seed`, which tests for equality, and they were the live
-- 394 / 841 off by one euro -- a rounding, not a scrub, and readable as the
-- real rate by anyone who saw it. All six are replaced for that reason.
--
-- The demo's ARGUMENT is preserved, because it is the only thing here that
-- matters: new flex undercuts legacy flex in both tiers (450 < 500 simple is
-- avoided deliberately -- see below), premium is roughly double simple, and the
-- baseline rate sits under both. Deliberately NOT used: 450 and 960, which
-- README.md names as the dollar figures the real FX-corrected pair came from,
-- and 420, which was the real baseline budget.
INSERT INTO rate_config (id, currency, baseline_threshold_md, baseline_rate, flex_simple_rate, flex_premium_rate, new_flex_simple_rate, new_flex_premium_rate) VALUES
  (1, 'EUR', 400, 800, 500, 1100, 380, 900);

-- delivery_config (1)
--
-- One story point is one man-day until a person sets the real factor (Data &
-- Settings). burn_archive is empty and so has no section.
--
-- UPSERT, unlike rate_config's plain INSERT: migration 0009 inserts this one row
-- itself (databases that exist already need it), so the schema a seed lands on
-- already holds it.
INSERT INTO delivery_config (id, md_per_sp) VALUES
  (1, 1)
ON CONFLICT (id) DO UPDATE SET md_per_sp = EXCLUDED.md_per_sp;

-- period_month (3)
INSERT INTO period_month (seq, month_key) VALUES
  (0, '2026-07'),
  (1, '2026-08'),
  (2, '2026-09');

-- estimate_month (3)
INSERT INTO estimate_month (seq, month_key) VALUES
  (0, '2026-07'),
  (1, '2026-08'),
  (2, '2026-09');

-- skill_profile (9)
INSERT INTO skill_profile (id, seq, name, premium_flex, ord) VALUES
  ('sk-01', 0, 'Solution Architect', false, 0),
  ('sk-02', 1, 'Senior Engineer', false, 1),
  ('sk-03', 2, 'Engineer', true, 2),
  ('sk-04', 3, 'Junior Engineer', true, 3),
  ('sk-05', 4, 'Data Engineer', false, 4),
  ('sk-06', 5, 'Platform Engineer', false, 5),
  ('sk-07', 6, 'Test Engineer', false, 6),
  ('sk-08', 7, 'Squad Coordinator', false, 7),
  ('sk-09', 8, 'Demand Analyst', true, 8);

-- resource (12)
INSERT INTO resource (id, seq, name, area, skill_profile_id, ord) VALUES
  ('res-01', 0, 'Ada Whitfield', 'Platform', 'sk-01', 0),
  ('res-02', 1, 'Bruno Castellan', 'Platform', 'sk-02', 1),
  ('res-03', 2, 'Clara Nyberg', 'Platform', 'sk-03', 2),
  ('res-04', 3, 'Dmitri Halloran', 'Delivery', 'sk-04', 3),
  ('res-05', 4, 'Elena Fairbrook', 'Delivery', 'sk-05', 4),
  ('res-06', 5, 'Farid Lindqvist', 'Delivery', 'sk-06', 5),
  ('res-07', 6, 'Greta Ashworth', 'Delivery', 'sk-05', 6),
  ('res-08', 7, 'Hugo Marchetti', 'Delivery', 'sk-06', 7),
  ('res-09', 8, 'Ingrid Sollberg', 'Delivery', 'sk-06', 8),
  ('res-10', 9, 'Jonas Pemberton', 'Delivery', 'sk-07', 9),
  ('res-11', 10, 'Karin Oyelaran', 'Delivery', 'sk-07', 10),
  ('res-12', 11, 'Lucas Brennemann', 'Delivery', 'sk-08', 11);

-- allocation (142)
INSERT INTO allocation (resource_id, week_key, fte, seq) VALUES
  ('res-01', '2026-07-W2', 1, 0),
  ('res-01', '2026-07-W3', 1, 1),
  ('res-01', '2026-07-W4', 1, 2),
  ('res-01', '2026-08-W1', 1, 3),
  ('res-01', '2026-08-W2', 1, 4),
  ('res-01', '2026-08-W3', 1, 5),
  ('res-01', '2026-08-W4', 1, 6),
  ('res-01', '2026-09-W1', 1, 7),
  ('res-01', '2026-09-W2', 1, 8),
  ('res-01', '2026-09-W3', 1, 9),
  ('res-01', '2026-09-W4', 1, 10),
  ('res-02', '2026-07-W1', 1, 11),
  ('res-02', '2026-07-W2', 1, 12),
  ('res-02', '2026-07-W3', 1, 13),
  ('res-02', '2026-07-W4', 1, 14),
  ('res-02', '2026-08-W1', 1, 15),
  ('res-02', '2026-08-W2', 1, 16),
  ('res-02', '2026-08-W3', 1, 17),
  ('res-02', '2026-08-W4', 1, 18),
  ('res-02', '2026-09-W1', 1, 19),
  ('res-02', '2026-09-W2', 1, 20),
  ('res-02', '2026-09-W3', 1, 21),
  ('res-02', '2026-09-W4', 1, 22),
  ('res-03', '2026-07-W1', 1, 23),
  ('res-03', '2026-07-W2', 1, 24),
  ('res-03', '2026-07-W3', 1, 25),
  ('res-03', '2026-07-W4', 1, 26),
  ('res-03', '2026-08-W1', 1, 27),
  ('res-03', '2026-08-W2', 1, 28),
  ('res-03', '2026-08-W3', 1, 29),
  ('res-03', '2026-08-W4', 1, 30),
  ('res-03', '2026-09-W1', 1, 31),
  ('res-03', '2026-09-W2', 1, 32),
  ('res-03', '2026-09-W3', 1, 33),
  ('res-03', '2026-09-W4', 1, 34),
  ('res-04', '2026-07-W1', 1, 35),
  ('res-04', '2026-07-W2', 1, 36),
  ('res-04', '2026-07-W3', 1, 37),
  ('res-04', '2026-07-W4', 1, 38),
  ('res-04', '2026-08-W1', 1, 39),
  ('res-04', '2026-08-W2', 1, 40),
  ('res-04', '2026-08-W3', 1, 41),
  ('res-04', '2026-08-W4', 1, 42),
  ('res-04', '2026-09-W1', 1, 43),
  ('res-04', '2026-09-W2', 1, 44),
  ('res-04', '2026-09-W3', 1, 45),
  ('res-04', '2026-09-W4', 1, 46),
  ('res-05', '2026-07-W1', 1, 47),
  ('res-05', '2026-07-W2', 1, 48),
  ('res-05', '2026-07-W3', 1, 49),
  ('res-05', '2026-07-W4', 1, 50),
  ('res-05', '2026-08-W1', 1, 51),
  ('res-05', '2026-08-W2', 1, 52),
  ('res-05', '2026-08-W3', 1, 53),
  ('res-05', '2026-08-W4', 1, 54),
  ('res-05', '2026-09-W1', 1, 55),
  ('res-05', '2026-09-W2', 1, 56),
  ('res-05', '2026-09-W3', 1, 57),
  ('res-05', '2026-09-W4', 1, 58),
  ('res-06', '2026-07-W2', 1, 59),
  ('res-06', '2026-07-W3', 1, 60),
  ('res-06', '2026-07-W4', 1, 61),
  ('res-06', '2026-08-W1', 1, 62),
  ('res-06', '2026-08-W2', 1, 63),
  ('res-06', '2026-08-W3', 1, 64),
  ('res-06', '2026-08-W4', 1, 65),
  ('res-06', '2026-09-W1', 1, 66),
  ('res-06', '2026-09-W2', 1, 67),
  ('res-06', '2026-09-W3', 1, 68),
  ('res-06', '2026-09-W4', 1, 69),
  ('res-07', '2026-07-W1', 1, 70),
  ('res-07', '2026-07-W2', 1, 71),
  ('res-07', '2026-07-W3', 1, 72),
  ('res-07', '2026-07-W4', 1, 73),
  ('res-07', '2026-08-W1', 1, 74),
  ('res-07', '2026-08-W2', 1, 75),
  ('res-07', '2026-08-W3', 1, 76),
  ('res-07', '2026-08-W4', 1, 77),
  ('res-07', '2026-09-W1', 1, 78),
  ('res-07', '2026-09-W2', 1, 79),
  ('res-07', '2026-09-W3', 1, 80),
  ('res-07', '2026-09-W4', 1, 81),
  ('res-08', '2026-07-W1', 1, 82),
  ('res-08', '2026-07-W2', 1, 83),
  ('res-08', '2026-07-W3', 1, 84),
  ('res-08', '2026-07-W4', 1, 85),
  ('res-08', '2026-08-W1', 1, 86),
  ('res-08', '2026-08-W2', 1, 87),
  ('res-08', '2026-08-W3', 1, 88),
  ('res-08', '2026-08-W4', 1, 89),
  ('res-08', '2026-09-W1', 1, 90),
  ('res-08', '2026-09-W2', 1, 91),
  ('res-08', '2026-09-W3', 1, 92),
  ('res-08', '2026-09-W4', 1, 93),
  ('res-09', '2026-07-W1', 1, 94),
  ('res-09', '2026-07-W2', 1, 95),
  ('res-09', '2026-07-W3', 1, 96),
  ('res-09', '2026-07-W4', 1, 97),
  ('res-09', '2026-08-W1', 1, 98),
  ('res-09', '2026-08-W2', 1, 99),
  ('res-09', '2026-08-W3', 1, 100),
  ('res-09', '2026-08-W4', 1, 101),
  ('res-09', '2026-09-W1', 1, 102),
  ('res-09', '2026-09-W2', 1, 103),
  ('res-09', '2026-09-W3', 1, 104),
  ('res-09', '2026-09-W4', 1, 105),
  ('res-10', '2026-07-W1', 1, 106),
  ('res-10', '2026-07-W2', 1, 107),
  ('res-10', '2026-07-W3', 1, 108),
  ('res-10', '2026-07-W4', 1, 109),
  ('res-10', '2026-08-W1', 1, 110),
  ('res-10', '2026-08-W2', 1, 111),
  ('res-10', '2026-08-W3', 1, 112),
  ('res-10', '2026-08-W4', 1, 113),
  ('res-10', '2026-09-W1', 1, 114),
  ('res-10', '2026-09-W2', 1, 115),
  ('res-10', '2026-09-W3', 1, 116),
  ('res-10', '2026-09-W4', 1, 117),
  ('res-11', '2026-07-W1', 0.5, 118),
  ('res-11', '2026-07-W2', 0.5, 119),
  ('res-11', '2026-07-W3', 0.5, 120),
  ('res-11', '2026-07-W4', 0.5, 121),
  ('res-11', '2026-08-W1', 0.5, 122),
  ('res-11', '2026-08-W2', 0.5, 123),
  ('res-11', '2026-08-W3', 0.5, 124),
  ('res-11', '2026-08-W4', 0.5, 125),
  ('res-11', '2026-09-W1', 0.5, 126),
  ('res-11', '2026-09-W2', 0.5, 127),
  ('res-11', '2026-09-W3', 0.5, 128),
  ('res-11', '2026-09-W4', 0.5, 129),
  ('res-12', '2026-07-W1', 1, 130),
  ('res-12', '2026-07-W2', 1, 131),
  ('res-12', '2026-07-W3', 1, 132),
  ('res-12', '2026-07-W4', 1, 133),
  ('res-12', '2026-08-W1', 1, 134),
  ('res-12', '2026-08-W2', 1, 135),
  ('res-12', '2026-08-W3', 1, 136),
  ('res-12', '2026-08-W4', 1, 137),
  ('res-12', '2026-09-W1', 1, 138),
  ('res-12', '2026-09-W2', 1, 139),
  ('res-12', '2026-09-W3', 1, 140),
  ('res-12', '2026-09-W4', 1, 141);

-- resource_quarter (12)
-- Every demo resource is staffed in Q3.26 and nowhere else, which is also the
-- only quarter the 142 allocation cells above touch. So the twelve rows here are
-- exactly what 0003's backfill derives from those cells -- deliberately, and
-- db/migrations/migration0003.test.ts is what keeps the two in agreement.
INSERT INTO resource_quarter (resource_id, quarter_key, seq) VALUES
  ('res-01', 'Q3.26', 0),
  ('res-02', 'Q3.26', 1),
  ('res-03', 'Q3.26', 2),
  ('res-04', 'Q3.26', 3),
  ('res-05', 'Q3.26', 4),
  ('res-06', 'Q3.26', 5),
  ('res-07', 'Q3.26', 6),
  ('res-08', 'Q3.26', 7),
  ('res-09', 'Q3.26', 8),
  ('res-10', 'Q3.26', 9),
  ('res-11', 'Q3.26', 10),
  ('res-12', 'Q3.26', 11);

-- sow (2)
--
-- Owners are INVENTED, like every name in this file. The terms exercise the two
-- dated states src/derive/workOrderTerm.ts distinguishes: SOW-A1 ended in the
-- past (CLOSED), SOW-B2 runs into 2027 (OPEN). "No end date = open" is covered
-- by src/derive/workOrderTerm.test.ts rather than by a third WO here, which
-- would move every count the suite pins on this seed.
INSERT INTO sow (code, seq, label, override_value, ord, owner, start_date, end_date) VALUES
  ('SOW-A1', 0, NULL, NULL, 0, 'Ava Lindqvist', '2026-01-01', '2026-09-30'),
  ('SOW-B2', 1, NULL, NULL, 1, 'Marco Bellini', '2026-07-01', '2027-06-30');

-- project (8)
INSERT INTO project (id, seq, name, description, ord, created_at, funding_source, secondary_source, secondary_pct, descoped, client_estimate, credit_wo, archived, manual_rank) VALUES
  ('prj-01', 0, 'Atlas Consolidation', 'Consolidate the legacy estate onto one platform.', 0, '2026-03-02T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-02', 1, 'Beacon Rollout', 'Roll the new front end out to the remaining markets.', 1, '2026-03-08T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-03', 2, 'Cinder Migration', 'Move the batch pipeline off the retiring host.', 2, '2026-03-14T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-04', 3, 'Delta Reporting', 'Rebuild quarterly reporting on the shared model.', 3, '2026-03-20T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-05', 4, 'Ember Gateway', 'Stand up the partner-facing API gateway.', 4, '2026-03-26T09:00:00.000Z', 'EOS Value', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-06', 5, 'Fathom Analytics', 'Extend the analytics layer to the new domains.', 5, '2026-04-01T09:00:00.000Z', 'EOS Growth', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-07', 6, 'Girder Refresh', 'Refresh the ageing integration middleware.', 6, '2026-04-07T09:00:00.000Z', 'EOS Growth', NULL, NULL, false, NULL, NULL, false, NULL),
  ('prj-08', 7, 'Harbour Onboarding', 'Automate onboarding for new internal teams.', 7, '2026-04-13T09:00:00.000Z', 'D&A', NULL, NULL, false, NULL, NULL, false, NULL);

-- project_estimate_month (24)
INSERT INTO project_estimate_month (project_id, seq, month_key) VALUES
  ('prj-01', 0, '2026-07'),
  ('prj-01', 1, '2026-08'),
  ('prj-01', 2, '2026-09'),
  ('prj-02', 0, '2026-07'),
  ('prj-02', 1, '2026-08'),
  ('prj-02', 2, '2026-09'),
  ('prj-03', 0, '2026-07'),
  ('prj-03', 1, '2026-08'),
  ('prj-03', 2, '2026-09'),
  ('prj-04', 0, '2026-07'),
  ('prj-04', 1, '2026-08'),
  ('prj-04', 2, '2026-09'),
  ('prj-05', 0, '2026-07'),
  ('prj-05', 1, '2026-08'),
  ('prj-05', 2, '2026-09'),
  ('prj-06', 0, '2026-07'),
  ('prj-06', 1, '2026-08'),
  ('prj-06', 2, '2026-09'),
  ('prj-07', 0, '2026-07'),
  ('prj-07', 1, '2026-08'),
  ('prj-07', 2, '2026-09'),
  ('prj-08', 0, '2026-07'),
  ('prj-08', 1, '2026-08'),
  ('prj-08', 2, '2026-09');

-- project_wo (6)
INSERT INTO project_wo (project_id, seq, quarter_key, sow_code) VALUES
  ('prj-01', 0, 'Q3.26', 'SOW-B2'),
  ('prj-02', 0, 'Q3.26', 'SOW-B2'),
  ('prj-03', 0, 'Q3.26', 'SOW-B2'),
  ('prj-04', 0, 'Q3.26', 'SOW-B2'),
  ('prj-05', 0, 'Q3.26', 'SOW-B2'),
  ('prj-08', 0, 'Q3.26', 'SOW-A1');

-- estimate_row (29)
INSERT INTO estimate_row (id, seq, project_id, role_label, skill_profile_id, ord, rate_override) VALUES
  ('row-01', 0, 'prj-01', 'Senior Engineer', 'sk-02', 0, NULL),
  ('row-02', 1, 'prj-01', 'Engineer', 'sk-03', 1, NULL),
  ('row-03', 2, 'prj-01', 'Junior Engineer', 'sk-04', 2, NULL),
  ('row-04', 3, 'prj-02', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-05', 4, 'prj-02', 'Release Coordinator', 'sk-05', 1, NULL),
  ('row-06', 5, 'prj-02', 'Service Owner', 'sk-07', 2, NULL),
  ('row-07', 6, 'prj-02', 'Security Engineer', 'sk-06', 3, NULL),
  ('row-08', 7, 'prj-03', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-09', 8, 'prj-03', 'Integration Engineer', 'sk-08', 1, NULL),
  ('row-10', 9, 'prj-04', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-11', 10, 'prj-04', 'Release Coordinator', 'sk-05', 1, NULL),
  ('row-12', 11, 'prj-04', 'Service Owner', 'sk-07', 2, NULL),
  ('row-13', 12, 'prj-04', 'Security Engineer', 'sk-06', 3, NULL),
  ('row-14', 13, 'prj-05', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-15', 14, 'prj-05', 'Quality Lead', 'sk-05', 1, NULL),
  ('row-16', 15, 'prj-05', 'Service Owner', 'sk-07', 2, NULL),
  ('row-17', 16, 'prj-05', 'Security Engineer', 'sk-06', 3, NULL),
  ('row-18', 17, 'prj-06', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-19', 18, 'prj-06', 'Release Coordinator', 'sk-05', 1, NULL),
  ('row-20', 19, 'prj-06', 'Service Owner', 'sk-07', 2, NULL),
  ('row-21', 20, 'prj-06', 'Security Engineer', 'sk-06', 3, NULL),
  ('row-22', 21, 'prj-07', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-23', 22, 'prj-07', 'Release Coordinator', 'sk-05', 1, NULL),
  ('row-24', 23, 'prj-07', 'Service Owner', 'sk-07', 2, NULL),
  ('row-25', 24, 'prj-07', 'Security Engineer', 'sk-06', 3, NULL),
  ('row-26', 25, 'prj-08', 'Solution Architect', 'sk-01', 0, NULL),
  ('row-27', 26, 'prj-08', 'Release Coordinator', 'sk-05', 1, NULL),
  ('row-28', 27, 'prj-08', 'Service Owner', 'sk-07', 2, NULL),
  ('row-29', 28, 'prj-08', 'Security Engineer', 'sk-06', 3, NULL);

-- estimate (63)
INSERT INTO estimate (row_id, month_key, fte, seq) VALUES
  ('row-01', '2026-07', 1, 0),
  ('row-01', '2026-08', 0.7, 1),
  ('row-01', '2026-09', 1, 2),
  ('row-02', '2026-07', 1, 3),
  ('row-02', '2026-08', 0.7, 4),
  ('row-02', '2026-09', 1, 5),
  ('row-03', '2026-07', 1, 6),
  ('row-03', '2026-08', 1, 7),
  ('row-03', '2026-09', 1, 8),
  ('row-04', '2026-07', 0.05, 9),
  ('row-04', '2026-08', 0.05, 10),
  ('row-04', '2026-09', 0.05, 11),
  ('row-05', '2026-07', 0.5, 12),
  ('row-05', '2026-08', 1, 13),
  ('row-05', '2026-09', 1, 14),
  ('row-09', '2026-07', 1, 15),
  ('row-10', '2026-07', 0.15, 16),
  ('row-10', '2026-08', 0.15, 17),
  ('row-10', '2026-09', 0.15, 18),
  ('row-11', '2026-07', 0.5, 19),
  ('row-11', '2026-08', 0.5, 20),
  ('row-11', '2026-09', 0.5, 21),
  ('row-13', '2026-07', 1, 22),
  ('row-13', '2026-08', 1, 23),
  ('row-13', '2026-09', 1, 24),
  ('row-14', '2026-07', 0.05, 25),
  ('row-14', '2026-08', 0.05, 26),
  ('row-14', '2026-09', 0.05, 27),
  ('row-15', '2026-07', 0.5, 28),
  ('row-15', '2026-08', 0.5, 29),
  ('row-15', '2026-09', 0.5, 30),
  ('row-16', '2026-08', 1, 31),
  ('row-16', '2026-09', 1, 32),
  ('row-17', '2026-07', 0.8, 33),
  ('row-17', '2026-08', 0.8, 34),
  ('row-17', '2026-09', 0.8, 35),
  ('row-18', '2026-07', 0.15, 36),
  ('row-18', '2026-08', 0.15, 37),
  ('row-18', '2026-09', 0.15, 38),
  ('row-19', '2026-07', 1, 39),
  ('row-19', '2026-08', 1, 40),
  ('row-19', '2026-09', 1, 41),
  ('row-21', '2026-07', 0.5, 42),
  ('row-21', '2026-08', 0.5, 43),
  ('row-21', '2026-09', 0.5, 44),
  ('row-22', '2026-07', 0.1, 45),
  ('row-22', '2026-08', 0.1, 46),
  ('row-22', '2026-09', 0.1, 47),
  ('row-24', '2026-07', 1.2, 48),
  ('row-24', '2026-08', 1.5, 49),
  ('row-24', '2026-09', 0.7, 50),
  ('row-26', '2026-07', 0.15, 51),
  ('row-26', '2026-08', 0.15, 52),
  ('row-26', '2026-09', 0.15, 53),
  ('row-27', '2026-07', 1, 54),
  ('row-27', '2026-08', 1, 55),
  ('row-27', '2026-09', 1, 56),
  ('row-28', '2026-07', 2, 57),
  ('row-28', '2026-08', 1, 58),
  ('row-28', '2026-09', 2, 59),
  ('row-29', '2026-07', 2, 60),
  ('row-29', '2026-08', 1.8, 61),
  ('row-29', '2026-09', 2, 62);

-- business_day_override (3)
INSERT INTO business_day_override (month_key, business_days, seq) VALUES
  ('2026-07', 23, 0),
  ('2026-08', 21, 1),
  ('2026-09', 22, 2);

-- project_name (7)
--
-- The project-name masterdata (schema v14). Seven of the eight projects above
-- are on it; 'Harbour Onboarding' is left OFF on purpose, so a fresh database
-- and the browser fixture show the off-list marker and the Data page's "Off
-- the list" block with something in them. Invented, like every name here.
INSERT INTO project_name (id, seq, name) VALUES
  ('pn-01', 0, 'Atlas Consolidation'),
  ('pn-02', 1, 'Beacon Rollout'),
  ('pn-03', 2, 'Cinder Migration'),
  ('pn-04', 3, 'Delta Reporting'),
  ('pn-05', 4, 'Ember Gateway'),
  ('pn-06', 5, 'Fathom Analytics'),
  ('pn-07', 6, 'Girder Refresh');
