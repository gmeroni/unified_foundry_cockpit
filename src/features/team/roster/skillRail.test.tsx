// The Capacity rail, rendered: the skill table replaced the part-time ranking.
//
// `capacityModel.test.ts` pins every sentence and figure. This file pins what
// the assembled page does with them, because the three things the change moved
// are all in the markup and none in the model: the rail's content, the trend
// column's text alternative, and where the orphan banner sits now that the band
// that used to carry it is gone.

import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

beforeEach(() => {
  s().resetToSeed();
});

function renderCapacity() {
  return render(
    <ToastProvider>
      <SelectedQuarterProvider>
        <Team />
      </SelectedQuarterProvider>
    </ToastProvider>,
  );
}

describe('the rail on the committed seed', () => {
  it('opens on a claim about the quarter, not a label for the table', () => {
    const { container } = renderCapacity();
    const h = container.querySelector('.layout__rail h2');
    expect(h?.textContent).toBe('July is 0.5 FTE thinner than the rest of the quarter.');
  });

  it('is the staffed-supply table: every skill, then the total', () => {
    const { container } = renderCapacity();
    const table = container.querySelector('.layout__rail table.cap-skills');
    expect(table).toBeTruthy();
    const heads = [...table!.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads).toEqual(['Skill', 'People', 'Q avg', 'Weeks short', 'Jul–Sep']);
    expect(table!.querySelectorAll('tbody tr')).toHaveLength(9);
    const foot = table!.querySelector('tfoot tr');
    expect(foot?.querySelector('th')?.textContent).toBe('Total supply');
    expect(foot?.querySelectorAll('td')[0].textContent).toBe('12');
    expect(foot?.querySelectorAll('td')[1].textContent).toBe('11.33');
  });

  it('has no month columns, no ranking and no meters: the part-time rail is gone', () => {
    const { container } = renderCapacity();
    const rail = container.querySelector('.layout__rail')!;
    expect(rail.querySelector('.rank')).toBeNull();
    expect(rail.querySelector('.meter')).toBeNull();
    expect(rail.querySelector('a[href="/"]')).toBeNull();
    expect(rail.textContent).not.toMatch(/not full time this quarter/);
    expect(rail.textContent).not.toMatch(/How far under a full roster/);
    expect(container.querySelector('.band')).toBeNull();
  });

  // THE SPARKLINE IS aria-hidden AND ITS POINTS ARE NOT PRINTED IN THE ROW, so
  // the figures have to be somewhere a screen reader can reach.
  it('gives every trend its three figures as text, and the unstaffed skill words instead', () => {
    const { container } = renderCapacity();
    const rows = [...container.querySelectorAll('.cap-skills tbody tr')];
    for (const row of rows) {
      const trend = row.querySelector('.cap-skills__trend');
      const words = trend?.querySelector('.cap-skills__sr')?.textContent ?? '';
      if (row.classList.contains('cap-skills__nil-row')) {
        expect(words).toBe('nobody holds this skill');
        expect(trend?.querySelector('svg')).toBeNull();
      } else {
        expect(words).toMatch(/^Jul [\d.]+, Aug [\d.]+, Sep [\d.]+$/);
        expect(trend?.querySelector('svg.spark')?.getAttribute('aria-hidden')).toBe('true');
      }
    }
    const total = container.querySelector('.cap-skills tfoot .cap-skills__sr');
    expect(total?.textContent).toBe('Jul 11, Aug 11.5, Sep 11.5');
  });
});

describe('the orphan banner without a band to ride', () => {
  it('sits between the Team head and the layout as its own full-width block', () => {
    s().resetToSeed();
    useStore.setState((st) => ({
      data: {
        ...st.data,
        allocations: [
          ...st.data.allocations,
          { resourceId: 'ghost', weekKey: '2026-07-W1', fte: 1 },
        ],
      },
    }));
    const { container } = renderCapacity();
    const box = container.querySelector('.cap-orphan-slot');
    expect(box, 'an orphan allocation must raise the banner').toBeTruthy();
    expect(box!.parentElement).toBe(container);
    expect(box!.classList.contains('page-inset')).toBe(true);
    expect(box!.previousElementSibling?.classList.contains('team-head')).toBe(true);
    expect(box!.nextElementSibling?.classList.contains('capacity-layout')).toBe(true);
  });

  it('is absent, and leaves the Team head touching the layout, when the file is clean', () => {
    const { container } = renderCapacity();
    expect(container.querySelector('.cap-orphan-slot')).toBeNull();
    expect(
      container
        .querySelector('.team-head')
        ?.nextElementSibling?.classList.contains('capacity-layout'),
    ).toBe(true);
  });
});
