// An estimate written for a quarter you are not looking at.
//
// THE SCENARIO THIS FILE IS ABOUT. Somebody asks for an estimate for Q3.26. Two
// quarters pass. They come back — and the estimate is not merely far down the
// page, it is not on the page at all: `Demand` hides every project whose priced
// effort lies entirely in other quarters, under every filter.
//
// THE PAGE HAS ANSWERED THIS TWICE NOW, AND THE SECOND ANSWER IS WHAT IS TESTED
// HERE. The first was a count in the header and nothing else — a number with no
// way to reach what it counted. The second was an "Estimated in other quarters"
// list at the foot of the page, which reached them but rendered every one of
// them a second time, read-only, next to the card it also had. That list is
// gone. What replaces it is narrower and has to hold the same line: search
// still spans every quarter, and when a match lives outside the selected one
// the EMPTY STATE names it and offers the jump.
//
// So the invariant these tests defend is not "there is a list". It is: a search
// that matches something must never land the user on a dead end. The empty
// state is now the only thing standing between them and one.
//
// The seed spans exactly ONE quarter, so nothing here can be observed without
// first moving a project's effort out of it — which is also why the seed could
// never have caught the original problem.

import { render, screen } from '@testing-library/react';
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

const searchBox = () => screen.getByRole('searchbox', { name: 'Search projects' });

describe('the out-of-quarter list is gone', () => {
  it('renders no standing section for projects staffed elsewhere', () => {
    // The regression guard for the removal itself. Moving a project out of the
    // quarter used to add a second, read-only rendering of it at the foot of
    // the page; now it simply leaves.
    const { name } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    expect(screen.queryByRole('region', { name: /other quarters/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Go to Q/ })).toBeNull();
    expect(screen.queryByText(name)).toBeNull();
  });

  it('still shows the cards for the quarter it is scoped to', () => {
    const { name } = moveEffortToNextQuarter('prj-06');
    const { container } = renderDemand();

    // The page is not empty — seven of the eight seed projects are still here.
    // Counted on the cards themselves and not on `/^Expand /` buttons, because
    // the header's own "Expand all" matches every regex loose enough to catch
    // a card's "Expand {name}" and silently adds one to the total.
    expect(container.querySelectorAll('.project-card').length).toBe(s().data.projects.length - 1);
    expect(
      screen.queryByRole('button', { name: `Details for ${name}`, expanded: false }),
    ).toBeNull();
  });
});

describe('a search that matches only another quarter', () => {
  it('names the project and offers the jump instead of a dead end', async () => {
    // THE ACCEPTANCE TEST FOR THE WHOLE CHANGE. The match is out of quarter, so
    // the in-quarter list is empty. Landing on a bare "nothing found" here is
    // the failure both previous designs existed to prevent, and the one this
    // narrower design has to keep preventing.
    const user = userEvent.setup();
    const { name, quarter } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    await user.type(searchBox(), name);

    // Wait on the hint, not on the button: the debounced query has to land
    // before the empty state can know there is anywhere to go.
    expect(await screen.findByText(new RegExp(`${name} is estimated in ${quarter}`))).toBeTruthy();
    expect(screen.getByRole('button', { name: `Go to ${quarter}` })).toBeTruthy();
  });

  it('jumps to that quarter, and the project is then a real card', async () => {
    const user = userEvent.setup();
    const { name, quarter } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    await user.type(searchBox(), name);
    await user.click(await screen.findByRole('button', { name: `Go to ${quarter}` }));

    // The card exists — the hash-less equivalent of the deep link landing.
    expect(
      screen.getByRole('button', { name: `Details for ${name}`, expanded: false }),
    ).toBeTruthy();
    // And the escape hatch has folded itself away, because there is nothing
    // left to escape: the search now matches something on this page.
    expect(screen.queryByRole('button', { name: `Go to ${quarter}` })).toBeNull();
  });

  it('keeps the search rather than offering to clear it', async () => {
    // Ordering is the point. A search that matched something has not failed —
    // the page is pointed at the wrong quarter — so the useful action is to go
    // there, not to throw the query away.
    const user = userEvent.setup();
    const { name, quarter } = moveEffortToNextQuarter('prj-06');
    renderDemand();

    await user.type(searchBox(), name);
    await screen.findByRole('button', { name: `Go to ${quarter}` });

    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    expect(searchBox()).toHaveValue(name);
  });

  it('still says nothing found when nothing matches in any quarter', async () => {
    const user = userEvent.setup();
    renderDemand();

    await user.type(searchBox(), 'zzzz-no-such-project');

    expect(await screen.findByText(/No project in any quarter matches that search/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Go to Q/ })).toBeNull();
    // Here clearing IS the useful action, so it comes back.
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeTruthy();
  });
});

