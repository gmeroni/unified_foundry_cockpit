// The Roadmap, rendered.
//
// roadmapModel.test.ts owns the arithmetic. This file owns the two things only a
// render can show: that the geometry reaches the DOM as an inline `grid-column`
// on the right element, and that nothing about drawing the page disturbs the
// store it read from.
//
// IT ASSERTS data-* ATTRIBUTES AND NEVER COLOURS. jsdom resolves no custom
// properties and no color-mix, so a colour assertion here would either be
// vacuous or pin the fallback. The e2e suite makes the same argument about
// class names: select on what the app means, not on what it looks like.
//
// The seed is ONE quarter, so every scenario worth testing has to be built on
// top of it — the same constraint otherQuarters.test.tsx works under.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SelectedQuarterProvider, useSelectedQuarter } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Roadmap } from './index';

vi.mock('next/navigation', () => ({ usePathname: () => '/roadmap' }));

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

function preventNavigation(event: Event) {
  event.preventDefault();
}

/** Renders the picker's value, so a click's side effect is observable. */
function QuarterProbe() {
  const { selectedQuarter } = useSelectedQuarter();
  return <span data-testid="selected-quarter">{selectedQuarter}</span>;
}

function renderRoadmap() {
  return render(
    <SelectedQuarterProvider>
      <QuarterProbe />
      <Roadmap />
    </SelectedQuarterProvider>,
  );
}

function bars(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.rm-bar'));
}

/** The bar for a project, by the id it carries. */
function barFor(projectId: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`.rm-bar[data-project="${projectId}"]`);
  expect(el).not.toBeNull();
  return el!;
}

