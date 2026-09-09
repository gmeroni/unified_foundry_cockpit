#!/usr/bin/env node
// oracle-live — LOCAL-ONLY before/after check for the live dataset.
//
//   npm run oracle:live > /tmp/before.txt      # before a refactor slice
//   npm run oracle:live > /tmp/after.txt       # after it
//   diff /tmp/before.txt /tmp/after.txt        # must be empty
//
// It reads the GITIGNORED data/cockpit-state.json, runs it through the SAME
// migrate + engine + view-derivation code the app uses, and prints a stable,
// diffable text report. The committed counterpart is src/engine/oracle.test.ts,
// which pins the same figures for the seed.
//
// NOT part of `npm test`. NOT run in CI. Nothing here writes to disk.
//
// PRIVACY: the live file holds real client project names and real people's
// names. This report names ONLY Work Order codes, funding sources and skill /
// role labels. Projects are anonymised as P01..Pnn (ordered by project.order)
// and resources are never named at all — only rolled up per skill. Keep it that
// way: the output is meant to be safe to paste into a PR comment.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { resolveAlias } from '../alias.config.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
// Defaults to the file-backed working store; an explicit path lets you report on
// an exported JSON instead:  node scripts/oracle-live.mjs ~/Downloads/export.json
const STATE_PATH = process.argv[2]
  ? resolve(process.argv[2])
  : join(ROOT, 'data', 'cockpit-state.json');

// ---------------------------------------------------------------------------
// formatting — fixed width, deterministic, no locale dependence
// ---------------------------------------------------------------------------
const n2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : String(n));
const n4 = (n) => (Number.isFinite(n) ? n.toFixed(4) : String(n));
const L = (s, w) => String(s).padEnd(w);
const R = (s, w) => String(s).padStart(w);

const out = [];
const line = (s = '') => out.push(s);
const rule = (ch = '-') => line(ch.repeat(78));
const header = (title) => {
  line('');
  rule('=');
  line(title);
  rule('=');
};

/** A Map<string, number> as sorted "key = value" rows. */
function mapRows(map, keys, format = n2, indent = '  ') {
  const ks = keys ?? [...map.keys()].sort();
  if (ks.length === 0) return [`${indent}(none)`];
  return ks.map((k) => `${indent}${L(k, 10)} ${R(format(map.get(k) ?? 0), 16)}`);
}

function sumMap(map) {
  let total = 0;
  for (const v of map.values()) total += v;
  return total;
}

/** Repo-relative when it is inside the repo, absolute otherwise. */
function displayPath(p) {
  const rel = relative(ROOT, p);
  return rel && !rel.startsWith('..') ? rel : p;
}

