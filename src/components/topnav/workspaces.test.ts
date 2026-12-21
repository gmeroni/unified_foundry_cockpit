// The workspace model: which links each workspace offers for which grants, which
// workspace a path belongs to, and where switching lands.

import { describe, expect, it } from 'vitest';
import {
  NO_PERMS,
  visibleWorkspaces,
  workspaceLanding,
  workspaceLinks,
  workspaceOf,
  type NavPerms,
} from './workspaces';

const cockpitOnly: NavPerms = { cockpit: true, planning: 'none', admin: false };
const planningReader: NavPerms = { cockpit: false, planning: 'read', admin: false };
const everything: NavPerms = { cockpit: true, planning: 'write', admin: true };

const labels = (ws: 'financials' | 'planning', perms: NavPerms) =>
  workspaceLinks(ws, perms).map((l) => l.label);

describe('workspaceLinks', () => {
  it('offers nothing to a person with no grants', () => {
    expect(visibleWorkspaces(NO_PERMS)).toEqual([]);
  });

  it('Financials needs the cockpit; Planning opens with either grant', () => {
    expect(visibleWorkspaces(cockpitOnly)).toEqual(['financials', 'planning']);
    expect(visibleWorkspaces(planningReader)).toEqual(['planning']);
    expect(labels('financials', planningReader)).toEqual([]);
  });

  it('Planning shows Delivery Monitor only to cockpit readers', () => {
    expect(labels('planning', planningReader)).toEqual(['Project Planning']);
    expect(labels('planning', everything)).toEqual([
      'Delivery Monitor',
      'Project Planning',
      'Settings',
    ]);
  });
});

describe('workspaceOf', () => {
  it('puts /plans and /timelines in Planning and the rest of the cockpit in Financials', () => {
    expect(workspaceOf('/plans')).toBe('planning');
    expect(workspaceOf('/plans/settings')).toBe('planning');
    expect(workspaceOf('/timelines/abc/activity')).toBe('planning');
    expect(workspaceOf('/')).toBe('financials');
    expect(workspaceOf('/contract')).toBe('financials');
    expect(workspaceOf('/admin')).toBeNull();
    // A prefix that only looks like a section is not one.
    expect(workspaceOf('/plansx')).toBeNull();
  });
});

describe('workspaceLanding', () => {
  it('returns the last page used in the workspace when it is still open', () => {
    expect(workspaceLanding('planning', everything, '/timelines/b1?view=gantt')).toBe(
      '/timelines/b1?view=gantt',
    );
  });

  it('falls back to the first link when the last page is closed to the person now', () => {
    // A Delivery Monitor page remembered by someone who lost the cockpit role.
    expect(workspaceLanding('planning', planningReader, '/plans')).toBe('/timelines');
    // A remembered page from the other workspace never counts.
    expect(workspaceLanding('planning', everything, '/roadmap')).toBe('/plans');
  });

  it('returns null for a workspace the person cannot enter', () => {
    expect(workspaceLanding('financials', planningReader, null)).toBeNull();
  });
});
