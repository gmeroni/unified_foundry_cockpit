// The workspace model: which links each workspace offers for which grants, which
// workspace a path belongs to, and where switching lands.

import { describe, expect, it } from 'vitest';
import { ALL_EDIT, FINANCIALS_PAGES, NO_GRANTS, type PageGrants } from '@/domain/pages';
import {
  firstOpenableHref,
  NO_PERMS,
  planningSettingsHref,
  visibleWorkspaces,
  workspaceLanding,
  workspaceLinks,
  workspaceOf,
  type NavPerms,
} from './workspaces';

const grants = (levels: Partial<PageGrants>): PageGrants => ({ ...NO_GRANTS, ...levels });
const perms = (levels: Partial<PageGrants>): NavPerms => ({ pages: grants(levels), admin: false });

/** What an old `viewer` role became: view on Financials and on Delivery Monitor. */
const cockpitOnly = perms({
  ...Object.fromEntries(FINANCIALS_PAGES.map((p) => [p, 'view'])),
  delivery_monitor: 'view',
});
const planningReader = perms({ project_planning: 'view' });
const everything: NavPerms = { pages: ALL_EDIT, admin: true };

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

describe('per-page links', () => {
  it('offers only the pages granted, in bar order', () => {
    const p = perms({ roadmap: 'view', team: 'edit' });
    expect(labels('financials', p)).toEqual(['Team', 'Roadmap']);
    expect(visibleWorkspaces(p)).toEqual(['financials']);
  });

  it('opens Planning settings at edit only, and falls back to Delivery Monitor settings', () => {
    expect(planningSettingsHref(perms({ planning_settings: 'view' }))).toBeNull();
    expect(planningSettingsHref(perms({ planning_settings: 'edit' }))).toBe('/timelines/settings');
    expect(planningSettingsHref(perms({ delivery_monitor: 'view' }))).toBe('/plans/settings');
    expect(labels('planning', perms({ planning_settings: 'edit' }))).toEqual(['Settings']);
  });

  it('finds the first page a person can open, or none', () => {
    expect(firstOpenableHref(grants({ contracting: 'view', project_planning: 'edit' }))).toBe(
      '/contract',
    );
    expect(firstOpenableHref(grants({ project_planning: 'view' }))).toBe('/timelines');
    expect(firstOpenableHref(grants({ planning_settings: 'view' }))).toBeNull();
    expect(firstOpenableHref(NO_GRANTS)).toBeNull();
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
    // A Delivery Monitor page remembered by someone who lost that page.
    expect(workspaceLanding('planning', planningReader, '/plans')).toBe('/timelines');
    // A remembered page from the other workspace never counts.
    expect(workspaceLanding('planning', everything, '/roadmap')).toBe('/plans');
  });

  it('returns null for a workspace the person cannot enter', () => {
    expect(workspaceLanding('financials', planningReader, null)).toBeNull();
  });
});
