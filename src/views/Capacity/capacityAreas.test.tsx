// The Capacity view against a roster on areas AREAS does not list — the live
// store's shape, and the one this page was actually broken on.
//
// `areaSections.test.ts` pins the helpers. This file exists because the bug was
// never in a helper: it was in what the assembled page did with one, and the
// proof it was fixed was a unit test plus a database read. Nobody ever rendered
// the view against the shape that broke it. So this renders the real component,
// with a store whose people are all on areas the constant has never heard of,
// and asserts the two things the user actually saw go wrong:
//
//   1. "Headcount 15" above zero grids — sections came from AREAS, not the data.
//   2. An Area dropdown offering only the two names nobody was on, so the fix
//      for (1) could not be maintained by hand either.
//
// The seed uses AREAS' own names, so every test here REPOINTS the roster first.
// Without that, the broken code and the fixed code render identically and this
// file would pass against the bug.

import { render, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { AREAS } from '@/domain/period';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Capacity } from './index';

const s = () => useStore.getState();

/** The live store's split: 3 on Governance, 12 on Execution, none on AREAS. */
const OFF_CONSTANT = ['Governance', 'Execution'] as const;

beforeEach(() => {
  s().resetToSeed();
});

/** Move every person onto an area the constant does not list, 1-in-5 / 4-in-5. */
function repointRosterOffConstant() {
  const people = s().data.resources;
  expect(people.length, 'seed must have a roster to repoint').toBeGreaterThan(0);
  people.forEach((r, i) => {
    s().updateResource(r.id, { area: i % 5 === 0 ? OFF_CONSTANT[0] : OFF_CONSTANT[1] });
  });
  for (const r of s().data.resources) {
    expect(AREAS, `${r.name} must be off the constant for this test to bite`).not.toContain(r.area);
  }
}

function renderCapacity() {
  return render(
    <SelectedQuarterProvider>
      <Capacity />
    </SelectedQuarterProvider>,
  );
}

/** The number printed under a summary tile's label, e.g. Headcount. */
function statValue(container: HTMLElement, label: string): number {
  const tile = [...container.querySelectorAll('.capacity__stat')].find(
    (el) => el.querySelector('.capacity__stat-label')?.textContent?.trim() === label,
  );
  expect(tile, `no "${label}" tile on the page`).toBeTruthy();
  return Number(tile!.querySelector('.capacity__stat-value')?.textContent?.trim());
}

/** The quarter the provider chose, read off the page rather than hardcoded. */
function quarterOf(container: HTMLElement): string {
  const q = container.querySelector('h1')?.textContent?.split('—').at(-1)?.trim();
  expect(q, 'no quarter in the page heading').toMatch(/^Q[1-4]\.\d{2}$/);
  return q!;
}

const sectionTitles = (container: HTMLElement) =>
  [...container.querySelectorAll('.capacity__section-title')].map((h) => h.textContent?.trim());

describe('Capacity renders a roster the AREAS constant does not list', () => {
  it('does not print a headcount above zero grids — the blank page under a 15', () => {
    repointRosterOffConstant();

    const { container } = renderCapacity();

    const headcount = statValue(container, 'Headcount');
    expect(headcount).toBeGreaterThan(0);

    // The bug, stated as the user met it: people counted, nothing rendered.
    const sections = container.querySelectorAll('.capacity__section');
    expect(
      sections.length,
      `Headcount says ${headcount} and there are ${sections.length} grids`,
    ).toBeGreaterThan(0);

    // "Areas staffed" read 0 next to a Headcount of 15. It must agree now.
    expect(statValue(container, 'Areas staffed')).toBe(sections.length);
  });

  it('gives every area in the data its own section, in the helper’s order', () => {
    repointRosterOffConstant();

    const { container } = renderCapacity();

    // Both unknown, so alphabetical: Execution before Governance.
    expect(sectionTitles(container)).toEqual(['Execution', 'Governance']);
  });

  it('offers those areas in the Add form, so the team can be added to', () => {
    repointRosterOffConstant();

    const { container, getByLabelText } = renderCapacity();

    const areaSelect = getByLabelText('Area') as HTMLSelectElement;
    const offered = [...areaSelect.options].map((o) => o.value);

    // The write half: the dropdown was AREAS.map(...), so against this roster
    // it offered Platform and Delivery — neither of them a section on screen —
    // and a new colleague could not be put on the team everyone else is on.
    for (const title of sectionTitles(container)) {
      expect(offered, `"${title}" is on screen but cannot be chosen`).toContain(title);
    }

    // Defaulting to AREAS[0] pre-selected an area with nobody on it.
    expect(offered[0]).toBe('Execution');
    expect(areaSelect.value).toBe('Execution');
  });

  it('still behaves exactly as before on a seed that uses the constant', () => {
    // No repoint: the regression must not have moved the normal case.
    const { container, getByLabelText } = renderCapacity();

    const titles = sectionTitles(container);
    expect(titles.length).toBeGreaterThan(0);
    for (const title of titles) expect(AREAS).toContain(title);

    const areaSelect = getByLabelText('Area') as HTMLSelectElement;
    expect([...areaSelect.options].map((o) => o.value)).toEqual([...AREAS]);
  });

  it('keeps every person reachable: the grids hold the whole roster, by name', () => {
    repointRosterOffConstant();

    const { container } = renderCapacity();

    // What "blank" actually cost: every weekly cell in the database and not one
    // of them on screen. A heading per area is not the fix — the people are.
    //
    // Scoped to the SELECTED QUARTER's roster, not `data.resources`, because
    // that is what this page is about; index.tsx's header says why at length.
    const quarter = quarterOf(container);
    const staffed = new Set(
      s()
        .data.resourceQuarters.filter((m) => m.quarterKey === quarter)
        .map((m) => m.resourceId),
    );
    const roster = s().data.resources.filter((r) => staffed.has(r.id));
    expect(roster.length).toBe(statValue(container, 'Headcount'));

    const onScreen = new Set<string>();
    for (const section of container.querySelectorAll('.capacity__section')) {
      const title = section.querySelector('.capacity__section-title')?.textContent?.trim();
      const grid = within(section as HTMLElement).queryAllByRole('grid');
      expect(grid.length, `"${title}" has a heading but no grid`).toBe(1);

      for (const person of roster.filter((r) => r.area === title)) {
        // The name is an editable cell, so it is the input's accessible name
        // rather than text — see ResourceNameCell.
        expect(
          within(section as HTMLElement).queryAllByLabelText(`Rename ${person.name}`).length,
          `${person.name} is on ${title} but not in its grid`,
        ).toBe(1);
        onScreen.add(person.id);
      }
    }
    expect(onScreen.size).toBe(roster.length);
  });
});
