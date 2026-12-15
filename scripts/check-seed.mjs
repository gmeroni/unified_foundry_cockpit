#!/usr/bin/env node
// `npm run check:seed` — is the demo seed safe to serve to the internet?
//
// ZERO TOLERANCE, AND A PRE-DEPLOY STEP. `db/seedDisclosure.test.ts` is the
// ratchet that lives in `npm test`: it pins today's overlap and goes red only
// if it GROWS, because a permanently red suite trains the one person who can
// fix this to ignore red (`.github/workflows/ci.yml` and
// `e2e/coverage-floor.ts` both argue that, and a code review pointed out this
// repository was about to break its own rule).
//
// This is the other half. It asserts a flat ZERO, and it is run before a
// deploy rather than on every save -- because the disclosure only matters once
// there is a public URL, and a deploy is the act that creates one.
//
// WHAT IT CHECKS. `src/state/store.ts` imports `src/state/seed.generated.json`
// at module scope, so the demo seed is in a CLIENT CHUNK, and
// `server/auth/gate.ts`'s `PUBLIC_PREFIXES` serves `/_next/static/` with no
// session, no role and no `X-Robots-Tag`. Anything in that seed is readable by
// anyone who can reach the deployment. Measured on 2026-09-10, twelve of the
// fifteen real people, seven real project names, the whole role taxonomy and
// four of seven real day rates were in it.
//
// IT NEEDS `data/`, WHICH IS GITIGNORED. Without the live dataset there is
// nothing to compare against, and this script says so and exits 1 rather than
// exiting 0 on an unanswerable question -- the opposite of the test's
// behaviour, and deliberately so. A test that cannot run should be quiet; a
// pre-deploy check that cannot run has not cleared anything.
//
// IT PRINTS NOTHING REAL. Counts and redacted shapes only. Reporting a
// disclosure must not reproduce it -- into a terminal, a CI log, or whatever
// captures those.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv, exit, stderr, stdout } from 'node:process';
// THE SHIPPED ARTEFACT, READ AS A FILE, not `seedState()` from
// `src/state/seed.ts`. Two reasons, and the second is the better one:
// that module imports the JSON without an `import attribute`, which the
// bundler and vitest accept and bare node refuses outright
// (ERR_IMPORT_ATTRIBUTE_MISSING) -- and this script runs under bare node. But
// the right reason is that `seed.generated.json` IS the byte sequence that
// ends up in the public chunk, so checking it directly checks the thing that
// leaks rather than a value derived from it.

const LIVE_FILE = path.resolve(process.cwd(), 'data', 'cockpit-state.json');
const SEED_FILE = path.resolve(process.cwd(), 'src', 'state', 'seed.generated.json');

const norm = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase();

/** Keeps the shape so "12 of 12" reads as real, and nothing else. */
const redact = (value) => value.replace(/[^\s|-]/g, '#');

function overlap(seedValues, liveValues) {
  const live = new Set(liveValues.map(norm).filter(Boolean));
  return [...new Set(seedValues.map(norm).filter(Boolean))].filter((v) => live.has(v));
}

let live;
try {
  live = JSON.parse(readFileSync(LIVE_FILE, 'utf8'));
} catch {
  stderr.write(
    `Cannot answer: ${LIVE_FILE} is not here.\n\n` +
      'This check compares the committed demo seed against the live dataset, and without the\n' +
      'live dataset there is nothing to compare. It exits 1 rather than 0 on purpose: a\n' +
      'pre-deploy check that could not run has not cleared anything. Copy\n' +
      'data/cockpit-state.json from the machine that holds it (it is gitignored and must\n' +
      'never be committed) and run this again.\n',
  );
  exit(1);
}

const seed = JSON.parse(readFileSync(SEED_FILE, 'utf8'));

const CASES = [
  ['resource names', (s) => s.resources.map((r) => r.name)],
  ['project names', (s) => s.projects.map((p) => p.name)],
  // The standard-name list (schema v14) IS project names, so it is checked
  // against both the live projects and the live list: a standard name the seed
  // shares with either is a real client project name. `?? []` because the live
  // file predates the list.
  [
    'standard names',
    (s) => [...(s.projectNames ?? []).map((n) => n.name), ...s.projects.map((p) => p.name)],
  ],
  ['skill labels', (s) => s.skillProfiles.map((p) => p.name)],
  ['SOW codes', (s) => s.sows.map((w) => w.code)],
  // A WO owner (schema v13) is a person: checked against the live owners AND
  // the live roster, because the owner of a real WO is often on it.
  [
    'WO owners',
    (s) => [...s.sows.map((w) => w.owner), ...(s === live ? s.resources.map((r) => r.name) : [])],
  ],
];

let bad = 0;
stdout.write('Is the committed demo seed safe to serve to the internet?\n\n');

