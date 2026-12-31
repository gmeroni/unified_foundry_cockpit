// Which e2e spec files one CI shard runs. `node scripts/e2e-shard-files.mjs 2`
// prints them, space separated, for `playwright test <files>`.
//
// WHY NOT `--shard=i/n` ALONE. It cuts by test COUNT, and the cost of a spec is
// not its count: `contrast.spec.ts` is 7 tests and about 107 s, `timelines-presence`
// is ONE test and about 49 s, `timelines-authz` is 23 tests and 24 s. In the run
// this replaced, four count-balanced shards came to 212/173/53/5 seconds of tests
// (222/180/59/10 measured), so the job was as slow as its slowest slice, twice the
// 118 s an even split would give. Playwright 1.63 has no config switch for
// duration-aware sharding, so the weights are written down here instead.
//
// SHARDS 1-3 ARE LISTS, SHARD 4 IS EVERYTHING ELSE. A spec added tomorrow lands in
// shard 4 and runs; it cannot be forgotten, which is the failure a hand-picked
// split was rejected for before. scripts/e2e-shard-files.test.mjs fails when a
// listed file no longer exists, and when a file is listed twice.
//
// Weights (seconds of test time in the CI run of 2026-12-31, setup excluded):
//   shard 1  contrast 107, money 10, page-access 7                      about 124
//   shard 2  frame 68, timelines-presence 49, concurrency 5             about 122
//   shard 3  timelines 62, timelines-authz 24, timelines-commercial 8   about  94
//   shard 4  the rest: authz 20, roadmap 18, smoke 13, ...              about  71
// Re-measure when a spec grows: the numbers are in each shard's `list` log.
//
// The coverage floor still sees four shards: the reporter reads `E2E_SHARD=i/n`
// (e2e/coverage-floor.ts) where it used to read `--shard`, and
// scripts/check-e2e-floors.mjs merges the same records.

import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LISTED = {
  1: ['contrast.spec.ts', 'money.spec.ts', 'page-access.spec.ts'],
  2: ['frame.spec.ts', 'timelines-presence.spec.ts', 'concurrency.spec.ts'],
  3: ['timelines.spec.ts', 'timelines-authz.spec.ts', 'timelines-commercial.spec.ts'],
};

export const SHARDS = 4;

const E2E_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e');

export function specFiles(dir = E2E_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.spec.ts'))
    .sort();
}

/** The spec files shard `n` (1-based) runs, as `e2e/<name>` paths. */
export function filesForShard(n, all = specFiles()) {
  if (!Number.isInteger(n) || n < 1 || n > SHARDS) throw new Error(`shard must be 1..${SHARDS}`);
  const listed = new Set(Object.values(LISTED).flat());
  const names =
    n < SHARDS ? LISTED[n].filter((f) => all.includes(f)) : all.filter((f) => !listed.has(f));
  return names.map((f) => `e2e/${f}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(filesForShard(Number(process.argv[2])).join(' '));
}
