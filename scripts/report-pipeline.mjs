#!/usr/bin/env node
// report-pipeline — the unsigned pipeline for a set of quarters, with each
// project's full description and its money, read from the LIVE store.
//
//   npm run report:pipeline                              Q4.26 + Q1.27 -> data/
//   npm run report:pipeline -- --quarters Q1.27,Q2.27    other quarters
//   npm run report:pipeline -- --out FILE                somewhere else
//
// ---------------------------------------------------------------------------
// THIS REPORT NAMES REAL CLIENTS, AND THAT IS THE POINT OF IT.
//
// scripts/report-projects.mjs and scripts/oracle-live.mjs both anonymise
// projects to P01..Pnn so their output is safe to paste into a PR. This one
// deliberately does the opposite: it exists to be read by a human deciding what
// to chase, so it carries real project names, real euro amounts and the
// descriptions verbatim -- and those descriptions name real people.
//
// So it defaults to data/, which .gitignore:46 excludes wholesale (`/data/*`,
// including any subdirectory), and it asks `git check-ignore` before writing
// anywhere inside the repo. A path git would commit is refused, whichever
// directory it is in.
//
// MEMBERSHIP DIFFERS FROM THE CONTRACT VIEW, on purpose, and the totals here
// will not tie to that page. This list requires a PRICED quarter (an fte > 0
// cell), because an unpriced project has nothing to chase;
// src/derive/contractOfficial.ts:127-138 counts any horizon quarter with a
// non-zero estimate or actual. Both are right for their own question.
//
// IT OPENS THE STORE THROUGH db/store.ts, which MIGRATES. Run it from a
// checkout that matches what is deployed: on a branch whose db/migrations/ is
// ahead, generating this report applies DDL to production as a side effect.
//
// NOT a variant of report-projects.mjs, which anonymises on purpose, still
// reads the pre-Postgres SQLite file, and reports Sigma-FTE under an `MD`
// heading. Nothing here is derived from it.
// ---------------------------------------------------------------------------
//
// It loads the app's own engine through vite's SSR pipeline, the way
// scripts/oracle-live.mjs does, so the selection rule and the euros are the
// ones the app computes rather than a second implementation that can drift.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv, env, exit, stderr, stdout } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { resolveAlias } from '../alias.config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function die(message) {
  stderr.write(`${message}\n`);
  exit(1);
}

