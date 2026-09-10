-- THE SEED DATASET: the demo data a fresh database starts from.
--
-- Loaded by db/store.ts into a new data/cockpit.db, and by scripts/gen-seed.mjs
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
  (1, 10, 'Unified Foundry Resource & Contract Cockpit', '2026-07-07T00:00:00.000Z', '2026-07-07T00:00:00.000Z', 'Q3.26', 0);

-- rate_config (1)
INSERT INTO rate_config (id, currency, baseline_threshold_md, baseline_rate, flex_simple_rate, flex_premium_rate, new_flex_simple_rate, new_flex_premium_rate) VALUES
  (1, 'EUR', 420, 833, 520, 1120, 395, 840);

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
  ('sk-01', 0, 'Delivery Lead', false, 0),
  ('sk-02', 1, 'Program Director', false, 1),
  ('sk-03', 2, 'Change Manager', true, 2),
  ('sk-04', 3, 'SME', true, 3),
  ('sk-05', 4, 'Functional', false, 4),
  ('sk-06', 5, 'Data Eng', false, 5),
  ('sk-07', 6, 'Data Viz', false, 6),
  ('sk-08', 7, 'Web App', false, 7),
  ('sk-09', 8, 'Architect', true, 8);

-- resource (12)
INSERT INTO resource (id, seq, name, area, skill_profile_id, ord) VALUES
  ('res-01', 0, 'gianmarco.meroni', 'Governance', 'sk-01', 0),
  ('res-02', 1, 'jacopo.beltramo', 'Governance', 'sk-02', 1),
  ('res-03', 2, 'lodovida.di.battista', 'Governance', 'sk-03', 2),
  ('res-04', 3, 'davide.minneci', 'Execution', 'sk-04', 3),
  ('res-05', 4, 'enrica.porcari', 'Execution', 'sk-05', 4),
  ('res-06', 5, 'venkataramana.teegapuram', 'Execution', 'sk-06', 5),
  ('res-07', 6, 'francesco.nasello', 'Execution', 'sk-05', 6),
  ('res-08', 7, 'raghav.b.singh', 'Execution', 'sk-06', 7),
  ('res-09', 8, 'abharna.balakrishnan', 'Execution', 'sk-06', 8),
  ('res-10', 9, 'umberto.di.canito', 'Execution', 'sk-07', 9),
  ('res-11', 10, 'francesco.mariniello', 'Execution', 'sk-07', 10),
  ('res-12', 11, 'abdul', 'Execution', 'sk-08', 11);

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
-- db/migration0003.test.ts is what keeps the two in agreement.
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
INSERT INTO sow (code, seq, label, override_value, ord) VALUES
  ('WO05', 0, NULL, NULL, 0),
  ('WO06', 1, NULL, NULL, 1);

