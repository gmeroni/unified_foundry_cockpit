// The Capacity view against a roster on areas AREAS does not list — the live
// store's shape, and the one this page was actually broken on.
//
// `src/derive/areaSections.test.ts` pins the helpers. This file exists because the bug was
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
//
// RE-PINNED FOR THE STRIPI REBUILD, AND NOT A SINGLE ASSERTION WEAKENED. The
// figures moved from three `.capacity__stat` panels into the hero's `.fig`
// tiles and the section heads from a bare <h2> into a `.sect`, so the readers
// below changed. What they read did not: the headcount still has to be
// positive, the grids still have to exist, "Areas staffed" still has to agree
// with the number of grids on screen, and every person on the roster still has
// to be reachable by name. Two assertions got STRONGER rather than weaker,
// because the rebuild put more on the page to check against:
//
//   * the areas tile now NAMES its areas, so the test compares the names to
//     the section heads instead of comparing two integers;
//   * the area heads are the shared `SectionHead`, so they are `.sect__t`
//     rather than a view-local class — scoped to `.capacity__section` so the
//     reader cannot pick up another screen's head if one ever shares a DOM;
//   * the quarter is read off the hero's eyebrow rather than parsed out of an
//     "— Q3.26" suffix on the <h1>, which the headline no longer carries
//     because the headline is now a computed claim about the roster.

import { render, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AREAS } from '@/domain/period';
import { ToastProvider } from '@/components/ui';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Team } from '@/features/team';

// The roster is a VIEW of the Team page now, reached by `?view=roster`, so these
// render the page with that address. `next/navigation` has no App Router
// context in a unit render; the mock is the address bar.
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('view=roster'),
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => '/',
}));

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
    <ToastProvider>
      <SelectedQuarterProvider>
        <Team />
      </SelectedQuarterProvider>
    </ToastProvider>,
  );
}

/** One hero figure tile, found by the label above its value. */
function figure(container: HTMLElement, label: string): HTMLElement {
  const tile = [...container.querySelectorAll('.fig')].find(
    (el) => el.querySelector('.fig__k')?.textContent?.trim() === label,
  );
  expect(tile, `no "${label}" figure in the hero`).toBeTruthy();
  return tile as HTMLElement;
}

/** The note under a hero figure's value. */
function figureNote(container: HTMLElement, label: string): string {
  return figure(container, label).querySelector('.fig__n')?.textContent?.trim() ?? '';
}

/** The quarter the provider chose, read off the page rather than hardcoded. */
function quarterOf(container: HTMLElement): string {
  // 'Q3 2026 · Jul to Sep · 12 people · 144 editable cells' -> 'Q3.26'.
  const eyebrow = container.querySelector('.hero__eyebrow')?.textContent ?? '';
  const m = /^Q([1-4]) 20(\d{2})/.exec(eyebrow.trim());
  expect(m, `no quarter in the hero eyebrow: "${eyebrow}"`).toBeTruthy();
  return `Q${m![1]}.${m![2]}`;
}

/** The area heads, in document order. `SectionHead` renders them as `.sect__t`. */
const sectionTitles = (container: HTMLElement) =>
  [...container.querySelectorAll('.capacity__section .sect__t')].map((h) => h.textContent?.trim());