function die(message, hint) {
  process.stderr.write(`oracle-live: ${message}\n`);
  if (hint) process.stderr.write(`             ${hint}\n`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// load the live file
// ---------------------------------------------------------------------------
if (!existsSync(STATE_PATH)) {
  die(
    `no dataset at ${displayPath(STATE_PATH)}`,
    'data/cockpit-state.json is gitignored on purpose, and nothing writes it any more ' +
      '(the store is Postgres). Pass a path to an exported JSON instead: ' +
      'npm run oracle:live -- ./export.json',
  );
}

let text;
try {
  text = readFileSync(STATE_PATH, 'utf8');
} catch (e) {
  die(`could not read ${displayPath(STATE_PATH)}: ${e.message}`);
}

// ---------------------------------------------------------------------------
// load the app's own TS modules through vite's SSR pipeline, so this report is
// computed by the real engine rather than a re-implementation that could drift.
// `configFile: false` because there is no Vite config to read any more — the app
// is a Next.js app; `vite` stays a devDependency for exactly this, and the alias
// comes from alias.config.mjs.
// ---------------------------------------------------------------------------
const server = await createServer({
  root: ROOT,
  configFile: false,
  resolve: resolveAlias,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

let report;
try {
  const { migrate, CURRENT_SCHEMA_VERSION } = await server.ssrLoadModule(
    '/src/state/migrations.ts',
  );
  const { computeCost, supplyBySkillMonth, demandBySkillMonth, gapBySkillMonth, orderedQuarters } =
    await server.ssrLoadModule('/src/engine/index.ts');
  const { deriveOfficialContract } = await server.ssrLoadModule('/src/derive/contractOfficial.ts');
  const { proratedEstimateByQuarter } = await server.ssrLoadModule('/src/derive/estimateSplit.ts');
  const { usesNewRates } = await server.ssrLoadModule('/src/domain/rates.ts');

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    die(`${displayPath(STATE_PATH)} is not valid JSON: ${e.message}`);
  }
  const rawVersion = parsed && typeof parsed === 'object' ? parsed.schemaVersion : undefined;

  const migrated = migrate(parsed);
  if (!migrated.ok || !migrated.data) {
    die(
      'the live dataset failed migrate + validate',
      (migrated.errors ?? ['unknown error']).join('; '),
    );
  }
  const state = migrated.data;

  const cost = computeCost(state);
  const official = deriveOfficialContract(state, cost);
  const months = [...state.estimateMonths];
  const quarters = cost.quarters.map((q) => q.quarterKey);
  const supply = supplyBySkillMonth(state, months);
  const demand = demandBySkillMonth(state, months);
  const gap = gapBySkillMonth(state, months);

  // Anonymous, stable project labels: P01.. by project.order (order printed too,
  // so a reorder is visible rather than silently shifting the labels' meaning).
  const ordered = [...state.projects].sort((a, b) => a.order - b.order);
  const label = new Map(ordered.map((p, i) => [p.id, `P${String(i + 1).padStart(2, '0')}`]));
  const skillById = new Map(state.skillProfiles.map((s) => [s.id, s]));
  const orderedSkills = [...state.skillProfiles].sort((a, b) => a.order - b.order);

  // -------------------------------------------------------------------------
  header(`ORACLE-LIVE — ${displayPath(STATE_PATH)}`);
  line(
    `schemaVersion on disk : ${rawVersion} (migrated to ${state.schemaVersion} / current ${CURRENT_SCHEMA_VERSION})`,
  );
  line(
    `estimate horizon      : ${months.length} months, ${months[0]} .. ${months[months.length - 1]}`,
  );
  line(`quarters              : ${orderedQuarters(months).join(' ')}`);
  line(`capacity period       : ${state.period.label} [${state.period.months.join(' ')}]`);
  line('');
  line('COUNTS (no names — see the privacy note in this script)');
  line(
    `  projects            ${R(state.projects.length, 6)}   descoped ${R(state.projects.filter((p) => p.descoped).length, 4)}`,
  );
  line(
    `  ...with any WO      ${R(state.projects.filter((p) => Object.keys(p.woByQuarter).length > 0).length, 6)}   pure pipeline ${R(state.projects.filter((p) => Object.keys(p.woByQuarter).length === 0).length, 4)}`,
  );
  line(
    `  ...post rate-cutoff ${R(state.projects.filter((p) => usesNewRates(p)).length, 6)}   pre-cutoff ${R(state.projects.filter((p) => !usesNewRates(p)).length, 4)}`,
  );
  line(
    `  ...funding split set${R(state.projects.filter((p) => p.fundingSplit !== null).length, 6)}   creditWo set ${R(state.projects.filter((p) => p.creditWo !== null).length, 4)}`,
  );
  line(
    `  ...clientEstimate   ${R(state.projects.filter((p) => p.clientEstimate !== null).length, 6)}   null estimate ${R(state.projects.filter((p) => p.clientEstimate === null).length, 4)}`,
  );
  line(
    `  skill profiles      ${R(state.skillProfiles.length, 6)}   resources ${R(state.resources.length, 4)}`,
  );
  line(
    `  estimate rows       ${R(state.estimateRows.length, 6)}   with rateOverride ${R(state.estimateRows.filter((r) => r.rateOverride !== null).length, 4)}`,
  );
  line(
    `  estimate cells      ${R(state.estimates.length, 6)}   allocation cells ${R(state.allocations.length, 4)}`,
  );
  line(
    `  work orders         ${R(state.sows.length, 6)}   with override ${R(state.sows.filter((s) => s.overrideValue != null).length, 4)}`,
  );

  header('RATE CONFIG');
  for (const [k, v] of Object.entries(state.rateConfig)) line(`  ${L(k, 24)} ${R(v, 12)}`);
  line('');
  line('BUSINESS-DAY OVERRIDES');
  const bdo = [...state.businessDayOverrides].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  if (bdo.length === 0) line('  (none — all months use the real Mon-Fri count)');
  for (const b of bdo) line(`  ${L(b.monthKey, 10)} ${R(b.businessDays, 6)}`);

  header('PORTFOLIO TOTALS (engine / computed "Actual")');
  line(`  contractedValue      ${R(n2(cost.contractedValue), 18)}   (= sum of WO effective)`);
  line(`  pipelineValue        ${R(n2(cost.pipelineValue), 18)}   (GROSS)`);
  line(`  descopedEstimateTotal${R(n2(cost.descopedEstimateTotal), 18)}`);
  line(`  net pipeline         ${R(n2(cost.pipelineValue - cost.descopedEstimateTotal), 18)}`);
  line(`  baselineValue        ${R(n2(cost.baselineValue), 18)}`);
  line(`  flexValue            ${R(n2(cost.flexValue), 18)}`);
  line(`  baseline+flex        ${R(n2(cost.baselineValue + cost.flexValue), 18)}`);
  line(`  sum projectCost      ${R(n2(sumMap(cost.projectCost)), 18)}`);
  line(`  sum projectMD        ${R(n2(sumMap(cost.projectMD)), 18)}`);

  header('PER QUARTER (engine)');
  line(
    `  ${L('quarter', 9)}${R('pooledMD', 11)}${R('baselineMD', 12)}${R('baseFrac', 10)}${R('baselineValue', 16)}${R('flexValue', 15)}`,
  );
  for (const q of cost.quarters) {
    line(
      `  ${L(q.quarterKey, 9)}${R(n2(q.pooledMD), 11)}${R(n2(q.baselineMD), 12)}${R(n4(q.baselineFraction), 10)}${R(n2(q.baselineValue), 16)}${R(n2(q.flexValue), 15)}`,
    );
  }
  line('');
  line(
    `  ${L('quarter', 9)}${R('contracted', 18)}${R('pipeline(gross)', 18)}${R('descopedEst', 16)}`,
  );
  for (const q of cost.quarters) {
    line(
      `  ${L(q.quarterKey, 9)}${R(n2(q.contractedValue), 18)}${R(n2(q.pipelineValue), 18)}${R(n2(cost.descopedEstimateByQuarter.get(q.quarterKey) ?? 0), 16)}`,
    );
  }

  header('PER WORK ORDER (engine: effective = (override ?? computed) - credit)');
  const sows = [...cost.sowEffective].sort((a, b) => a.code.localeCompare(b.code));
  line(
    `  ${L('code', 8)}${R('computed', 16)}${R('override', 14)}${R('credit', 14)}${R('effective', 16)}`,
  );
  for (const s of sows) {
    line(
      `  ${L(s.code, 8)}${R(n2(s.computed), 16)}${R(s.override === null ? '-' : n2(s.override), 14)}${R(n2(s.credit), 14)}${R(n2(s.effective), 16)}`,
    );
  }
  line('');
  line('  contracted per WO x quarter');
  for (const s of sows) {
    const byQ = cost.sowByQuarter.get(s.code);
    line(`    ${s.code}`);
    for (const row of mapRows(byQ ?? new Map(), quarters, n2, '      ')) line(row);
  }

  header('PER PROJECT (anonymised: P01.. by project.order)');
  line(
    `  ${L('id', 5)}${L('ord', 5)}${L('era', 7)}${L('desc', 6)}${L('funding', 12)}${R('MD', 10)}${R('cost', 16)}`,
  );
  for (const p of ordered) {
    line(
      `  ${L(label.get(p.id), 5)}${L(p.order, 5)}${L(usesNewRates(p) ? 'new' : 'legacy', 7)}${L(p.descoped ? 'YES' : '-', 6)}${L(p.fundingSource, 12)}${R(n2(cost.projectMD.get(p.id) ?? 0), 10)}${R(n2(cost.projectCost.get(p.id) ?? 0), 16)}`,
    );
  }
  line('');
  line('  cost x quarter, and the tier its AUTO cells billed at');
  for (const p of ordered) {
    const byQ = cost.projectCostByQuarter.get(p.id) ?? new Map();
    const tiers = cost.projectTierByQuarter.get(p.id) ?? new Map();
    const cells = quarters
      .map((q) => `${q}=${n2(byQ.get(q) ?? 0)}/${tiers.get(q) ?? '-'}`)
      .join('  ');
    line(`    ${L(label.get(p.id), 5)}${cells}`);
  }
  line('');
  line('  tier distribution per quarter');
  for (const q of quarters) {
    let base = 0;
    let flex = 0;
    let none = 0;
    for (const p of ordered) {
      const t = cost.projectTierByQuarter.get(p.id)?.get(q);
      if (t === 'baseline') base++;
      else if (t === 'flex') flex++;
      else none++;
    }
    line(
      `    ${L(q, 10)} baseline ${R(base, 4)}   flex ${R(flex, 4)}   no-auto-effort ${R(none, 4)}`,
    );
  }
  line('');
  line('  WO assignment per project x quarter (WO codes only)');
  for (const p of ordered) {
    const cells = Object.keys(p.woByQuarter)
      .sort()
      .map((q) => `${q}=${p.woByQuarter[q]}`)
      .join('  ');
    line(`    ${L(label.get(p.id), 5)}${cells || '(pipeline in every quarter)'}`);
  }

  header('PRORATED CLIENT ESTIMATE x QUARTER (display basis for the official view)');
  line(`  ${L('id', 5)}${R('clientEstimate', 16)}${R('actualTotal', 16)}   per-quarter`);
  for (const p of ordered) {
    const qs = orderedQuarters(p.estimateMonths);
    const actualByQ = cost.projectCostByQuarter.get(p.id);
    let actualTotal = 0;
    for (const q of qs) actualTotal += actualByQ?.get(q) ?? 0;
    const est = proratedEstimateByQuarter(p.clientEstimate, qs, actualByQ, actualTotal);
    const cells =
      est.size === 0
        ? '(none)'
        : [...est.keys()]
            .sort()
            .map((q) => `${q}=${n2(est.get(q))}`)
            .join('  ');
    line(
      `  ${L(label.get(p.id), 5)}${R(p.clientEstimate === null ? 'null' : n2(p.clientEstimate), 16)}${R(n2(actualTotal), 16)}   ${cells}`,
    );
  }

  header('OFFICIAL CONTRACT (client-facing: effective = override ?? (estimate - credit))');
  line(`  quarterKeys          ${official.quarterKeys.join(' ')}`);
  line(`  contractedTotal      ${R(n2(official.contractedTotal), 18)}`);
  line(`  contractedUnphased   ${R(n2(official.contractedUnphased), 18)}`);
  line(`  grossPipelineTotal   ${R(n2(official.grossPipelineTotal), 18)}`);
  line(`  descopedTotal        ${R(n2(official.descopedTotal), 18)}`);
  line(`  netPipelineTotal     ${R(n2(official.netPipelineTotal), 18)}`);
  line('');
  line(
    `  ${L('code', 8)}${L('ord', 5)}${R('estComputed', 16)}${R('credit', 14)}${R('override', 14)}${R('effective', 16)}${R('#proj', 7)}`,
  );
  for (const s of [...official.sows].sort((a, b) => a.code.localeCompare(b.code))) {
    line(
      `  ${L(s.code, 8)}${L(s.order, 5)}${R(n2(s.estimateComputed), 16)}${R(n2(s.credit), 14)}${R(s.override === null ? '-' : n2(s.override), 14)}${R(n2(s.effective), 16)}${R(s.projectCount, 7)}`,
    );
  }
  line('');
  line('  WO estimate x quarter');
  for (const s of [...official.sows].sort((a, b) => a.code.localeCompare(b.code))) {
    line(`    ${s.code}`);
    for (const row of mapRows(s.estByQuarter, undefined, n2, '      ')) line(row);
  }
  line('');
  line('  contracted (phased) x quarter');
  for (const row of mapRows(official.contractedByQuarter, official.quarterKeys)) line(row);
  line('');
  line('  gross pipeline x quarter');
  for (const row of mapRows(official.grossPipelineByQuarter, official.quarterKeys)) line(row);
  line('');
  line('  descoped estimate x quarter');
  for (const row of mapRows(official.descopedByQuarter, official.quarterKeys)) line(row);
  line('');
  line('  net pipeline x quarter');
  for (const row of mapRows(official.netPipelineByQuarter, official.quarterKeys)) line(row);
  line('');
  line('  pipeline estimate per project x quarter (anonymised)');
  const pipeIds = ordered.filter((p) => official.pipelineEstByProject.has(p.id));
  if (pipeIds.length === 0) line('    (no project has an uncontracted quarter)');
  for (const p of pipeIds) {
    const m = official.pipelineEstByProject.get(p.id);
    const cells = [...m.keys()]
      .sort()
      .map((q) => `${q}=${n2(m.get(q))}`)
      .join('  ');
    line(`    ${L(label.get(p.id), 5)}${cells}`);
  }

  header('SUPPLY / DEMAND / GAP x SKILL x MONTH (over the FULL estimate horizon)');
  line('  role labels only; individual resources are never named');
  line('');
  const cellKey = (c) => `${c.skillProfileId}|${c.monthKey}`;
  const supplyBy = new Map(supply.map((c) => [cellKey(c), c.fte]));
  const demandBy = new Map(demand.map((c) => [cellKey(c), c.fte]));
  const gapBy = new Map(gap.map((c) => [cellKey(c), c.gap]));
  line(`  ${L('skill', 20)}${L('month', 10)}${R('supply', 10)}${R('demand', 10)}${R('gap', 10)}`);
  for (const s of orderedSkills) {
    for (const m of months) {
      const k = `${s.id}|${m}`;
      line(
        `  ${L(s.name, 20)}${L(m, 10)}${R(n4(supplyBy.get(k) ?? 0), 10)}${R(n4(demandBy.get(k) ?? 0), 10)}${R(n4(gapBy.get(k) ?? 0), 10)}`,
      );
    }
  }
  line('');
  line('  totals per month');
  line(`  ${L('month', 10)}${R('supply', 12)}${R('demand', 12)}${R('gap', 12)}`);
  for (const m of months) {
    let sup = 0;
    let dem = 0;
    for (const s of state.skillProfiles) {
      sup += supplyBy.get(`${s.id}|${m}`) ?? 0;
      dem += demandBy.get(`${s.id}|${m}`) ?? 0;
    }
    line(`  ${L(m, 10)}${R(n4(sup), 12)}${R(n4(dem), 12)}${R(n4(sup - dem), 12)}`);
  }
  line('');
  line(`  worst absolute gap   ${n4(Math.max(0, ...gap.map((c) => Math.abs(c.gap))))}`);
  line(
    `  skills defined but unstaffed: ${orderedSkills.filter((s) => !state.resources.some((r) => r.skillProfileId === s.id)).length}`,
  );
  line(
    `  (skillById lookups resolved: ${state.resources.filter((r) => skillById.has(r.skillProfileId)).length}/${state.resources.length})`,
  );

  line('');
  rule('=');
  line('end of report');
  rule('=');

  report = out.join('\n');
} finally {
  await server.close();
}

process.stdout.write(report + '\n');