-- project (8)
INSERT INTO project (id, seq, name, description, ord, created_at, funding_source, secondary_source, secondary_pct, descoped, client_estimate, credit_wo) VALUES
  ('prj-01', 0, 'Governance Roles', 'Core programme governance roles — Program Director, Change Manager and SME steering delivery.', 0, '2026-03-02T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL),
  ('prj-02', 1, 'Warehouse Design', 'Functional and data design of the warehouse reporting layer, ahead of the build workstream.', 1, '2026-03-08T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL),
  ('prj-03', 2, 'Upload Hub', 'Web front-end for the data upload hub, letting business users load and validate source files.', 2, '2026-03-14T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL),
  ('prj-04', 3, 'Aurora R5 Scaling', 'Scaling the Aurora platform to Release 5 with added data-engineering and functional capacity.', 3, '2026-03-20T09:00:00.000Z', 'EOS Core', NULL, NULL, false, NULL, NULL),
  ('prj-05', 4, 'EOS Value Dashboard', 'Executive dashboard surfacing EOS value, adoption and outcome metrics for leadership.', 4, '2026-03-26T09:00:00.000Z', 'EOS Value', NULL, NULL, false, NULL, NULL),
  ('prj-06', 5, 'Aurora Clinical Alliance', 'Aurora extension scoped for the clinical-alliance workstream; still in the pipeline.', 5, '2026-04-01T09:00:00.000Z', 'EOS Growth', NULL, NULL, false, NULL, NULL),
  ('prj-07', 6, 'CEE Portfolio', 'Central & Eastern Europe portfolio reporting and data-visualization buildout.', 6, '2026-04-07T09:00:00.000Z', 'EOS Growth', NULL, NULL, false, NULL, NULL),
  ('prj-08', 7, 'Gateway - Data Visualization', 'Gateway analytics layer delivering the client-facing data-visualization suite.', 7, '2026-04-13T09:00:00.000Z', 'D&A', NULL, NULL, false, NULL, NULL);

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
  ('prj-01', 0, 'Q3.26', 'WO06'),
  ('prj-02', 0, 'Q3.26', 'WO06'),
  ('prj-03', 0, 'Q3.26', 'WO06'),
  ('prj-04', 0, 'Q3.26', 'WO06'),
  ('prj-05', 0, 'Q3.26', 'WO06'),
  ('prj-08', 0, 'Q3.26', 'WO05');

-- estimate_row (29)
INSERT INTO estimate_row (id, seq, project_id, role_label, skill_profile_id, ord, rate_override) VALUES
  ('row-01', 0, 'prj-01', 'Program Director', 'sk-02', 0, NULL),
  ('row-02', 1, 'prj-01', 'Change Manager', 'sk-03', 1, NULL),
  ('row-03', 2, 'prj-01', 'SME', 'sk-04', 2, NULL),
  ('row-04', 3, 'prj-02', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-05', 4, 'prj-02', 'Functional Analyst', 'sk-05', 1, NULL),
  ('row-06', 5, 'prj-02', 'Data Visualization Experts', 'sk-07', 2, NULL),
  ('row-07', 6, 'prj-02', 'Data Engineers', 'sk-06', 3, NULL),
  ('row-08', 7, 'prj-03', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-09', 8, 'prj-03', 'Web Developer', 'sk-08', 1, NULL),
  ('row-10', 9, 'prj-04', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-11', 10, 'prj-04', 'Functional Analyst', 'sk-05', 1, NULL),
  ('row-12', 11, 'prj-04', 'Data Visualization Experts', 'sk-07', 2, NULL),
  ('row-13', 12, 'prj-04', 'Data Engineers', 'sk-06', 3, NULL),
  ('row-14', 13, 'prj-05', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-15', 14, 'prj-05', 'Functional Consultants', 'sk-05', 1, NULL),
  ('row-16', 15, 'prj-05', 'Data Visualization Experts', 'sk-07', 2, NULL),
  ('row-17', 16, 'prj-05', 'Data Engineers', 'sk-06', 3, NULL),
  ('row-18', 17, 'prj-06', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-19', 18, 'prj-06', 'Functional Analyst', 'sk-05', 1, NULL),
  ('row-20', 19, 'prj-06', 'Data Visualization Experts', 'sk-07', 2, NULL),
  ('row-21', 20, 'prj-06', 'Data Engineers', 'sk-06', 3, NULL),
  ('row-22', 21, 'prj-07', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-23', 22, 'prj-07', 'Functional Analyst', 'sk-05', 1, NULL),
  ('row-24', 23, 'prj-07', 'Data Visualization Experts', 'sk-07', 2, NULL),
  ('row-25', 24, 'prj-07', 'Data Engineers', 'sk-06', 3, NULL),
  ('row-26', 25, 'prj-08', 'Delivery Lead', 'sk-01', 0, NULL),
  ('row-27', 26, 'prj-08', 'Functional Analyst', 'sk-05', 1, NULL),
  ('row-28', 27, 'prj-08', 'Data Visualization Experts', 'sk-07', 2, NULL),
  ('row-29', 28, 'prj-08', 'Data Engineers', 'sk-06', 3, NULL);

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
