// Fixtures for the Mapping view's tests. Invented names only (check:seed).
//
// One extract that holds every line kind once, with numbers chosen so the
// distinct-versus-per-tag difference, the raw-versus-converted difference
// (mdPerSp is 0.5) and each rule's own count can be told apart:
//
//   ATLAS / Atlas    name tag (spelled two ways, one row)       s1 s2 s9
//   Basalt Edge      prefix of Basalt                            s3
//   Basalt           name tag, only on an ambiguous story        s9
//   Data Foundation  ride-along: its story is Atlas's            s2
//   Recon Rework     open (unmatched), with Contracts            s4 s5
//   Contracts        open                                        s4
//   Legacy           rule -> not project work                    s6
//   Harbor Mobile    rule -> Cinder                              s7
//   Stale Tag        rule -> "Gone Name", which no project has   s8
//   Epic Rule Tag    rule -> Atlas, carried by a Feature         s11 (inherited)
//   basalt           rule -> Cinder, but a name tag: never applies
//   s12 has no tag at all; s10 is Removed and counts nowhere.

import type { DevopsItem, TagRule } from '@/domain/plan';
import type { Project } from '@/domain/types';
import { fxProject } from '@/test/fixtures';
import { fixtureModel, story } from './plansFixtures';
import type { PlansModel } from './plansModel';

export const MAP_PROJECTS: Project[] = [
  fxProject('a1', {
    name: 'Atlas',
    order: 1,
    estimateMonths: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'],
    woByQuarter: { 'Q1.26': 'WO03', 'Q2.26': 'WO04' },
  }),
  fxProject('a2', {
    name: 'Atlas',
    order: 2,
    estimateMonths: ['2026-07', '2026-09'],
    woByQuarter: { 'Q3.26': 'WO07' },
  }),
  fxProject('a3', { name: 'Atlas', order: 3, descoped: true }),
  fxProject('a4', { name: 'Atlas', order: 4, archived: true }),
  fxProject('b1', { name: 'Basalt', order: 5, estimateMonths: ['2026-10', '2027-03'] }),
  fxProject('c1', { name: 'Cinder', order: 6 }),
  fxProject('e1', { name: 'Echo', order: 7 }),
];

export const MAP_MD = { a1: 60, a2: 40, a3: 5, a4: 9, b1: 120, c1: 30, e1: 20 };

export const MAP_RULES: TagRule[] = [
  { tag: 'Legacy', projectName: null },
  { tag: 'Harbor Mobile', projectName: 'Cinder' },
  { tag: 'Stale Tag', projectName: 'Gone Name' },
  { tag: 'Epic Rule Tag', projectName: 'Atlas' },
  { tag: 'basalt', projectName: 'Cinder' },
];

export const MAP_ITEMS: DevopsItem[] = [
  story('s1', ['ATLAS'], 5),
  story('s2', ['Atlas', 'Data Foundation'], 3),
  story('s3', ['Basalt Edge'], 8),
  story('s4', ['Recon Rework', 'Contracts'], 13),
  story('s5', ['Recon Rework'], 8),
  story('s6', ['Legacy'], 2),
  story('s7', ['Harbor Mobile'], 4),
  story('s8', ['Stale Tag'], 6),
  story('s9', ['Atlas', 'Basalt'], 7),
  story('s10', ['Atlas'], 99, 'Removed'),
  { ...story('f1', ['Epic Rule Tag'], null), type: 'Feature' },
  { ...story('s11', [], 9), parent: 'f1' },
  story('s12', [], 1),
];

export function mapModel(
  over: { items?: DevopsItem[] | null; rules?: TagRule[]; mdPerSp?: number } = {},
): PlansModel {
  return fixtureModel({
    planning: false,
    projects: MAP_PROJECTS,
    md: MAP_MD,
    items: over.items === undefined ? MAP_ITEMS : over.items,
    rules: over.rules ?? MAP_RULES,
    mdPerSp: over.mdPerSp ?? 0.5,
  });
}
