// The CI e2e split is a hand-kept list, so the cases that matter are the ones
// that would silently stop a spec running: a listed file that was renamed, a file
// listed in two shards, and a spec that no shard picks up.

import { describe, expect, it } from 'vitest';
import { LISTED, SHARDS, filesForShard, specFiles } from './e2e-shard-files.mjs';

describe('e2e shard assignment', () => {
  const all = specFiles();

  it('lists only files that exist (a rename must not silently drop a spec)', () => {
    for (const f of Object.values(LISTED).flat()) expect(all, f).toContain(f);
  });

  it('lists no file twice', () => {
    const flat = Object.values(LISTED).flat();
    expect(new Set(flat).size).toBe(flat.length);
  });

  it('runs every spec file in exactly one shard', () => {
    const seen = [];
    for (let n = 1; n <= SHARDS; n += 1) seen.push(...filesForShard(n));
    expect(seen.sort()).toEqual(all.map((f) => `e2e/${f}`).sort());
  });

  it('sends a spec nobody listed to the last shard, where it runs', () => {
    const withNew = [...all, 'brand-new.spec.ts'];
    expect(filesForShard(SHARDS, withNew)).toContain('e2e/brand-new.spec.ts');
    for (let n = 1; n < SHARDS; n += 1) {
      expect(filesForShard(n, withNew)).not.toContain('e2e/brand-new.spec.ts');
    }
  });

  it('refuses a shard outside 1..4', () => {
    expect(() => filesForShard(0)).toThrow();
    expect(() => filesForShard(5)).toThrow();
  });
});
