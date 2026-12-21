// Delivery Monitor's feed (./monitor.ts) and its writes (db/monitor.ts), against
// a real Postgres (PGlite).
//
// WHAT THESE PIN: the feed carries no money (the reason it exists), an op lands
// row by row in the order the browser applied it, an op that changes nothing
// writes nothing, and -- the other half of the A3 split -- a Financials save
// leaves the Monitor's settings where the Monitor put them.
//
// ONE DATABASE FOR THE FILE, reset per test by a full copy
// (`{ monitor: 'replace' }`), as db/snapshot.test.ts does: booting PGlite is about
// a second.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../db/pg.ts';
import { applyMonitorOpToStore } from '../db/monitor.ts';
import { assembleSnapshot, writeSnapshot } from '../db/snapshot.ts';
import { readMonitorFeed } from './monitor.ts';
import { computeCost } from '../src/engine/cost.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

let db: PgDatabase;

beforeAll(async () => {
  db = await openMemoryDb();
});

afterAll(async () => {
  await db.close();
});

const seeded = (): AppState => ({
  ...seedState(),
  tagRules: [{ tag: 'Admin', projectName: null }],
  burnArchive: [{ projectName: 'Old name' }],
  deliveryConfig: { mdPerSp: 0.5 },
});

beforeEach(async () => {
  await db.transact((tx) => writeSnapshot(tx, seeded(), 1, { monitor: 'replace' }));
});

describe('readMonitorFeed', () => {
  it('is null on a store with no snapshot', async () => {
    const empty = await openMemoryDb();
    try {
      expect(await readMonitorFeed(empty)).toBeNull();
    } finally {
      await empty.close();
    }
  });

  it('sends each project as its quoted fields and quoted man-days, nothing else', async () => {
    const feed = await readMonitorFeed(db);
    expect(feed).not.toBeNull();
    const state = seeded();
    const { projectMD } = computeCost(state);
    expect(feed!.projects).toHaveLength(state.projects.length);
    for (const p of feed!.projects) {
      expect(Object.keys(p).sort()).toEqual([
        'archived',
        'descoped',
        'estimateMonths',
        'id',
        'name',
        'quotedMD',
        'woByQuarter',
      ]);
      expect(p.quotedMD).toBe(projectMD.get(p.id) ?? 0);
    }
    expect(Object.keys(feed!).sort()).toEqual([
      'burnArchive',
      'deliveryConfig',
      'planLinks',
      'projectNames',
      'projects',
      'tagRules',
    ]);
  });

  it('carries no rate, euro or person anywhere in it', async () => {
    const text = JSON.stringify(await readMonitorFeed(db));
    const state = seeded();
    for (const banned of ['rate', 'Rate', 'contract', 'Contract', 'flex', 'cost', 'Cost']) {
      expect(text.includes(`"${banned}`)).toBe(false);
    }
    expect(state.resources.length).toBeGreaterThan(0);
    for (const person of state.resources) {
      expect(text.includes(JSON.stringify(person.name))).toBe(false);
    }
  });

  it('carries the Monitor settings as stored', async () => {
    const feed = await readMonitorFeed(db);
    expect(feed!.tagRules).toEqual([{ tag: 'Admin', projectName: null }]);
    expect(feed!.burnArchive).toEqual([{ projectName: 'Old name' }]);
    expect(feed!.deliveryConfig).toEqual({ mdPerSp: 0.5 });
  });
});

describe('applyMonitorOpToStore', () => {
  it('writes a rule, keeping the order the ops were applied in', async () => {
    expect(
      await applyMonitorOpToStore(db, { op: 'tagRule.set', tag: 'PMO/SM', projectName: 'Lumen' }),
    ).toBe(true);
    await applyMonitorOpToStore(db, { op: 'tagRule.set', tag: 'admin', projectName: 'Ops' });
    const feed = await readMonitorFeed(db);
    expect(feed!.tagRules).toEqual([
      { tag: 'admin', projectName: 'Ops' },
      { tag: 'PMO/SM', projectName: 'Lumen' },
    ]);
  });

  it('removes a rule, archives, restores and sets the factor', async () => {
    await applyMonitorOpToStore(db, { op: 'tagRule.remove', tag: 'ADMIN' });
    await applyMonitorOpToStore(db, { op: 'archive.add', projectName: 'Lumen' });
    await applyMonitorOpToStore(db, { op: 'archive.remove', projectName: 'old NAME' });
    await applyMonitorOpToStore(db, { op: 'config.set', mdPerSp: 0.8 });
    const feed = await readMonitorFeed(db);
    expect(feed!.tagRules).toEqual([]);
    expect(feed!.burnArchive).toEqual([{ projectName: 'Lumen' }]);
    expect(feed!.deliveryConfig).toEqual({ mdPerSp: 0.8 });
  });

  it('writes nothing, and says so, for an op that changes nothing', async () => {
    expect(await applyMonitorOpToStore(db, { op: 'archive.add', projectName: 'old name' })).toBe(
      false,
    );
    expect(await applyMonitorOpToStore(db, { op: 'config.set', mdPerSp: 0.5 })).toBe(false);
    expect(await applyMonitorOpToStore(db, { op: 'tagRule.remove', tag: 'none' })).toBe(false);
  });

  it('does not move the snapshot revision: it is not a snapshot save', async () => {
    const before = (await assembleSnapshot(db)).revision;
    await applyMonitorOpToStore(db, { op: 'config.set', mdPerSp: 2 });
    expect((await assembleSnapshot(db)).revision).toBe(before);
  });
});

describe('a Financials save and the Monitor settings', () => {
  it('keeps the stored settings when the saved snapshot carries an old copy', async () => {
    await applyMonitorOpToStore(db, { op: 'tagRule.set', tag: 'PMO/SM', projectName: 'Lumen' });
    await applyMonitorOpToStore(db, { op: 'config.set', mdPerSp: 0.8 });
    await applyMonitorOpToStore(db, { op: 'archive.add', projectName: 'Lumen' });

    // A Financials tab that booted before those ops: its copy says otherwise.
    const stale = { ...seeded(), tagRules: [], burnArchive: [], deliveryConfig: { mdPerSp: 1 } };
    await db.transact((tx) => writeSnapshot(tx, stale, 2));

    const feed = await readMonitorFeed(db);
    expect(feed!.tagRules).toEqual([
      { tag: 'Admin', projectName: null },
      { tag: 'PMO/SM', projectName: 'Lumen' },
    ]);
    expect(feed!.deliveryConfig).toEqual({ mdPerSp: 0.8 });
    expect(feed!.burnArchive).toEqual([{ projectName: 'Old name' }, { projectName: 'Lumen' }]);
  });

  it('a full copy replaces them', async () => {
    const copy = { ...seeded(), tagRules: [], burnArchive: [], deliveryConfig: { mdPerSp: 3 } };
    await db.transact((tx) => writeSnapshot(tx, copy, 2, { monitor: 'replace' }));
    const feed = await readMonitorFeed(db);
    expect(feed!.tagRules).toEqual([]);
    expect(feed!.burnArchive).toEqual([]);
    expect(feed!.deliveryConfig).toEqual({ mdPerSp: 3 });
  });
});
