// Reordering the Project Estimates cards by hand, as the page does it.
//
// The store test pins what `setManualOrder` writes. What only the page can get
// wrong, and what this file pins:
//
//   1. the controls exist on every live card, are disabled at the ends of the
//      list the card is in, and are absent from the archived shelf;
//   2. a move is WITHIN A SECTION: "down" on a section's first card lands it
//      under that section's second card, not under whatever the global order
//      had next;
//   3. moving switches the page to Manual, keeps keyboard focus on the moved
//      card, and the order is what a fresh mount opens on — the reload case;
//   4. a drag is a drop only inside its own list;
//   5. the derived sorts still work once ranks exist.

import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { onAnnounce } from '@/components/announce';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Demand } from './index';

const s = () => useStore.getState();

const noScroll = () => {};
beforeAll(() => {
  Element.prototype.scrollIntoView = noScroll;
});
afterAll(() => {
  delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
});

let announced: string[] = [];
let unsubscribe: () => void = () => {};
beforeEach(() => {
  s().resetToSeed();
  announced = [];
  unsubscribe = onAnnounce((m) => announced.push(m));
});
afterEach(() => unsubscribe());

function renderDemand() {
  return render(
    <SelectedQuarterProvider>
      <Demand />
    </SelectedQuarterProvider>,
  );
}

const sortSelect = () => screen.getByRole('combobox', { name: 'Sort projects' });

/** The live sections, each with the project names it lists, top to bottom. */
function sections() {
  return Array.from(document.querySelectorAll<HTMLElement>('.dm-sect:not(.dm-sect--archived)'));
}

function namesIn(region: HTMLElement): string[] {
  return within(region)
    .getAllByRole('button', { name: /^Details for /, expanded: false })
    .map((b) => b.getAttribute('aria-label')!.replace(/^Details for /, ''));
}

/** The first section with at least two cards — the seed has one. */
function sectionWithTwo(): HTMLElement {
  const found = sections().find((r) => namesIn(r).length >= 2);
  if (!found) throw new Error('the seed has no section with two cards any more');
  return found;
}

describe('the move controls', () => {
  it('sit on every live card, disabled at each end of its own section', () => {
    renderDemand();
    for (const region of sections()) {
      const names = namesIn(region);
      for (const [i, name] of names.entries()) {
        const up = within(region).getByRole('button', { name: `Move ${name} up` });
        const down = within(region).getByRole('button', { name: `Move ${name} down` });
        expect(up).toHaveProperty('disabled', i === 0);
        expect(down).toHaveProperty('disabled', i === names.length - 1);
      }
    }
  });

  it('are absent from the archived shelf', async () => {
    const user = userEvent.setup();
    const victim = s().data.projects[0]!;
    s().setProjectArchived(victim.id, true);
    renderDemand();
    const shelf = document.querySelector<HTMLElement>('.dm-sect--archived')!;
    await user.click(within(shelf).getByRole('button', { name: /archived/i }));
    expect(
      within(shelf).getByRole('button', { name: `Details for ${victim.name}`, expanded: false }),
    ).toBeTruthy();
    expect(within(shelf).queryByRole('button', { name: /^Move / })).toBeNull();
  });
});

