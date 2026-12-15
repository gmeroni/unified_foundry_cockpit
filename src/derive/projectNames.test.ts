import { describe, expect, it } from 'vitest';
import type { Project, ProjectName } from '@/domain/types';
import { normaliseProjectName, projectNameKey, projectNameReport } from './projectNames';

type P = Pick<Project, 'id' | 'name' | 'archived'>;

const p = (id: string, name: string, archived = false): P => ({ id, name, archived });
const n = (id: string, name: string): ProjectName => ({ id, name });

describe('normaliseProjectName', () => {
  it('trims and collapses every whitespace run to one space, and keeps case', () => {
    expect(normaliseProjectName('  Upload \t  Hub\n')).toBe('Upload Hub');
    expect(normaliseProjectName('Upload HUB')).toBe('Upload HUB');
    expect(projectNameKey(' Upload  HUB ')).toBe('upload hub');
  });
});

describe('projectNameReport', () => {
  const list = [n('a', 'Upload Hub'), n('b', 'Data Lake')];

  it('flags nothing and counts no conformance while the list is empty', () => {
    const r = projectNameReport([p('1', 'Anything'), p('2', 'Upload Hub - Q4.26')], []);
    expect(r.hasList).toBe(false);
    expect(r.offListProjectIds.size).toBe(0);
    expect(r.suggestionFor.size).toBe(0);
    expect(r.conformance).toBeNull();
    // ...but still lists every name in use, which is what "Add all" seeds from.
    expect(r.offList.map((g) => g.name)).toEqual(['Anything', 'Upload Hub - Q4.26']);
    expect(r.addable).toEqual(['Anything', 'Upload Hub - Q4.26']);
  });

  it('matches after normalising, then exactly and CASE-SENSITIVELY', () => {
    const r = projectNameReport(
      [p('1', ' Upload  Hub '), p('2', 'Upload HUB'), p('3', 'Data Lake')],
      list,
    );
    expect(r.offListProjectIds).toEqual(new Set(['2']));
    expect(r.usage).toEqual([
      { id: 'a', name: 'Upload Hub', projects: 1, archived: 0 },
      { id: 'b', name: 'Data Lake', projects: 1, archived: 0 },
    ]);
    // "Upload HUB" differs only in case: it cannot be added, it can be renamed.
    expect(r.offList).toEqual([
      {
        name: 'Upload HUB',
        projects: 1,
        archived: 0,
        projectIds: ['2'],
        sameButCase: 'Upload Hub',
        suggestion: 'Upload Hub',
      },
    ]);
    expect(r.addable).toEqual([]);
  });

  it('counts duplicate names as one standard name used twice', () => {
    // Two tranches, one name: the intended state, not a flag.
    const r = projectNameReport([p('1', 'Upload Hub'), p('2', 'Upload Hub')], list);
    expect(r.usage[0]).toMatchObject({ name: 'Upload Hub', projects: 2 });
    expect(r.offListProjectIds.size).toBe(0);
    expect(r.conformance).toEqual({ standard: 2, live: 2 });
  });

  it('groups off-list names, archived included but counted apart', () => {
    const r = projectNameReport(
      [
        p('1', 'Ledger Sync'),
        p('2', 'Ledger  Sync', true),
        p('3', 'Old Pilot', true),
        p('4', 'Ledger Sync'),
        p('5', 'Upload Hub', true),
      ],
      list,
    );
    expect(r.offList.map((g) => [g.name, g.projects, g.archived])).toEqual([
      ['Ledger Sync', 3, 1],
      // Only archived projects carry it, so it sinks below a live name.
      ['Old Pilot', 1, 1],
    ]);
    // Archived projects are marked too: removing or adding a name reaches them.
    expect(r.offListProjectIds).toEqual(new Set(['1', '2', '3', '4']));
    expect(r.usage[0]).toMatchObject({ projects: 1, archived: 1 });
    expect(r.addable).toEqual(['Ledger Sync', 'Old Pilot']);
  });

  it('measures conformance over LIVE projects only', () => {
    const r = projectNameReport(
      [p('1', 'Upload Hub'), p('2', 'Upload Hub', true), p('3', 'Stray'), p('4', 'Data Lake')],
      list,
    );
    expect(r.conformance).toEqual({ standard: 2, live: 3 });
  });

  it('suggests the standard name an off-list one starts with, longest first, at a break', () => {
    const r = projectNameReport(
      [
        p('1', 'Upload Hub - Q4.26'),
        p('2', 'Upload Hub Archive (Q1)'),
        p('3', 'Upload Hubris'),
        p('4', 'upload hub tranche 2'),
      ],
      [...list, n('c', 'Upload Hub Archive')],
    );
    const by = new Map(r.offList.map((g) => [g.name, g.suggestion]));
    expect(by.get('Upload Hub - Q4.26')).toBe('Upload Hub');
    expect(by.get('Upload Hub Archive (Q1)')).toBe('Upload Hub Archive');
    // Mid-word is not a prefix: "Hubris" is not a tranche of "Hub".
    expect(by.get('Upload Hubris')).toBeNull();
    expect(by.get('upload hub tranche 2')).toBe('Upload Hub');
    expect(r.suggestionFor.get('1')).toBe('Upload Hub');
    expect(r.suggestionFor.has('3')).toBe(false);
    // A suggested name may still be added on its own row, never by "Add all".
    expect(r.addable).toContain('Upload Hub - Q4.26');
    expect(r.addAll).toEqual(['Upload Hubris']);
  });

  it('lets "Add all" seed an empty list with every name, since nothing is suggested yet', () => {
    const r = projectNameReport([p('1', 'Upload Hub'), p('2', 'Upload Hub - Q4.26')], []);
    expect(r.addAll).toEqual(r.addable);
    expect(r.addAll).toHaveLength(2);
  });

  it('never offers two names that differ only in case to "Add all"', () => {
    const r = projectNameReport(
      [p('1', 'Ledger Sync'), p('2', 'Ledger Sync'), p('3', 'ledger sync')],
      list,
    );
    expect(r.offList.map((g) => g.name)).toEqual(['Ledger Sync', 'ledger sync']);
    expect(r.addable).toEqual(['Ledger Sync']);
  });
});
