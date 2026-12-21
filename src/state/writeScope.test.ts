// The store's write scope: an edit outside the person's pages is not made, an
// edit inside them is, and adopting the server's snapshot is never measured.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_GRANTS } from '@/domain/pages';
import { seedState } from './seed';
import { useStore } from './store';
import { onWriteRefused, setWriteScope, withoutScope } from './writeScope';

const s = () => useStore.getState();
const heard: string[] = [];
let stop: () => void = () => {};

beforeEach(() => {
  setWriteScope(null);
  s().resetToSeed();
  heard.length = 0;
  stop = onWriteRefused((m) => heard.push(m));
});
afterEach(() => {
  stop();
  setWriteScope(null);
});

describe('the store under a write scope', () => {
  it('makes an edit on a page the person may edit', () => {
    setWriteScope({ ...NO_GRANTS, team: 'edit' });
    const a = s().data.allocations[0]!;
    s().setAllocation(a.resourceId, a.weekKey, a.fte + 0.5);
    expect(s().data.allocations.find((x) => x === a)).toBeUndefined();
    expect(heard).toEqual([]);
  });

  it('refuses an edit on a page the person may only view, and says which page', () => {
    setWriteScope({ ...NO_GRANTS, team: 'edit', estimates: 'view' });
    const before = s().data;
    const project = before.projects[0]!;
    s().updateProject(project.id, { descoped: !project.descoped });
    expect(s().data).toBe(before);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain('Project Estimates');
  });

  it('refuses an import that changes pages the person cannot edit', () => {
    setWriteScope({ ...NO_GRANTS, financials_settings: 'edit' });
    const changed = seedState();
    changed.allocations = [];
    const before = s().data;
    s().replaceAll(changed);
    expect(s().data).toBe(before);
    expect(heard[0]).toContain('Team');
  });

  it('adopts the server snapshot whatever it changes', () => {
    setWriteScope({ ...NO_GRANTS, team: 'view' });
    const changed = seedState();
    changed.allocations = [];
    withoutScope(() => s().replaceAll(changed));
    expect(s().data.allocations).toEqual([]);
    expect(heard).toEqual([]);
  });

  it('refuses nothing while disarmed', () => {
    const project = s().data.projects[0]!;
    s().updateProject(project.id, { descoped: !project.descoped });
    expect(s().data.projects[0]!.descoped).toBe(!project.descoped);
  });
});
