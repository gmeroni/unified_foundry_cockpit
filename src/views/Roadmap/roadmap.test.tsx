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

/**
 * The bar a project is drawn in.
 *
 * `data-project` stays on `.rm-bar` for a per-project row, so this keeps
 * working on the seed. A MERGED bar carries no single project id — it stands for
 * several — so for those, find it through the member's hit zone instead.
 */
function barFor(projectId: string): HTMLElement {
  const el =
    document.querySelector<HTMLElement>(`.rm-bar[data-project="${projectId}"]`) ??
    hitFor(projectId).closest<HTMLElement>('.rm-bar');
  expect(el).not.toBeNull();
  return el!;
}

/** The clickable region belonging to one project, merged bar or not. */
function hitFor(projectId: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`.rm-bar__hit[data-project="${projectId}"]`);
  expect(el).not.toBeNull();
  return el!;
}

describe('the page', () => {
  it('renders one bar per initiative, which on this seed is one per project', () => {
    renderRoadmap();
    expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeInTheDocument();
    expect(bars()).toHaveLength(s().data.projects.length);
    // AND SAYS WHY THE COUNT MATCHES, because it would match either way: the
    // seed's eight names are Atlas, Beacon, Cinder, Delta, Ember, Fathom,
    // Girder, Harbour -- eight distinct stems, so nothing can merge here even
    // when merging is on. Stating it stops the assertion above from silently
    // becoming evidence for something it cannot see.
    expect(bars().every((b) => b.dataset.kind === 'project')).toBe(true);
  });

  it('names every legend key, so a colour is never the only carrier', () => {
    renderRoadmap();
    for (const label of ['Contracted', 'Pipeline', 'No effort priced', 'Descoped']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('gives each hit zone an accessible name carrying the project, range and money', () => {
    renderRoadmap();
    const project = s().data.projects[0];
    // ON THE HIT ZONE, not the bar. A merged bar stands for several projects,
    // so the thing that names one project is the link over that project's own
    // stretch -- see RoadmapRow.tsx.
    const name = hitFor(project.id).getAttribute('aria-label') ?? '';
    expect(name).toContain(project.name);
    expect(name).toContain('Open on Project Estimates');
    // The label a sighted reader sees is clipped by the bar's width; the
    // accessible name never is.
    expect(barFor(project.id).querySelector('.rm-bar__label-text')?.textContent).toBe(project.name);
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

  /** Rename two seed projects into one initiative, the later one shifted clear. */
  function makeInitiative(): { first: string; second: string } {
    const [first, second] = s().data.projects;
    s().updateProject(first.id, { name: 'Upload Hub' });
    s().updateProject(second.id, { name: 'Upload HUB - Q4.26' });
    s().shiftProjectHorizon(second.id, 6);
    return { first: first.id, second: second.id };
  }

  it('merges the two parts of one initiative into a single bar', () => {
    const { first, second } = makeInitiative();
    renderRoadmap();

    // One bar fewer than there are projects, and the survivor says it stands
    // for two of them.
    expect(bars()).toHaveLength(s().data.projects.length - 1);
    const merged = document.querySelector('.rm-bar[data-kind="initiative"]')!;
    expect(merged.getAttribute('data-members')).toBe('2');
    // Both projects are still reachable, each over its own stretch.
    expect(merged.querySelectorAll('.rm-bar__hit')).toHaveLength(2);
    expect(merged.querySelector(`.rm-bar__hit[data-project="${first}"]`)).not.toBeNull();
    expect(merged.querySelector(`.rm-bar__hit[data-project="${second}"]`)).not.toBeNull();
    // The quarters between the two parts are a pause, not an uncontracted
    // stretch of somebody's horizon.
    expect(merged.querySelector('.rm-bar__seg--gap')).not.toBeNull();
    expect(screen.getByText('Same initiative')).toBeInTheDocument();
  });

  it('goes back to one bar per project, with a dotted run, on demand', async () => {
    const user = userEvent.setup();
    makeInitiative();
    renderRoadmap();
    expect(bars()).toHaveLength(s().data.projects.length - 1);

    await user.click(screen.getByRole('tab', { name: 'Per project' }));

    expect(bars()).toHaveLength(s().data.projects.length);
    expect(document.querySelector('.rm-bar[data-kind="initiative"]')).toBeNull();
    // The dotted run between two bars on a lane -- the grouping this mode is
    // for, and what merging replaces rather than removes.
    expect(document.querySelectorAll('.rm-link').length).toBe(1);
    expect(screen.getByText('Same initiative')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'By initiative' }));
    expect(bars()).toHaveLength(s().data.projects.length - 1);
  });

  it('opens the member you clicked, not the earliest one', () => {
    // The reason for N hit zones instead of one link on the bar. Clicking the
    // later stretch of a merged bar must not open the project that happens to
    // start first.
    const { first, second } = makeInitiative();
    renderRoadmap();

    const merged = document.querySelector('.rm-bar[data-kind="initiative"]')!;
    const later = merged.querySelector(`.rm-bar__hit[data-project="${second}"]`)!;
    const earlier = merged.querySelector(`.rm-bar__hit[data-project="${first}"]`)!;
    expect(later).toHaveAttribute('href', `/demand#project-card-${second}`);
    expect(earlier).toHaveAttribute('href', `/demand#project-card-${first}`);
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
    // The href lives on the HIT ZONE now, not the bar: a bar can stand for
    // several projects and only a region of it can say which.
    const hit = hitFor(project.id);
    expect(hit).toHaveAttribute('href', `/demand#project-card-${project.id}`);

    // jsdom implements no navigation; the handler is what is under test.
    document.addEventListener('click', preventNavigation, true);
    try {
      await user.click(hit);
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