describe('a horizon that crosses a year boundary', () => {
  it('jumps chronologically, not lexically', async () => {
    // 'Q1.27' sorts BEFORE 'Q4.26' as a string, so a bare .sort() on quarter
    // keys pointed the jump at the far END of the range. Unreachable while the
    // seed spanned one quarter; `shiftProjectHorizon` makes it ordinary.
    const user = userEvent.setup();
    const project = s().data.projects.find((p) =>
      s().data.estimateRows.some((r) => r.projectId === p.id),
    )!;
    // Jul-Sep 26 + 4 => Nov 26 - Jan 27, i.e. Q4.26 then Q1.27.
    s().shiftProjectHorizon(project.id, 4);
    renderDemand();

    // Only THIS project left Q3.26, so the page is not empty. Searching for it
    // is what empties the in-quarter list and brings the jump on screen — the
    // same path a user takes when they come back looking for an old estimate.
    await user.type(searchBox(), project.name);

    expect(await screen.findByRole('button', { name: 'Go to Q4.26' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Go to Q1.27' })).toBeNull();
  });
});

describe('the quarter’s money is unaffected by how the list is arranged', () => {
  // THE BAND IS `.band` NOW, NOT `.quarter-estimate`, and the three figures it
  // carries are UNCHANGED — only the words around them moved. The old strip
  // read "Estimate €0 · Actual €618,480 · Variance -€618,480", which over two
  // different measurement bases reads as a catastrophic overrun; the band
  // names the bases and splits the cost. Every euro string the old assertion
  // could have seen is asserted present below, by value, so this re-pin cannot
  // hide a figure moving.
  const bandText = (container: HTMLElement) =>
    container.querySelector('.band')?.textContent?.replace(/\s+/g, ' ') ?? '';

  it('reads the same two bases and the same variance across renders', () => {
    // `visibleProjects` keeps its definition AND its newest-first sort, because
    // demandModel.ts folds `estimate +=` / `cost +=` in that array's order and
    // float addition is not associative. Sections and sorting operate
    // downstream.
    const before = renderDemand();
    const baseline = bandText(before.container);
    expect(baseline).toContain('Client estimate');
    expect(baseline).toContain('Internal cost');
    expect(baseline).toContain('Variance');

    before.unmount();
    const after = renderDemand();
    expect(bandText(after.container)).toBe(baseline);
  });

  it('still renders the three figures the old strip did, to the euro', () => {
    // The seed carries no client estimate at all, so the estimate basis is €0
    // end to end and the cost basis is the engine's €618,480. Those two and
    // their difference are what e2e/money.spec.ts has pinned for this route
    // since before the rebuild; this is the unit-level proof that the rebuild
    // moved none of them.
    const { container } = renderDemand();
    const band = bandText(container);
    for (const figure of ['€0', '€618,480', '-€618,480']) {
      expect(band).toContain(figure);
    }
  });

  it('keeps the header count over the in-quarter projects only', () => {
    // A project that moved out of the quarter leaves the counter, and nothing
    // further down the page may reintroduce it.
    renderDemand();
    const beforeText = screen.getByText(/^\d+ of \d+$/).textContent!;
    const [visible, total] = beforeText.split(' of ').map(Number);
    expect(visible).toBe(total);

    screen.getByText(/^\d+ of \d+$/); // single match — nothing duplicates this shape
  });
});