for (const [label, pick] of CASES) {
  const found = overlap(pick(seed), pick(live));
  bad += found.length;
  const mark = found.length === 0 ? 'ok  ' : 'FAIL';
  stdout.write(
    `  ${mark}  ${label.padEnd(16)} ${found.length} of ${new Set(pick(seed).map(norm)).size} are the real ones` +
      (found.length > 0 ? `   e.g. ${found.slice(0, 2).map(redact).join(', ')}` : '') +
      '\n',
  );
}

const identical = Object.keys(seed.rateConfig).filter((key) => {
  const a = seed.rateConfig[key];
  return typeof a === 'number' && a === live.rateConfig?.[key];
});
bad += identical.length;
stdout.write(
  `  ${identical.length === 0 ? 'ok  ' : 'FAIL'}  ${'rate card'.padEnd(16)} ` +
    `${identical.length} of ${Object.keys(seed.rateConfig).length} values identical` +
    (identical.length > 0 ? `   (${identical.join(', ')})` : '') +
    '\n',
);

const emails = JSON.stringify(seed).match(/[\w.+-]+@[\w.-]+\.\w+/g) ?? [];
bad += emails.length;
stdout.write(
  `  ${emails.length === 0 ? 'ok  ' : 'FAIL'}  ${'email addresses'.padEnd(16)} ${emails.length}\n\n`,
);

// ---------------------------------------------------------------------------
// AND THEN THE ARTEFACT ITSELF, which is the question the seed check is only a
// proxy for.
//
// Everything above compares `seed.generated.json`. That is the file the leak
// was traced to, but it is not the thing that ships -- the CHUNKS are, and a
// real name can reach one by a route that has nothing to do with the seed: a
// fixture inlined into a component, an example in a `src/domain` type, a
// hard-coded string in a view. A scan of the tracked source found full dataset
// values in seventeen files; most are tests, which are not bundled, and the
// rest were short codes. "Most" and "were" are not the standard for a
// pre-deploy check on a public URL.
//
// So if `.next/static` exists, this greps the BUILT JavaScript for full values
// from the live dataset. Skipped rather than failed when there is no build:
// `npm run build` is the step before this one in the runbook, and demanding it
// twice would just get this check moved out of the way.
// ---------------------------------------------------------------------------

const STATIC_DIR = path.resolve(process.cwd(), '.next', 'static');

/**
 * Every full name, project name and SOW code, lowercased. Never printed.
 *
 * FOUR CHARACTERS IS THE FLOOR. Shorter values are work-order codes that
 * collide with ordinary minified text and carry nothing on their own; below
 * that length a "match" is noise, and a check that cries wolf is a check
 * somebody turns off.
 */
const FULL_VALUES = [
  ...(live.resources ?? []).map((r) => r.name),
  ...(live.projects ?? []).map((p) => p.name),
  ...(live.projectNames ?? []).map((n) => n.name),
  ...(live.sows ?? []).map((w) => w.code),
  ...(live.sows ?? []).map((w) => w.owner),
]
  .map(norm)
  .filter((v) => v.length > 4);

function jsFilesUnder(dir) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...jsFilesUnder(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const chunks = jsFilesUnder(STATIC_DIR);
if (chunks.length === 0) {
  stdout.write(
    '  --    built chunks     SKIPPED: no .next/static. Run `npm run build` first to\n' +
      '                         check the artefact that ships, not only the seed.\n\n',
  );
} else {
  const leakingFiles = new Set();
  let chunkHits = 0;
  for (const file of chunks) {
    const text = readFileSync(file, 'utf8').toLowerCase();
    const found = FULL_VALUES.filter((v) => text.includes(v));
    if (found.length > 0) {
      leakingFiles.add(file);
      chunkHits += found.length;
    }
  }
  bad += chunkHits;
  stdout.write(
    `  ${chunkHits === 0 ? 'ok  ' : 'FAIL'}  ${'built chunks'.padEnd(16)} ` +
      `${chunkHits} real value(s) across ${chunks.length} public .js files` +
      (leakingFiles.size > 0 ? `, in ${leakingFiles.size} of them` : '') +
      '\n\n',
  );
}

if (bad === 0) {
  stdout.write('  0 real values in the seed or the built chunks. Safe to serve.\n');
  exit(0);
}

stderr.write(
  `  ${bad} REAL VALUES IN A PUBLICLY SERVED CHUNK. Do not deploy this to a public URL.\n\n` +
    '  src/state/store.ts imports the seed at module scope, so it is in a client chunk, and\n' +
    "  server/auth/gate.ts's PUBLIC_PREFIXES serves /_next/static/ with no session and no\n" +
    '  X-Robots-Tag. docs/backlog.md carries the fix: renaming resources, projects, skills\n' +
    '  and SOW codes in db/seed.sql is NUMERICALLY INERT and removes the personal data; the\n' +
    '  rate card moves every euro figure and the oracle baseline, so it is its own change.\n',
);
// `--warn-only` for the day somebody deploys somewhere private on purpose and
// wants the report without the refusal. Not the default, and it says so.
exit(argv.includes('--warn-only') ? 0 : 1);
