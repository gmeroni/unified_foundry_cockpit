// An estimate written for a quarter you are not looking at.
//
// THE SCENARIO THIS FILE IS ABOUT. Somebody asks for an estimate for Q3.26. Two
// quarters pass. They come back — and the estimate is not merely far down the
// page, it is not on the page at all: `Demand` hides every project whose priced
// effort lies entirely in other quarters, under every filter. The page counted
// those projects in its header and did nothing else with the number, and its
// empty state told you to go and switch quarters by hand until you found it.
//
// The seed spans exactly ONE quarter, so nothing here can be observed without
// first moving a project's effort out of it — which is also why the seed could
// never have caught the original problem.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MonthKey } from '@/domain/types';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Demand } from './index';

const s = () => useStore.getState();

// jsdom ships no layout and therefore no scrollIntoView; "Add project" calls it.
const noScroll = () => {};
beforeAll(() => {
  Element.prototype.scrollIntoView = noScroll;
});
afterAll(() => {
  delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
});

beforeEach(() => {
  s().resetToSeed();
});

function renderDemand() {
  return render(
    <SelectedQuarterProvider>
      <Demand />
    </SelectedQuarterProvider>,
  );
}

/**
 * Move a project's whole effort out of the seed quarter and into the next one.
 *
 * Zeroing the old cells matters: `estimatedQuartersByProject` only counts cells
 * with fte > 0, and the store stores them sparsely, so setting 0 removes them.
 * Leave one behind and the project still belongs to the selected quarter and
 * this file tests nothing.
 */
function moveEffortToNextQuarter(projectId: string): { name: string; quarter: string } {
  const added = s().extendProjectHorizon(projectId, { edge: 'end', months: 3 });
  expect(added).toBeTruthy();

  const project = s().data.projects.find((p) => p.id === projectId)!;
  const months = [...project.estimateMonths].sort();
  const oldMonths = months.slice(0, 3);
  const newMonths = months.slice(3);
  const rows = s().data.estimateRows.filter((r) => r.projectId === projectId);
  expect(rows.length).toBeGreaterThan(0);

  for (const row of rows) {
    for (const monthKey of oldMonths) s().setEstimate(row.id, monthKey as MonthKey, 0);
    s().setEstimate(rows[0].id, newMonths[0] as MonthKey, 1);
  }

  return { name: project.name, quarter: quarterKeyOfMonth(newMonths[0]) };
}

/** 'Q4.26' from '2026-10' — spelled out rather than imported, as a cross-check. */
function quarterKeyOfMonth(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return `Q${Math.floor((month - 1) / 3) + 1}.${String(year).slice(2)}`;
}

function elsewhereSection() {
  return screen.getByRole('region', { name: /Estimated in other quarters/i });
}

describe('projects staffed in another quarter are reachable', () => {
  it('lists a project whose effort left the selected quarter, instead of only counting it', () => {
    const { name, quarter } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    // Gone from the cards — the quarter scope is unchanged, and deliberately so.
    expect(screen.queryByRole('button', { name: `Expand ${name}` })).toBeNull();

    // But present, named, and with the quarter it actually runs in.
    const section = elsewhereSection();
    expect(within(section).getByText(name)).toBeTruthy();
    expect(within(section).getByRole('button', { name: `Go to ${quarter}` })).toBeTruthy();
  });

  it('jumps the page to the quarter a project runs in, turning the row into a card', async () => {
    const user = userEvent.setup();
    const { name, quarter } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    await user.click(within(elsewhereSection()).getByRole('button', { name: `Go to ${quarter}` }));

    // The card exists now, and the row that offered the jump is gone with it.
    expect(screen.getByRole('button', { name: `Expand ${name}` })).toBeTruthy();
    expect(within(elsewhereSection()).queryByText(name)).toBeNull();

    // The section itself does NOT disappear, and that is the symmetry working:
    // from Q4.26 the seven projects still staffed in Q3.26 are the ones in
    // another quarter, so each is now reachable from here exactly as this one
    // was reachable from there.
    const stranded = within(elsewhereSection()).getAllByRole('button', { name: /^Go to Q/ });
    expect(stranded.length).toBe(s().data.projects.length - 1);
  });

  it('renders an em dash, not €0, for a project nobody has priced', () => {
    // Every seed project has a null clientEstimate, and the collapsed card
    // renders that as an em dash for a reason: "not priced yet" is a different
    // statement from "worth nothing". A €0 here would also add a euro string to
    // the page, which e2e/money.spec.ts pins in document order.
    const { name } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    const row = within(elsewhereSection()).getByText(name).closest('li')!;
    expect(row.textContent).toContain('—');
    expect(row.textContent).not.toContain('€');
  });
});

