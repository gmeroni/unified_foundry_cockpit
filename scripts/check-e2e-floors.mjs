// The e2e coverage floor for a SHARDED run, applied once every shard has
// reported. `node scripts/check-e2e-floors.mjs [dir]`, dir defaulting to
// e2e-floor-shards/.
//
// e2e/coverage-floor.ts is the mechanism and carries the argument: a run must
// fail when its selection collapses, per project, both for what was selected and
// for what actually ran. Under `--shard` that reporter cannot apply the floor,
// because a shard's slice says nothing about a project. So it writes its counts
// to one file per shard, and this script applies the same floors to the sums.
//
// WHAT IT REFUSES, besides a floor not met:
//
//   * A shard MISSING or DUPLICATED. Without this check, a lost shard looks
//     exactly like a small one, and a three-of-four run could clear the floors
//     on luck. The files must be shards 1..n of one `n`, each exactly once.
//   * Shards that DISAGREE about the floors, the label or `n`. They came from
//     different configs or different runs, and summing them would mean nothing.
//   * No floors at all. An empty floor set is satisfied by any run, including
//     one that ran nothing.
//
// DEPENDENCY-FREE ON PURPOSE. The CI job that runs it downloads the shards'
// files and runs `node`, with no `npm ci`. Anything imported from node_modules
// here would cost that job 30 seconds.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The record shape e2e/coverage-floor.ts writes (`ShardRecord` there). Bump both together. */
const FORMAT = 1;

const DEFAULT_DIR = 'e2e-floor-shards';

const SHARD_FILE = /^shard-\d+-of-\d+\.json$/;

/**
 * Check a set of shard records. Pure, so the cases that must FAIL can be
 * exercised without touching a disk: scripts/check-e2e-floors.test.mjs.
 *
 * @param {ReadonlyArray<{ name: string, record: unknown }>} shards
 * @returns {{ ok: boolean, summary: string, problems: string[] }}
 */
export function checkShards(shards) {
  const problems = [];
  if (shards.length === 0) {
    return { ok: false, summary: '', problems: ['no shard files found'] };
  }

  for (const { name, record } of shards) {
    if (!isRecord(record) || record.format !== FORMAT) {
      problems.push(`${name}: not a format-${FORMAT} shard record`);
    }
  }
  if (problems.length > 0) return { ok: false, summary: '', problems };

  const [first] = shards;
  const { label, floors } = first.record;
  const total = first.record.shard.total;

  for (const { name, record } of shards.slice(1)) {
    if (record.label !== label) {
      problems.push(`${name}: label "${record.label}" differs from "${label}" (${first.name})`);
    }
    if (record.shard.total !== total) {
      problems.push(`${name}: says ${record.shard.total} shards, ${first.name} says ${total}`);
    }
    if (canonical(record.floors) !== canonical(floors)) {
      problems.push(`${name}: its floors differ from ${first.name}'s`);
    }
  }

  const seen = new Map();
  for (const { name, record } of shards) {
    const current = record.shard.current;
    seen.set(current, [...(seen.get(current) ?? []), name]);
  }
  for (let current = 1; current <= total; current += 1) {
    const names = seen.get(current) ?? [];
    if (names.length === 0) problems.push(`shard ${current}/${total} did not report`);
    if (names.length > 1) {
      problems.push(
        `shard ${current}/${total} reported ${names.length} times: ${names.join(', ')}`,
      );
    }
  }
  for (const current of seen.keys()) {
    if (!Number.isInteger(current) || current < 1 || current > total) {
      problems.push(`a shard numbered ${current} is outside 1..${total}`);
    }
  }

  if (Object.keys(floors).length === 0) {
    problems.push('the shards carry no floors, and an empty floor set passes any run');
  }

  const selected = sum(shards.map((s) => s.record.selected));
  const executed = sum(shards.map((s) => s.record.executed));
  for (const [project, floor] of Object.entries(floors)) {
    const picked = selected.get(project) ?? 0;
    if (picked < floor) {
      problems.push(`${project} selected ${picked} tests, expected at least ${floor}`);
    }
    const ran = executed.get(project) ?? 0;
    if (ran < floor) problems.push(`${project} RAN ${ran} tests, expected at least ${floor}`);
  }

  const summary =
    `${label} (${shards.length} of ${total} shards merged): ` +
    Object.keys(floors)
      .map((project) => `${project}=${executed.get(project) ?? 0}/${floors[project]}`)
      .join(' ');
  return { ok: problems.length === 0, summary, problems };
}

function isRecord(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof value.label === 'string' &&
    isCounts(value.floors) &&
    isCounts(value.selected) &&
    isCounts(value.executed) &&
    typeof value.shard === 'object' &&
    value.shard !== null &&
    Number.isInteger(value.shard.current) &&
    Number.isInteger(value.shard.total) &&
    value.shard.total >= 1
  );
}

function isCounts(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((n) => Number.isInteger(n) && n >= 0)
  );
}

/** Key order is not meaning: two configs that list the same floors in another order agree. */
function canonical(counts) {
  return JSON.stringify(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function sum(countsList) {
  const total = new Map();
  for (const counts of countsList) {
    for (const [project, n] of Object.entries(counts)) {
      total.set(project, (total.get(project) ?? 0) + n);
    }
  }
  return total;
}

function main() {
  const dir = path.resolve(process.argv[2] ?? DEFAULT_DIR);
  let names;
  try {
    names = readdirSync(dir).filter((name) => SHARD_FILE.test(name));
  } catch (error) {
    console.error(`cannot read ${dir}: ${error.message}`);
    process.exit(1);
  }
  const shards = names.sort().map((name) => {
    try {
      return { name, record: JSON.parse(readFileSync(path.join(dir, name), 'utf8')) };
    } catch (error) {
      return { name, record: `unparseable: ${error.message}` };
    }
  });

  const { ok, summary, problems } = checkShards(shards);
  if (summary) console.log(summary);
  if (ok) return;
  console.error(
    'This sharded run verified less than it claims:\n' +
      problems.map((line) => `  - ${line}`).join('\n') +
      '\nSee e2e/coverage-floor.ts ("SHARDED RUNS") and the `e2e` jobs in .github/workflows/ci.yml.',
  );
  process.exit(1);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === import.meta.filename) {
  main();
}
