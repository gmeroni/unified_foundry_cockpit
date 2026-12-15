// planRenames is the only part of `npm run rename:projects` that decides
// anything; the CLI around it reads, prints and writes. These pin the refusals,
// because every one of them stands between a typo and the live store.

import { describe, expect, it } from 'vitest';
import { planRenames } from './rename-plan.mjs';

const projects = [
  { id: 'p1', name: 'Harbour Onboarding' },
  { id: 'p2', name: 'Harbour Onboarding - Q4' },
  { id: 'p3', name: 'Fathom Analytics' },
  { id: 'p4', name: 'Twin' },
  { id: 'p5', name: 'Twin' },
];

describe('planRenames', () => {
  it('renames by current name and leaves unnamed projects alone', () => {
    const plan = planRenames(projects, { 'Harbour Onboarding - Q4': 'Harbour Onboarding' });
    expect(plan.problems).toEqual([]);
    expect(plan.changes).toEqual([
      { id: 'p2', from: 'Harbour Onboarding - Q4', to: 'Harbour Onboarding' },
    ]);
  });

  it('allows several projects to end on one name — the point of the convention', () => {
    const plan = planRenames(projects, {
      'Harbour Onboarding - Q4': 'Harbour',
      'Harbour Onboarding': 'Harbour',
    });
    expect(plan.problems).toEqual([]);
    expect(plan.changes.map((c) => c.id).sort()).toEqual(['p1', 'p2']);
  });

  it('reports a rename to the same name as unchanged, not as a change', () => {
    const plan = planRenames(projects, { 'Fathom Analytics': 'Fathom Analytics' });
    expect(plan.changes).toEqual([]);
    expect(plan.unchanged).toEqual(['Fathom Analytics']);
  });

  it('refuses a name no project has', () => {
    const plan = planRenames(projects, { 'Fathom Analytic': 'Fathom' });
    expect(plan.problems).toEqual(['"Fathom Analytic": no project has this name']);
  });

  it('refuses a name several projects share', () => {
    const plan = planRenames(projects, { Twin: 'Single' });
    expect(plan.problems).toEqual(['"Twin": 2 projects share this name — ambiguous']);
  });

  it.each([
    ['', 'is empty'],
    [' Padded', 'has leading or trailing spaces'],
    ['Two  spaces', 'has doubled spaces or a line break'],
    ['Line\nbreak', 'has doubled spaces or a line break'],
    [42, 'is not a string'],
  ])('refuses the new name %j', (to, why) => {
    const plan = planRenames(projects, { 'Fathom Analytics': to });
    expect(plan.problems).toEqual([`"Fathom Analytics": new name ${why}`]);
  });

  it('returns no changes at all when any entry is refused', () => {
    const plan = planRenames(projects, {
      'Harbour Onboarding - Q4': 'Harbour Onboarding',
      Nobody: 'Somebody',
    });
    expect(plan.problems).toHaveLength(1);
    expect(plan.changes).toEqual([]);
  });

  it('refuses a list that is not an object', () => {
    expect(planRenames(projects, ['a']).problems).toHaveLength(1);
    expect(planRenames(projects, null).problems).toHaveLength(1);
  });
});
