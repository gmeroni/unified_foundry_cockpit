// The sharded e2e floor is what keeps `--shard` from becoming a way around
// e2e/coverage-floor.ts, so the cases that matter are the ones that must FAIL:
// a lost shard, a duplicated one, shards from different configs, and floors met
// by selection but not by execution. A checker nobody has watched fail is
// indistinguishable from `exit 0`.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkShards } from './check-e2e-floors.mjs';

const SCRIPT = fileURLToPath(new URL('./check-e2e-floors.mjs', import.meta.url));

const FLOORS = { setup: 1, chromium: 50, 'chromium-authz': 46 };

/** A shard record as e2e/coverage-floor.ts writes it; `counts` is selected AND executed. */
function shard(current, total, counts, overrides = {}) {
  return {
    name: `shard-${current}-of-${total}.json`,
    record: {
      format: 1,
      label: 'local selection',
      shard: { current, total },
      floors: FLOORS,
      selected: counts,
      executed: counts,
      ...overrides,
    },
  };
}

/** The real four-way split's shape: authz lands in only some shards. */
const healthy = () => [
  shard(1, 4, { setup: 1, chromium: 39 }),
  shard(2, 4, { setup: 1, chromium: 38 }),
  shard(3, 4, { setup: 1, 'chromium-authz': 50 }),
  shard(4, 4, {}),
];

describe('checkShards', () => {
  it('passes a complete set whose sums clear every floor', () => {
    const result = checkShards(healthy());
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary).toBe(
      'local selection (4 of 4 shards merged): setup=3/1 chromium=77/50 chromium-authz=50/46',
    );
  });

  it('fails when a shard did not report, even if the others clear the floors', () => {
    const [one, two, three] = healthy();
    const result = checkShards([one, two, three]);
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual(['shard 4/4 did not report']);
  });

  it('fails when a shard reported twice', () => {
    const shards = healthy();
    const result = checkShards([...shards, { ...shards[2], name: 'copy.json' }]);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain('shard 3/4 reported 2 times: shard-3-of-4.json, copy.json');
  });

  it('fails a project whose floor is met by selection but not by what ran', () => {
    const shards = healthy();
    shards[2] = shard(
      3,
      4,
      { setup: 1, 'chromium-authz': 50 },
      {
        executed: { setup: 1, 'chromium-authz': 2 },
      },
    );
    const result = checkShards(shards);
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual(['chromium-authz RAN 2 tests, expected at least 46']);
  });

  it('fails a project no shard selected, which is a project that collapsed', () => {
    const shards = healthy();
    shards[2] = shard(3, 4, { setup: 1 });
    const result = checkShards(shards);
    expect(result.problems).toEqual([
      'chromium-authz selected 0 tests, expected at least 46',
      'chromium-authz RAN 0 tests, expected at least 46',
    ]);
  });

  it('fails shards that disagree about the floors, the label or the shard count', () => {
    const shards = healthy();
    shards[1] = shard(2, 4, { setup: 1, chromium: 38 }, { floors: { ...FLOORS, chromium: 10 } });
    shards[3] = shard(4, 5, {}, { label: 'preview selection' });
    const { ok, problems } = checkShards(shards);
    expect(ok).toBe(false);
    expect(problems).toContain("shard-2-of-4.json: its floors differ from shard-1-of-4.json's");
    expect(problems).toContain('shard-4-of-5.json: says 5 shards, shard-1-of-4.json says 4');
    expect(problems).toContain(
      'shard-4-of-5.json: label "preview selection" differs from "local selection" (shard-1-of-4.json)',
    );
  });

  it('accepts the same floors written in another key order', () => {
    const shards = healthy();
    const reordered = { 'chromium-authz': 46, chromium: 50, setup: 1 };
    shards[1] = shard(2, 4, { setup: 1, chromium: 38 }, { floors: reordered });
    expect(checkShards(shards).ok).toBe(true);
  });

  it('fails an empty floor set, which any run would satisfy', () => {
    const shards = healthy().map((s) => ({ ...s, record: { ...s.record, floors: {} } }));
    expect(checkShards(shards).problems).toContain(
      'the shards carry no floors, and an empty floor set passes any run',
    );
  });

  it('fails a file that is not a shard record, and no files at all', () => {
    expect(checkShards([{ name: 'x.json', record: { format: 2 } }]).problems).toEqual([
      'x.json: not a format-1 shard record',
    ]);
    expect(checkShards([]).problems).toEqual(['no shard files found']);
  });
});

describe('the CLI', () => {
  let dir;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (shards) => {
    dir = mkdtempSync(path.join(tmpdir(), 'e2e-floors-'));
    for (const { name, record } of shards) {
      writeFileSync(path.join(dir, name), JSON.stringify(record));
    }
    try {
      const stdout = execFileSync(process.execPath, [SCRIPT, dir], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
      return { code: 0, stdout, stderr: '' };
    } catch (error) {
      return { code: error.status, stdout: error.stdout, stderr: error.stderr };
    }
  };

  it('exits 0 and prints the merged counts for a healthy set', () => {
    const { code, stdout } = run(healthy());
    expect(code).toBe(0);
    expect(stdout).toContain('setup=3/1 chromium=77/50 chromium-authz=50/46');
  });

  it('exits 1 and names the missing shard', () => {
    const { code, stderr } = run(healthy().slice(0, 3));
    expect(code).toBe(1);
    expect(stderr).toContain('shard 4/4 did not report');
  });
});