/** The value after `--name`, refusing a value that is itself a flag. */
function flag(name) {
  const at = argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

/** `.env.local` is not loaded by bare node, and this script is run by hand. */
function loadEnvLocal() {
  let text;
  try {
    text = readFileSync(path.join(ROOT, '.env.local'), 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    const match = /^([A-Za-z0-9_]+)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    if (env[match[1]] === undefined) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
}

loadEnvLocal();

// De-duplicated: `--quarters Q1.27,Q1.27` would otherwise add that quarter's
// estimate into the window total TWICE, with only the heading to hint at it.
const TARGET_QUARTERS = [
  ...new Set(
    (flag('quarters') ?? 'Q4.26,Q1.27')
      .split(',')
      .map((q) => q.trim())
      .filter((q) => q !== ''),
  ),
];
for (const q of TARGET_QUARTERS) {
  if (!/^Q[1-4]\.\d{2}$/.test(q))
    die(`not a quarter key: ${JSON.stringify(q)} (expected e.g. Q4.26)`);
}

const databaseUrl = env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
if (!databaseUrl)
  die('no DATABASE_URL_UNPOOLED or DATABASE_URL — set one, or put it in .env.local');

const today = new Date().toISOString().slice(0, 10);
const outFile = path.resolve(flag('out') ?? path.join(ROOT, 'data', `pipeline-${today}.md`));

// ASK GIT, DO NOT GUESS. This started as "refuse docs/", which is a denylist
// where the requirement is an allowlist: it let `--out pipeline.md` drop real
// client names, real euros and real people's names into the repo root, and on
// win32 -- the primary platform here -- `--out DOCS/x.md` walked straight past
// it into the same NTFS directory. `git check-ignore` is the authority that
// actually decides whether the next `git add .` commits this, it needs no list
// to be kept in sync, and it keeps working when .gitignore changes.
//
// A path OUTSIDE the repo is fine and unchecked: git will never see it.
const rel = path.relative(ROOT, outFile);
const insideRepo = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
if (insideRepo) {
  try {
    execFileSync('git', ['check-ignore', '-q', '--', outFile], { cwd: ROOT, stdio: 'ignore' });
  } catch {
    die(
      `refusing to write ${rel}: git does NOT ignore it, so the next \`git add .\`\n` +
        `would commit it. This report carries real client project names, euro\n` +
        `amounts and descriptions that name real people.\n` +
        `Write it under data/ (ignored wholesale by .gitignore:46), or outside the repo.`,
    );
  }
}

if (!existsSync(path.dirname(outFile))) {
  die(`no such directory: ${path.dirname(outFile)}`);
}

const euro = (n) =>
  n === null || n === undefined ? '—' : `€${Math.round(n).toLocaleString('en-IE')}`;

const server = await createServer({
  root: ROOT,
  configFile: false,
  resolve: resolveAlias,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

let text;
try {
  const { computeCost, estimatedQuartersByProject, quarterKeyOf } =
    await server.ssrLoadModule('/src/engine/index.ts');
  const { projectEstimateSplit, isContractedIn, projectQuarters } =
    await server.ssrLoadModule('/src/derive/project.ts');

  const { StateStore } = await import(pathToFileURL(path.join(ROOT, 'db', 'store.ts')).href);
  const store = await StateStore.open({ databaseUrl, log: () => {} });
  let data, revision;
  try {
    ({ data, revision } = await store.read());
  } finally {
    await store.close();
  }

  const cost = computeCost(data);
  const priced = estimatedQuartersByProject(data.estimates, data.estimateRows);

  // A TYPO AND AN EMPTY PIPELINE MUST NOT LOOK THE SAME. `--quarters Q1.72`
  // passes the shape check, matches nothing, and would otherwise produce a
  // well-formed report reading "Projects in pipe: 0" — a confident answer to a
  // question nobody asked. Refused, naming the range the store actually holds.
  const known = new Set(data.estimateMonths.map((m) => quarterKeyOf(m)));
  const unknown = TARGET_QUARTERS.filter((q) => !known.has(q));
  if (unknown.length > 0) {
    const range = [...known].toSorted(
      (a, b) => a.slice(3).localeCompare(b.slice(3)) || a.localeCompare(b),
    );
    die(
      `no estimate horizon covers ${unknown.join(', ')}.\n` +
        `The store spans ${range.join(', ')} (revision ${revision}).`,
    );
  }

  // THE SELECTION RULE, and every clause of it is load-bearing:
  //
  //  - archived or descoped is out. src/derive/contractOfficial.ts:118 drops
  //    both before computing any pipeline figure, and the reasons differ:
  //    archived is "excluded from every figure", descoped is a project whose
  //    estimate now SUBTRACTS. Neither belongs in a list of what to chase.
  //  - no Work Order for the quarter, via `isContractedIn` rather than a hand
  //    -rolled `=== undefined` -- the canonical test also rejects an empty
  //    string, and report-projects.mjs:117 is the call site that does not.
  //  - the quarter must be PRICED. A horizon reaching into Q1.27 with no
  //    fte > 0 cell there is "Not yet priced" in the app
  //    (src/views/Demand/projectSections.ts:74-83), not pipeline.
  const rows = [];
  for (const project of data.projects.toSorted((a, b) => a.order - b.order)) {
    if (project.archived || project.descoped) continue;
    const pricedQuarters = priced.get(project.id) ?? new Set();
    const hit = TARGET_QUARTERS.filter((q) => pricedQuarters.has(q) && !isContractedIn(project, q));
    if (hit.length === 0) continue;

    // Every no-WO priced quarter, not just the ones in the window -- a project
    // running to Q4.27 is chased as a whole even when only its Q1.27 is asked
    // for. Driven off `projectQuarters`, which is chronological by construction
    // and is what contractOfficial iterates, rather than sorting quarter keys by
    // hand. That also keeps SELECTION and MONEY on the same key space: a quarter
    // priced only by an out-of-horizon cell would otherwise be listed in pipe
    // and then contribute EUR 0 to it.
    const allPipe = projectQuarters(project).filter(
      (q) => pricedQuarters.has(q) && !isContractedIn(project, q),
    );

    // The official pipeline basis: clientEstimate prorated across the project's
    // quarters by each quarter's share of computed Actual
    // (src/derive/contractOfficial.ts:1-14). The envelope alone would overstate
    // the window for anything spanning past it.
    // `actualOverQuartersOnly` because contractOfficial.ts:123 always passes it,
    // and this report claims to be on that basis. Without it the denominator is
    // the engine's whole-project total while the numerator only covers the
    // project's own horizon, so a cell in a month outside that horizon shrinks
    // every per-quarter share and the envelope stops summing to itself. There
    // are no such cells today; the engine considers them reachable
    // (src/engine/cost.ts:280-284 is explicitly defensive about them).
    const { estimateByQuarter, actual } = projectEstimateSplit(project, cost, {
      actualOverQuartersOnly: true,
    });
    let inWindow = 0;
    for (const q of hit) inWindow += estimateByQuarter.get(q) ?? 0;

    rows.push({ project, hit, allPipe, inWindow, actual });
  }

  const envelopeTotal = rows.reduce((s, r) => s + (r.project.clientEstimate ?? 0), 0);
  const windowTotal = rows.reduce((s, r) => s + r.inWindow, 0);

  const out = [];
  const line = (s = '') => out.push(s);

  line(`# Pipeline — ${TARGET_QUARTERS.join(' + ')}`);
  line();
  line('> GENERATED by `npm run report:pipeline` from the live store. Do not edit by hand.');
  line('>');
  line('> **Contains real client project names, euro amounts and descriptions that name');
  line('> real people.** Keep it out of git and off anything public.');
  line();
  line(`- Generated: **${today}**`);
  line(`- Store revision: **${revision}**`);
  line(`- Projects in pipe: **${rows.length}**`);
  line(`- Project envelopes (full): **${euro(envelopeTotal)}**`);
  line(`- Share falling in ${TARGET_QUARTERS.join(' + ')}: **${euro(windowTotal)}**`);
  line();
  line('Unsigned only: a quarter counts when the project has priced effort in it and no');
  line('Work Order against it. Archived and descoped projects are excluded, as they are');
  line('from every pipeline figure in the app.');
  line();

  // A `|` in a project name would shift every column right of it, so the
  // Envelope figure would print under the share heading and vice versa -- a
  // money table that is quietly wrong rather than visibly broken.
  const cell = (v) => String(v).replace(/\|/g, '\\|');

  line('## Summary');
  line();
  line(`| Project | In pipe | Funding | Envelope | ${TARGET_QUARTERS.join(' + ')} share |`);
  line('|---|---|---|---:|---:|');
  for (const r of rows) {
    line(
      `| ${cell(r.project.name)} | ${r.allPipe.join(' ')} | ${cell(r.project.fundingSource)} | ` +
        `${euro(r.project.clientEstimate)} | ${euro(r.inWindow)} |`,
    );
  }
  line(`| **Total** | | | **${euro(envelopeTotal)}** | **${euro(windowTotal)}** |`);
  line();
  line('*Envelope* is the whole client estimate; the *share* column prorates it across the');
  line("project's quarters by computed cost and counts only the quarters asked for. They");
  line('differ for anything running past the window.');
  line();

  line('## Projects');
  line();
  for (const r of rows) {
    const p = r.project;
    line(`### ${p.name}`);
    line();
    line(`- **Envelope:** ${euro(p.clientEstimate)}`);
    line(`- **${TARGET_QUARTERS.join(' + ')} share:** ${euro(r.inWindow)}`);
    line(`- **Quarters in pipe:** ${r.allPipe.join(', ')}`);
    line(`- **Months:** ${p.estimateMonths[0]} → ${p.estimateMonths.at(-1)}`);
    line(
      `- **Funding:** ${p.fundingSource}${
        p.fundingSplit ? ` (${p.fundingSplit.secondaryPct}% ${p.fundingSplit.secondarySource})` : ''
      }`,
    );
    line(`- **Internal cost (computed):** ${euro(r.actual)}`);
    line();
    const description = p.description.trim();
    if (description === '') {
      line('_No description._');
    } else {
      // BLOCKQUOTED, not inlined. These descriptions are free text a person or
      // a model wrote, and they land in a generated document verbatim. One
      // unterminated code fence would swallow every heading after it -- nine of
      // ten projects silently vanishing from the rendered report -- and a lone
      // `---` would turn the line above it into a setext heading. A '> ' prefix
      // neutralises fences, ATX headings and horizontal rules at once, and
      // visually separates authored prose from generated structure.
      for (const para of description.split(/\n{2,}/)) {
        for (const l of para.trim().split('\n')) line(`> ${l}`);
        line('>');
      }
      out.pop(); // the lone trailing '>' of the last paragraph
    }
    line();
  }

  // No global whitespace squeeze: the blank lines are placed deliberately above,
  // and a squeeze would reach INSIDE a description and collapse spacing its
  // author meant.
  text = out.join('\n') + '\n';
} finally {
  await server.close();
}

writeFileSync(outFile, text, 'utf8');
stdout.write(`wrote ${path.relative(ROOT, outFile)}\n`);