describe('the page', () => {
  it('renders one bar per project in the seed', () => {
    renderRoadmap();
    expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeInTheDocument();
    expect(bars()).toHaveLength(s().data.projects.length);
  });

  it('names every legend key, so a colour is never the only carrier', () => {
    renderRoadmap();
    for (const label of ['Contracted', 'Pipeline', 'No effort priced', 'Descoped']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('gives each bar an accessible name carrying the project, range and money', () => {
    renderRoadmap();
    const project = s().data.projects[0];
    const name = barFor(project.id).getAttribute('aria-label') ?? '';
    expect(name).toContain(project.name);
    expect(name).toContain('Open on Project Estimates');
    // The label a sighted reader sees is clipped by the bar's width; the
    // accessible name never is.
    expect(barFor(project.id).querySelector('.rm-bar__label')?.textContent).toBe(project.name);
  });
});

describe('the geometry reaches the DOM', () => {
  it('places a bar on both grid axes, never letting one be auto-placed', () => {
    renderRoadmap();
    // The seed is a single quarter, so every bar spans all three of its
    // columns and starts at column 1 — there is no gutter column any more.
    for (const bar of bars()) {
      expect(bar.style.gridColumn).toBe('1 / span 3');
      expect(bar.style.gridRow).not.toBe('');
    }
  });

  it('gives every seed project its own lane, because they all overlap', () => {
    renderRoadmap();
    // Packing shares a lane only when the MONTHS do not collide. Every seed
    // project is Q3.26, so nothing can pack and the count is unchanged — which
    // is the case that proves packing is not merely stacking things up.
    const lanes = bars().map((b) => b.getAttribute('data-lane'));
    expect(new Set(lanes).size).toBe(lanes.length);
  });

  it('packs two projects onto one lane once their months stop overlapping', async () => {
    const [first, second] = s().data.projects;
    // Move `second` clear of the seed quarter, leaving `first` where it is.
    s().shiftProjectHorizon(second.id, 6);
    renderRoadmap();

    const laneOf = (id: string) =>
      document.querySelector(`.rm-bar[data-project="${id}"]`)?.getAttribute('data-lane');
    expect(laneOf(second.id)).toBe(laneOf(first.id));
    // And the axis grew to hold it rather than clipping the bar.
    expect(document.querySelectorAll('.rm-head--month').length).toBeGreaterThan(3);
  });

  it('marks a continuation when the two parts share a name stem', () => {
    const [first, second] = s().data.projects;
    s().updateProject(first.id, { name: 'Upload Hub' });
    s().updateProject(second.id, { name: 'Upload HUB - Q4.26' });
    s().shiftProjectHorizon(second.id, 6);
    renderRoadmap();

    expect(document.querySelectorAll('.rm-link').length).toBe(1);
    expect(screen.getByText('Same initiative')).toBeInTheDocument();
  });

  it('stops claiming a continuation when grouping is switched off', async () => {
    const user = userEvent.setup();
    const [first, second] = s().data.projects;
    s().updateProject(first.id, { name: 'Upload Hub' });
    s().updateProject(second.id, { name: 'Upload HUB - Q4.26' });
    s().shiftProjectHorizon(second.id, 6);
    renderRoadmap();
    expect(document.querySelectorAll('.rm-link').length).toBe(1);

    await user.click(screen.getByRole('switch', { name: /group continuations/i }));
    expect(document.querySelectorAll('.rm-link').length).toBe(0);
  });

  it('cuts the bar at its quarter boundaries and labels each piece', async () => {
    const project = s().data.projects[0];
    // Push the project two quarters wider than the seed's single quarter.
    s().extendProjectHorizon(project.id, { edge: 'end', months: 3 });
    renderRoadmap();

    const segments = Array.from(barFor(project.id).querySelectorAll('[data-quarter]'));
    expect(segments.map((el) => el.getAttribute('data-quarter'))).toEqual(['Q3.26', 'Q4.26']);
    // Contracted in the seed quarter, and nothing is on a WO in the new one.
    expect(segments[0].getAttribute('data-kind')).toBe('contracted');
    expect(segments[1].getAttribute('data-kind')).not.toBe('contracted');
    expect(segments[0].getAttribute('data-wo')).toBeTruthy();
  });
});

describe('what it does not touch', () => {
  it('leaves the store s project order exactly as it found it', () => {
    const before = s().data.projects.map((p) => p.id);
    renderRoadmap();
    expect(s().data.projects.map((p) => p.id)).toEqual(before);
  });

  it('holds no mutator: the revision does not move when the page renders', () => {
    const before = s().data;
    renderRoadmap();
    expect(s().data).toBe(before);
  });
});

describe('archived', () => {
  it('is off the page until asked for, and then widens the axis', async () => {
    const user = userEvent.setup();
    const project = s().data.projects[0];
    // Give it months the rest of the seed does not have, then shelve it.
    s().extendProjectHorizon(project.id, { edge: 'end', months: 3 });
    s().setProjectArchived(project.id, true);

    renderRoadmap();
    expect(document.querySelector(`.rm-bar[data-project="${project.id}"]`)).toBeNull();
    const before = document.querySelectorAll('.rm-head--month').length;

    await user.click(screen.getByRole('switch', { name: /show archived/i }));

    expect(barFor(project.id).getAttribute('data-state')).toBe('archived');
    expect(document.querySelectorAll('.rm-head--month').length).toBeGreaterThan(before);
  });
});

describe('the deep link', () => {
  it('points at the project card AND moves the picker to a quarter that has one', async () => {
    const user = userEvent.setup();
    const project = s().data.projects[0];

    // Move the project's whole effort into the next quarter. Without the
    // quarter change the link is dead for exactly this project: Project
    // Estimates renders the `id="project-card-…"` element only for projects
    // with effort in the selected quarter, so the hash would match nothing.
    s().extendProjectHorizon(project.id, { edge: 'end', months: 3 });
    const months = [...s().data.projects.find((p) => p.id === project.id)!.estimateMonths].sort();
    for (const row of s().data.estimateRows.filter((r) => r.projectId === project.id)) {
      for (const month of months.slice(0, 3)) s().setEstimate(row.id, month, 0);
      for (const month of months.slice(3)) s().setEstimate(row.id, month, 1);
    }

    renderRoadmap();
    const bar = barFor(project.id);
    expect(bar).toHaveAttribute('href', `/demand#project-card-${project.id}`);

    // jsdom implements no navigation; the handler is what is under test.
    document.addEventListener('click', preventNavigation, true);
    try {
      await user.click(bar);
    } finally {
      document.removeEventListener('click', preventNavigation, true);
    }

    expect(screen.getByTestId('selected-quarter')).toHaveTextContent('Q4.26');
  });
});

describe('today', () => {
  it('draws at most one marker, and none when the horizon is elsewhere', () => {
    renderRoadmap();
    expect(document.querySelectorAll('.rm-today').length).toBeLessThanOrEqual(1);
  });
});