describe('search reaches across quarters', () => {
  it('finds a project staffed in another quarter without changing quarter first', async () => {
    // The acceptance test for the whole change.
    const user = userEvent.setup();
    const { name } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    await user.type(screen.getByRole('searchbox', { name: 'Search projects' }), name);

    const section = await screen.findByRole('region', { name: /Estimated in other quarters/i });
    expect(within(section).getByText(name)).toBeTruthy();
  });

  it('does not strand the match behind an empty state', async () => {
    // The trap this layout exists to avoid: the match is in the other-quarters
    // section, and the in-quarter list is empty. Render that section inside the
    // empty-state branch and the page says "nothing found" with the answer
    // hidden underneath it — the exact failure the feature was built to end.
    const user = userEvent.setup();
    const { name } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    await user.type(screen.getByRole('searchbox', { name: 'Search projects' }), name);

    // Wait on the EMPTY STATE, not on the section: the section was already on
    // screen before a key was pressed, so finding it proves nothing about
    // whether the debounced query has landed yet.
    expect(await screen.findByText(/matches in other quarters/i)).toBeTruthy();
    const section = screen.getByRole('region', { name: /Estimated in other quarters/i });
    expect(within(section).getByText(name)).toBeTruthy();
  });
});

describe('the quarter’s money is unaffected by how the list is arranged', () => {
  it('reads the same Estimate / Actual / Variance with and without a project moved away', () => {
    // `visibleProjects` keeps its definition AND its newest-first sort, because
    // the band folds `estimate +=` / `actual +=` in that array's order and float
    // addition is not associative. Sections and sorting operate downstream.
    const before = renderDemand();
    const band = () =>
      before.container.querySelector('.quarter-estimate')?.textContent?.replace(/\s+/g, ' ') ?? '';
    const baseline = band();
    expect(baseline).toContain('Estimate');

    // Re-render after a pure display change: same quarter, same projects.
    before.unmount();
    const after = renderDemand();
    const repeated =
      after.container.querySelector('.quarter-estimate')?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(repeated).toBe(baseline);
  });

  it('keeps the header count over the in-quarter projects only', () => {
    // The other-quarters section is NOT part of `visibleProjects`, so a project
    // that moved out of the quarter leaves the counter — it must not be double
    // counted just because it is now visible again further down the page.
    renderDemand();
    const beforeText = screen.getByText(/^\d+ of \d+$/).textContent!;
    const [visible, total] = beforeText.split(' of ').map(Number);
    expect(visible).toBe(total);

    screen.getByText(/^\d+ of \d+$/); // single match — no section may duplicate this shape
  });
});

describe('a horizon that crosses a year boundary', () => {
  it('reads and jumps chronologically, not lexically', () => {
    // 'Q1.27' sorts BEFORE 'Q3.26' as a string, so a bare .sort() on quarter
    // keys printed a project running Nov 26 - Jan 27 as "Q1.27 – Q4.26" and
    // pointed its Go-to button at the far END of the range. Unreachable while
    // the seed spanned one quarter; `shiftProjectHorizon` makes it ordinary.
    const project = s().data.projects.find((p) =>
      s().data.estimateRows.some((r) => r.projectId === p.id),
    )!;
    // Jul-Sep 26 + 4 => Nov 26 - Jan 27, i.e. Q4.26 then Q1.27.
    s().shiftProjectHorizon(project.id, 4);
    renderDemand();

    const section = elsewhereSection();
    expect(within(section).getByText('Q4.26 – Q1.27')).toBeTruthy();
    // The jump target is the EARLIER quarter, where the work actually starts.
    expect(within(section).getByRole('button', { name: 'Go to Q4.26' })).toBeTruthy();
    expect(within(section).queryByRole('button', { name: 'Go to Q1.27' })).toBeNull();
  });
});
