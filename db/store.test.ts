// The store's bootstrap and its optimistic-concurrency contract.
//
// The two-tab scenario is the reason this slice exists: before it, each tab PUT
// its whole snapshot with no version, so whichever saved last silently erased
// the other's work.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { StaleRevisionError, StateStore } from './store.ts';
import { seedState } from '../src/state/seed';

const dirs: string[] = [];
const stores: StateStore[] = [];

function newStore(options: { legacy?: unknown } = {}): StateStore {
  const dir = mkdtempSync(path.join(tmpdir(), 'ufrm-db-'));
  dirs.push(dir);
  const legacyJsonFile = path.join(dir, 'cockpit-state.json');
  if (options.legacy !== undefined) writeFileSync(legacyJsonFile, JSON.stringify(options.legacy));
  const store = new StateStore({
    dbFile: path.join(dir, 'cockpit.db'),
    legacyJsonFile,
    log: () => {},
  });
  stores.push(store);
  return store;
}

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('bootstrap', () => {
  it('seeds a brand-new database from db/seed.sql', () => {
    const store = newStore();
    expect(store.has()).toBe(true);
    expect(store.read().data.projects.length).toBe(seedState().projects.length);
  });

  it('imports an existing JSON store at the current schema version', () => {
    const legacy = seedState();
    legacy.projects[0]!.name = 'Imported from JSON';
    const store = newStore({ legacy });
    expect(store.read().data.projects[0]!.name).toBe('Imported from JSON');
  });

  it('refuses to import a JSON store below the current schema version', () => {
    // Migrating is the browser's job (state/migrations.ts). Rather than fork a
    // second copy of that chain server-side, the file is left for Data > Import.
    const legacy = { ...seedState(), schemaVersion: 4 };
    const store = newStore({ legacy });
    expect(store.has()).toBe(false);
    expect(store.revision()).toBe(0);
  });

  it('survives an unreadable JSON store', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ufrm-db-'));
    dirs.push(dir);
    const legacyJsonFile = path.join(dir, 'cockpit-state.json');
    writeFileSync(legacyJsonFile, '{ not json');
    const store = new StateStore({
      dbFile: path.join(dir, 'cockpit.db'),
      legacyJsonFile,
      log: () => {},
    });
    stores.push(store);
    expect(store.has()).toBe(false);
  });

  it('does not re-bootstrap a database that already holds a snapshot', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ufrm-db-'));
    dirs.push(dir);
    const dbFile = path.join(dir, 'cockpit.db');

    const first = new StateStore({ dbFile, log: () => {} });
    const edited = first.read().data;
    edited.projects[0]!.name = 'Edited';
    first.write(edited);
    const revision = first.revision();
    first.close();

    const second = new StateStore({ dbFile, log: () => {} });
    stores.push(second);
    expect(second.revision()).toBe(revision);
    expect(second.read().data.projects[0]!.name).toBe('Edited');
  });
});

describe('revision checking', () => {
  it('bumps the revision on every write', () => {
    const store = newStore();
    const start = store.revision();
    expect(store.write(store.read().data)).toBe(start + 1);
    expect(store.write(store.read().data)).toBe(start + 2);
  });

  it('accepts a write built on the current revision', () => {
    const store = newStore();
    const { data, revision } = store.read();
    expect(store.write(data, revision)).toBe(revision + 1);
  });

  it('refuses a write built on a stale revision', () => {
    const store = newStore();

    // Two tabs read the same snapshot.
    const tabA = store.read();
    const tabB = store.read();

    // A saves first and wins.
    store.write(
      { ...tabA.data, projects: tabA.data.projects.map((p) => ({ ...p, name: 'A' })) },
      tabA.revision,
    );

    // B's save is refused instead of erasing A's.
    expect(() => store.write(tabB.data, tabB.revision)).toThrow(StaleRevisionError);
    expect(store.read().data.projects[0]!.name).toBe('A');
  });

  it('reports both revisions on the conflict, so the client can resync', () => {
    const store = newStore();
    const stale = store.revision();
    store.write(store.read().data);
    try {
      store.write(store.read().data, stale);
      expect.unreachable('expected a StaleRevisionError');
    } catch (e) {
      expect(e).toBeInstanceOf(StaleRevisionError);
      expect((e as StaleRevisionError).expected).toBe(stale);
      expect((e as StaleRevisionError).actual).toBe(stale + 1);
    }
  });

  it('forces the write when no revision is supplied', () => {
    const store = newStore();
    store.write(store.read().data);
    expect(() => store.write(store.read().data)).not.toThrow();
  });

  it('does not bump the revision when the write is refused', () => {
    const store = newStore();
    store.write(store.read().data);
    const before = store.revision();
    expect(() => store.write(store.read().data, 0)).toThrow(StaleRevisionError);
    expect(store.revision()).toBe(before);
  });
});
