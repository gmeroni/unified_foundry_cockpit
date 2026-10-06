#!/usr/bin/env node
// wo-sheet — what the cockpit believes a Work Order is worth, broken down by
// project-quarter and by FUNDING SOURCE, read from the LIVE store.
//
//   node .claude/skills/wo-check/wo-sheet.mjs WO08
//   node .claude/skills/wo-check/wo-sheet.mjs WO06 WO07 WO08
//   node .claude/skills/wo-check/wo-sheet.mjs                 (every WO)
//
// WHY THIS EXISTS. The Contract view shows a WO as one number. Drafting a WO
// needs the per-funding-source line — "how much of WO08 is D&A?" — and that
// figure lives nowhere: it has to be composed from the prorated estimate of
// each contracted project-quarter times that project's funding split. Composing
// it by hand is how a 4,858 EUR misalignment between the FEx & CS estimate and
// WO08 went unnoticed. See SKILL.md for that case.
//
// PRINTS REAL CLIENT NAMES AND REAL EUROS, like scripts/report-pipeline.mjs and
// unlike scripts/report-projects.mjs. It writes no file — stdout only, so
// nothing lands where `git add .` can find it. Do not paste the output into a
// PR, an issue, or anything public.
//
// IT OPENS THE STORE THROUGH db/store.ts, WHICH MIGRATES. Run it from a
// checkout whose db/migrations/ matches what is deployed; on a branch that is
// ahead, printing this sheet applies DDL to production as a side effect.
//
// NOT data/cockpit.db. That file is a stale pre-Postgres snapshot and it
// disagrees with the live store about which projects sit on which WO. The
// reconciliation this sheet exists for is exactly the kind of question a stale
// snapshot answers confidently and wrongly.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { argv, env, exit, stderr } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const { resolveAlias } = await import(pathToFileURL(path.join(ROOT, 'alias.config.mjs')).href);

const die = (m) => {
  stderr.write(`${m}\n`);
  exit(1);
};