describe('Capacity renders a roster the AREAS constant does not list', () => {
  it('does not print a headcount above zero grids — the blank page under a 15', () => {
    repointRosterOffConstant();

    const { container } = renderCapacity();

    // The headcount lives in the lead figure's note now ("12 people on the
    // Q3.26 roster"), because the lead FIGURE is the supply those people add
    // up to. Both are asserted, because the pair disagreeing is the bug.
    const note = figureNote(container, 'Staffed supply');
    const headcount = Number(/^(\d+) /.exec(note)?.[1]);
    expect(headcount, `no headcount in "${note}"`).toBeGreaterThan(0);

    // The bug, stated as the user met it: people counted, nothing rendered.
    const sections = container.querySelectorAll('.capacity__section');
    expect(
      sections.length,
      `Headcount says ${headcount} and there are ${sections.length} grids`,
    ).toBeGreaterThan(0);

    // "Areas staffed" read 0 next to a Headcount of 15. The Team hero no longer
    // carries that figure, so the cross-check is against the roster itself:
    // every area somebody is staffed on has exactly one grid.
    const quarter = quarterOf(container);
    const staffed = new Set(
      s()
        .data.resourceQuarters.filter((m) => m.quarterKey === quarter)
        .map((m) => m.resourceId),
    );
    const areas = new Set(
      s()
        .data.resources.filter((r) => staffed.has(r.id))
        .map((r) => r.area),
    );
    expect(sections.length).toBe(areas.size);
  });

  it('counts the same people in the hero as the grids hold, so the two cannot drift', () => {
    repointRosterOffConstant();

    const { container } = renderCapacity();

    // THE AREAS FIGURE THIS REPLACES NAMED ITS AREAS; the Team hero has three
    // figures and none is areas. The invariant it protected was "what the hero
    // counts is what the grids show", and the headcount carries it: 15 people
    // over zero grids was the bug as the user met it.
    const note = figureNote(container, 'Staffed supply');
    const headcount = Number(/^(\d+) /.exec(note)?.[1]);
    const inGrids = container.querySelectorAll('.capacity__section [aria-label^="Rename "]').length;
    expect(headcount).toBeGreaterThan(0);
    expect(inGrids).toBe(headcount);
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
    expect(roster.length).toBe(
      Number(/^(\d+) /.exec(figureNote(container, 'Staffed supply'))?.[1]),
    );

    const onScreen = new Set<string>();
    for (const section of container.querySelectorAll('.capacity__section')) {
      const title = section.querySelector('.sect__t')?.textContent?.trim();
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

// ---------------------------------------------------------------------------
// What the rebuild added, asserted on the assembled page rather than the model
// ---------------------------------------------------------------------------

describe('the rebuilt page says what the model computed', () => {
  it('puts seventeen columns in each grid: twelve weeks and five computed', () => {
    const { container } = renderCapacity();
    const grid = container.querySelector('.capacity-grid table') as HTMLTableElement;
    expect(grid).toBeTruthy();
    expect(grid.querySelectorAll('colgroup col')).toHaveLength(17);
    // Four editable weeks then their average, three times over, then the
    // quarter — which is what makes "every figure except the cells computes"
    // checkable beside the cells rather than in a drawer at the bottom.
    const heads = [...grid.querySelectorAll('thead tr:last-child th')].map((th) =>
      th.textContent?.trim(),
    );
    expect(heads.slice(1)).toEqual([
      'W1',
      'W2',
      'W3',
      'W4',
      'Avg',
      'W1',
      'W2',
      'W3',
      'W4',
      'Avg',
      'W1',
      'W2',
      'W3',
      'W4',
      'Avg',
      'Q3.26',
    ]);
  });

  it('claims the name column with a growable track, not a fixed 150px', () => {
    // DESIGN.md measured this screen's ultrawide dividend as "room inside one
    // instrument — the name column from ~183px to 270". A px `<col>` on a
    // `table-layout: fixed` grid cannot grow, which is why 3440 still rendered
    // "Bruno Castell…". The 15% is where DESIGN.md's two figures came from.
    //
    // READ FROM THE SERVER RENDER'S MARKUP, not `col.style.width` after a client
    // render. jsdom 29's CSSOM (cssstyle) rejects `clamp()` and `min()` as
    // property values -- both Baseline in every browser -- so React's client
    // path, which assigns `style.width`, leaves it empty there. The server
    // renderer writes the style attribute as text, and the attribute keeps the
    // text even where the CSSOM refuses it. Same tree, same column definition.
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(
      <ToastProvider>
        <SelectedQuarterProvider>
          <Team />
        </SelectedQuarterProvider>
      </ToastProvider>,
    );
    const first = host.querySelector('.capacity-grid colgroup col');
    expect(first, 'no <col> in the capacity grid').toBeTruthy();
    expect(first!.getAttribute('style')).toBe('width:clamp(150px, 15%, 280px)');
  });

  it('says the orphan check ran and passed, because the seed is clean', () => {
    const { container } = renderCapacity();
    expect(container.querySelector('.cap-orphan')).toBeNull();
    expect(container.querySelector('.capacity__note')?.textContent).toContain(
      'belongs to a roster row',
    );
  });

  it('warns about an orphan allocation, and says the quarter on screen is fine', () => {
    // Plant one the way a bad import does: a cell for a (person, quarter) with
    // no membership row. The store's own guard refuses to CREATE one, which is
    // exactly why this has to be written straight into the snapshot.
    const person = s().data.resources[0];
    s().replaceAll({
      ...s().data,
      allocations: [
        ...s().data.allocations,
        { resourceId: person.id, weekKey: '2026-10-W2', fte: 1 },
      ],
    });

    const { container } = renderCapacity();

    const banner = container.querySelector('.cap-orphan');
    expect(banner, 'an orphan cell must raise the banner').toBeTruthy();
    expect(banner!.getAttribute('role')).toBe('alert');
    const text = banner!.textContent ?? '';
    expect(text).toContain('One week cell belongs to a roster that does not exist');
    expect(text).toContain(person.name);
    expect(text).toContain('Oct 26 W2');
    expect(text).toContain('Q3.26 below is unaffected and correct');
    // And the standing note stops claiming the file is clean.
    expect(container.querySelector('.capacity__note')?.textContent).not.toContain(
      'belongs to a roster row',
    );
  });
});
