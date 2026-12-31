// The Team page: one hero, a switch, and two views that are the old Cockpit and
// the old Capacity bodies.
//
// `capacityAreas.test.tsx` and `skillRail.test.tsx` (features/team/roster) render this
// page at `?view=roster` and pin the roster. This file pins the part those do
// not: the switch, what each view puts under it, and the address.

import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Team } from './index';
import { parseTeamView } from './teamView';

const replace = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace, push: () => {}, refresh: () => {} }),
  usePathname: () => '/',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  useStore.getState().resetToSeed();
  replace.mockReset();
  search = '';
});

function renderTeam() {
  return render(
    <ToastProvider>
      <SelectedQuarterProvider>
        <Team />
      </SelectedQuarterProvider>
    </ToastProvider>,
  );
}

describe('parseTeamView', () => {
  it('is the roster for "roster" and the gap for everything else', () => {
    expect(parseTeamView('roster')).toBe('roster');
    expect(parseTeamView('gap')).toBe('gap');
    expect(parseTeamView(null)).toBe('gap');
    expect(parseTeamView('')).toBe('gap');
    expect(parseTeamView('rooster')).toBe('gap');
  });
});

describe('the Team page', () => {
  it('opens on the gap view, under one hero and one head', () => {
    const { container } = renderTeam();
    expect(container.querySelectorAll('.hero')).toHaveLength(1);
    const head = container.querySelector('.team-head');
    expect(head?.previousElementSibling?.classList.contains('hero')).toBe(true);
    expect(head?.nextElementSibling?.classList.contains('layout')).toBe(true);
    expect(screen.getByRole('table', { name: /Supply minus demand gap/ })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add resource' })).toBeNull();
    const tabs = within(screen.getByRole('tablist', { name: 'Team view' })).getAllByRole('tab');
    expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([
      ['Gap by skill', 'true'],
      ['Weekly roster', 'false'],
    ]);
  });

  it('leads the eyebrow with the scope switch, and the sentence no longer repeats the quarter', () => {
    const { container } = renderTeam();
    const row = container.querySelector('.hero__eyebrow');
    expect(row?.firstElementChild).toHaveClass('scope');
    const sentence = row?.querySelector('.hero__eyebrow-text')?.textContent ?? '';
    expect(sentence).not.toMatch(/Q\d/);
    expect(sentence).toMatch(/people?/);
  });

  it('puts the month table in the rail, above the shortfall panel, and no band above the heatmap', () => {
    const { container } = renderTeam();
    expect(container.querySelector('.band')).toBeNull();
    const rail = container.querySelector('.layout > aside')!;
    const card = rail.querySelector('.qr-card--rail');
    expect(card).toBeTruthy();
    expect(card!.nextElementSibling?.classList.contains('layout__rail')).toBe(true);
    const rows = [...card!.querySelectorAll('tbody th')].map((th) => th.textContent);
    expect(rows).toEqual(['Demand', 'Supply', 'Gap', 'Covered']);
  });

  it('carries the three figures: supply, net gap, worst cell', () => {
    const { container } = renderTeam();
    const labels = [...container.querySelectorAll('.fig__k')].map((el) => el.textContent);
    expect(labels).toEqual(['Staffed supply', 'Net gap', 'Worst cell']);
  });

  it('shows the roster, with the Add form, when the address says so', () => {
    search = 'view=roster';
    const { container } = renderTeam();
    expect(screen.getByRole('form', { name: 'Add resource' })).toBeInTheDocument();
    expect(container.querySelectorAll('.hero')).toHaveLength(1);
    expect(screen.queryByRole('table', { name: /Supply minus demand gap/ })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Weekly roster' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('treats an unknown view as the gap', () => {
    search = 'view=nonsense';
    renderTeam();
    expect(screen.getByRole('tab', { name: 'Gap by skill' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('switches on click, writes the address with replace and no scroll, and renders the roster', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole('tab', { name: 'Weekly roster' }));
    expect(replace).toHaveBeenCalledWith('/?view=roster', { scroll: false });
    expect(screen.getByRole('form', { name: 'Add resource' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Gap by skill' }));
    expect(replace).toHaveBeenLastCalledWith('/', { scroll: false });
    expect(screen.queryByRole('form', { name: 'Add resource' })).toBeNull();
  });

  it('makes the hero pill the other view', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole('button', { name: 'Edit the roster' }));
    expect(screen.getByRole('form', { name: 'Add resource' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Read the gap by skill' }));
    expect(screen.getByRole('table', { name: /Supply minus demand gap/ })).toBeInTheDocument();
  });

  it('follows the address when it changes under it (back, a link, a redirect)', () => {
    const { rerender } = renderTeam();
    search = 'view=roster';
    act(() => {
      rerender(
        <ToastProvider>
          <SelectedQuarterProvider>
            <Team />
          </SelectedQuarterProvider>
        </ToastProvider>,
      );
    });
    expect(screen.getByRole('form', { name: 'Add resource' })).toBeInTheDocument();
  });
});

describe("the gap table's trend footer", () => {
  it('states a direction and a size, not a verdict', () => {
    // The seed's net gap runs -4.65, -3.15, -4.15: still four people short at
    // the end. It used to read "Better by the end".
    renderTeam();
    const grid = screen.getByRole('table', { name: /Supply minus demand gap/ });
    expect(grid.textContent).toContain('Up 0.5 by the end');
    expect(grid.textContent).not.toMatch(/Better by the end|Worse by the end/);
  });
});

describe('the orphan warning, on the 2026-09-11 incident shape', () => {
  // Cells in Q3.26, membership only in Q4.26: every roster row moved a quarter
  // and the allocations stayed. Supply is roster-scoped, so Q3.26's heatmap
  // drops every one of those cells -- and the gap view is the page people land on.
  function plantIncident() {
    const st = useStore.getState();
    const d = st.data;
    expect(d.allocations.length, 'the seed carries Q3.26 cells').toBeGreaterThan(0);
    st.replaceAll({
      ...d,
      resourceQuarters: d.resourceQuarters.map((rq) => ({ ...rq, quarterKey: 'Q4.26' })),
    });
  }

  it('warns on the landing gap view, above the "nobody is staffed" panel it explains', () => {
    plantIncident();
    const { container } = renderTeam();
    const banner = container.querySelector('.cap-orphan');
    expect(banner, 'the landing view must raise the banner').toBeTruthy();
    expect(banner!.getAttribute('role')).toBe('alert');
    const text = banner!.textContent ?? '';
    expect(text).toMatch(/belong to a roster that does not exist/);
    expect(text).toContain('Q3.26 itself, so the grids below are missing them');
    // Between the head and the view's body, so it is read before the panel
    // that says nobody is staffed.
    const slot = banner!.closest('.cap-orphan-slot');
    expect(slot?.previousElementSibling).toHaveClass('team-head');
    expect(slot?.nextElementSibling).toHaveClass('unstaffed');
  });

  it('gives an unstaffed quarter no worst cell in the hero, as it gives it no net gap', () => {
    plantIncident();
    const { container } = renderTeam();
    const figs = container.querySelector('.hero .figs')?.textContent ?? '';
    expect(figs).toContain('no roster, so no cell to rank');
    expect(figs).not.toMatch(/-\d/);
  });

  it('warns once on the roster view, in the same place', () => {
    plantIncident();
    search = 'view=roster';
    const { container } = renderTeam();
    expect(container.querySelectorAll('.cap-orphan')).toHaveLength(1);
    expect(container.querySelector('.cap-orphan-slot')?.previousElementSibling).toHaveClass(
      'team-head',
    );
  });

  it('says nothing on the clean seed', () => {
    expect(renderTeam().container.querySelector('.cap-orphan')).toBeNull();
  });
});