// `.env.local` is not loaded by bare node, and this script is run by hand.
try {
  for (const line of readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n')) {
    const m = /^([A-Za-z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {
  /* an exported DATABASE_URL is enough */
}

const databaseUrl = env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
if (!databaseUrl)
  die('no DATABASE_URL_UNPOOLED or DATABASE_URL — set one, or put it in .env.local');

const WANTED = argv.slice(2).filter((a) => !a.startsWith('--'));
for (const w of WANTED) {
  if (!/^WO\d+$/i.test(w)) die(`not a Work Order code: ${JSON.stringify(w)} (expected e.g. WO08)`);
}
const wanted = new Set(WANTED.map((w) => w.toUpperCase()));

const eur = (n) =>
  n === null || n === undefined
    ? '—'
    : n.toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (s, w) => String(s).padEnd(w);
const rpad = (s, w) => String(s).padStart(w);

const server = await createServer({
  root: ROOT,
  configFile: false,
  resolve: resolveAlias,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

try {
  const { computeCost } = await server.ssrLoadModule('/src/engine/index.ts');
  const { projectEstimateSplit, fundingShares, woFor } =
    await server.ssrLoadModule('/src/derive/project.ts');
  const { deriveOfficialContract } = await server.ssrLoadModule('/src/derive/contractOfficial.ts');

  const { StateStore } = await import(pathToFileURL(path.join(ROOT, 'db', 'store.ts')).href);
  const store = await StateStore.open({ databaseUrl, log: () => {} });
  let data, revision;
  try {
    ({ data, revision } = await store.read());
  } finally {
    await store.close();
  }

  const cost = computeCost(data);
  const official = deriveOfficialContract(data, cost);

  const unknown = [...wanted].filter((w) => !official.sows.some((s) => s.code === w));
  if (unknown.length > 0)
    die(
      `no such Work Order: ${unknown.join(', ')}\n` +
        `The store holds ${official.sows.map((s) => s.code).join(', ')} (revision ${revision}).`,
    );

  // Every contracted project-quarter, grouped by WO. `archived` and `descoped`
  // are skipped for the same reasons deriveOfficialContract skips them: an
  // archived project is out of every figure, and a descoped one SUBTRACTS via
  // its credit rather than contributing a line.
  const linesByWo = new Map();
  for (const p of [...data.projects].sort((a, b) => a.order - b.order)) {
    if (p.archived || p.descoped) continue;
    const split = projectEstimateSplit(p, cost, { actualOverQuartersOnly: true });
    // fundingShares reads `project.fundingSplit`, NOT flat `secondarySource` /
    // `secondaryPct` columns. Hand-rolling it off the column names silently
    // yields 0% for every dual-funded project — which is the whole population
    // this sheet exists to report on.
    const shares = fundingShares(p);
    for (const q of split.quarters) {
      const code = woFor(p, q);
      if (code === null) continue;
      const list = linesByWo.get(code) ?? [];
      linesByWo.set(code, list);
      list.push({
        name: p.name,
        quarter: q,
        estimate: split.estimateByQuarter.get(q) ?? 0,
        actual: split.actualByQuarter?.get(q) ?? 0,
        shares,
      });
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  console.log(`Work Order sheet — live store, revision ${revision}, ${today}`);
  console.log('Real client names and real euros. stdout only; do not paste anywhere public.\n');

  for (const sow of official.sows) {
    if (wanted.size > 0 && !wanted.has(sow.code)) continue;
    const lines = linesByWo.get(sow.code) ?? [];
    console.log('-'.repeat(78));
    console.log(sow.label ? `${sow.code} — ${sow.label}` : sow.code);

    console.log(`  computed (sum of prorated estimate) ${rpad(eur(sow.estimateComputed), 14)}`);
    if (sow.credit > 0)
      console.log(`  descoped credit                     ${rpad('-' + eur(sow.credit), 14)}`);
    console.log(`  override (signed)                   ${rpad(eur(sow.override), 14)}`);
    console.log(`  effective                           ${rpad(eur(sow.effective), 14)}`);
    if (sow.override !== null && sow.estimateComputed > 0) {
      const net = sow.estimateComputed - sow.credit;
      const delta = sow.override - net;
      const pct = (delta / net) * 100;
      const sign = delta >= 0 ? '+' : '-';
      console.log(
        `  variance vs computed                ${rpad(sign + eur(Math.abs(delta)), 14)}  (${sign}${Math.abs(pct).toFixed(2)}%)`,
      );
    }

    if (lines.length === 0) {
      console.log('\n  No contracted project-quarter in the horizon (lump-sum WO).');
      console.log('  Its value cannot be placed in a quarter and cannot be split by source.\n');
      continue;
    }

    const w = Math.max(28, ...lines.map((l) => l.name.length));
    console.log(
      `\n  ${pad('project', w)}  ${pad('qtr', 6)} ${rpad('estimate', 13)} ${rpad('actual', 13)}  funding`,
    );
    for (const l of lines) {
      const f = l.shares.map((s) => `${s.source} ${s.pct}%`).join(' / ');
      console.log(
        `  ${pad(l.name, w)}  ${pad(l.quarter, 6)} ${rpad(eur(l.estimate), 13)} ${rpad(eur(l.actual), 13)}  ${f}`,
      );
    }

    const bySource = new Map();
    for (const l of lines)
      for (const s of l.shares)
        bySource.set(s.source, (bySource.get(s.source) ?? 0) + l.estimate * s.share);
    console.log('\n  by funding source (of the COMPUTED value, before override/credit)');
    for (const [source, amount] of [...bySource].sort((a, b) => b[1] - a[1]))
      console.log(`    ${pad(source, 12)} ${rpad(eur(amount), 13)}`);

    if (sow.override !== null && sow.estimateComputed > 0) {
      const factor = sow.effective / sow.estimateComputed;
      console.log(
        `\n  the same lines scaled to the signed value (x${factor.toFixed(6)}) — an ASSUMPTION,`,
      );
      console.log('  true only if the override is a flat uplift/discount across every line:');
      for (const [source, amount] of [...bySource].sort((a, b) => b[1] - a[1]))
        console.log(`    ${pad(source, 12)} ${rpad(eur(amount * factor), 13)}`);
    }
    console.log();
  }
} finally {
  await server.close();
}