describe('moving a card with the keyboard', () => {
  it('moves it within its section, switches to Manual, and keeps focus on it', async () => {
    const user = userEvent.setup();
    renderDemand();
    expect(sortSelect()).toHaveProperty('value', 'newest');
    const orderBefore = s().data.projects.map((p) => [p.id, p.order]);

    const region = sectionWithTwo();
    const [first, second, ...rest] = namesIn(region);
    await user.click(within(region).getByRole('button', { name: `Move ${first} down` }));

    expect(namesIn(sectionWithTwo())).toEqual([second, first, ...rest]);
    expect(sortSelect()).toHaveProperty('value', 'manual');
    // Focus followed the card rather than falling to <body>.
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(
      new RegExp(`^Move ${first} (up|down)$`),
    );
    expect(announced).toContain(`Moved ${first} below ${second}.`);
    // ...and did not also announce the sort switch on top of the move.
    expect(announced.some((m) => m.startsWith('Sorted by'))).toBe(false);

    // Stored with the data: every project ranked, `order` untouched.
    expect(s().data.projects.every((p) => p.manualRank !== null)).toBe(true);
    expect(s().data.projects.map((p) => [p.id, p.order])).toEqual(orderBefore);
  });

  it('opens on Manual, in the stored order, on a fresh mount — the reload case', async () => {
    const user = userEvent.setup();
    renderDemand();
    const region = sectionWithTwo();
    const [first, second] = namesIn(region);
    await user.click(within(region).getByRole('button', { name: `Move ${second} up` }));
    const after = namesIn(sectionWithTwo());

    cleanup();
    renderDemand();

    expect(sortSelect()).toHaveProperty('value', 'manual');
    expect(namesIn(sectionWithTwo())).toEqual(after);
    expect(after.slice(0, 2)).toEqual([second, first]);
  });

  it('leaves the derived sorts working once ranks exist', async () => {
    const user = userEvent.setup();
    renderDemand();
    const region = sectionWithTwo();
    const [first] = namesIn(region);
    await user.click(within(region).getByRole('button', { name: `Move ${first} down` }));

    await user.selectOptions(sortSelect(), 'name');
    for (const r of sections()) {
      const names = namesIn(r);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    }

    // And back to Manual restores the hand order, not the alphabetical one.
    await user.selectOptions(sortSelect(), 'manual');
    expect(namesIn(sectionWithTwo())[1]).toBe(first);
  });
});

/**
 * Fire a drag event carrying a pointer position. jsdom has no DragEvent, so
 * testing-library falls back to a plain Event and drops `clientY` from the init
 * dict; it is defined on the event by hand instead.
 */
function fireDrag(kind: 'dragOver' | 'drop', el: Element, clientY: number) {
  const event = createEvent[kind](el);
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(el, event);
}

describe('dragging a card', () => {
  /** The grip of a card, found from the card's own region. */
  const gripOf = (name: string) =>
    document
      .getElementById(`project-card-${s().data.projects.find((p) => p.name === name)!.id}`)!
      .querySelector('.pc-move__grip')!;
  const cardOf = (name: string) =>
    document.getElementById(`project-card-${s().data.projects.find((p) => p.name === name)!.id}`)!;

  it('drops before the card it is released over, in the upper half', async () => {
    renderDemand();
    const names = namesIn(sectionWithTwo());
    const last = names[names.length - 1]!;
    const first = names[0]!;

    // jsdom has no layout: every rect is zero-sized at 0, so a clientY below 0
    // is "upper half" and one at or above it is "lower half".
    act(() => {
      fireEvent.dragStart(gripOf(last));
    });
    fireDrag('dragOver', cardOf(first), -1);
    await waitFor(() => expect(cardOf(first).className).toMatch(/project-card--drop-before/));
    fireDrag('drop', cardOf(first), -1);

    expect(namesIn(sectionWithTwo())[0]).toBe(last);
    expect(sortSelect()).toHaveProperty('value', 'manual');
    expect(announced).toContain(`Moved ${last} above ${first}.`);
  });

  it('is not a drop into ANOTHER section', () => {
    renderDemand();
    const all = sections();
    expect(all.length).toBeGreaterThan(1);
    const from = namesIn(all[0]!)[0]!;
    const into = namesIn(all[1]!)[0]!;
    const ranksBefore = s().data.projects.map((p) => p.manualRank);

    act(() => {
      fireEvent.dragStart(gripOf(from));
    });
    fireDrag('dragOver', cardOf(into), -1);
    fireDrag('drop', cardOf(into), -1);

    expect(cardOf(into).className).not.toMatch(/project-card--drop-/);
    expect(s().data.projects.map((p) => p.manualRank)).toEqual(ranksBefore);
    expect(sortSelect()).toHaveProperty('value', 'newest');
  });
});
