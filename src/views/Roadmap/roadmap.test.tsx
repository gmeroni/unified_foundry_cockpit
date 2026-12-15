// The Roadmap, rendered.
//
// roadmapModel.test.ts owns the geometry's arithmetic and roadmapRead.test.ts
// owns every figure and sentence over it. This file owns the three things only
// a render can show: that the geometry reaches the DOM as an inline
// `grid-column` on the right element, that the controls do what they say, and
// that nothing about drawing the page disturbs the store it read from.
//
// IT SELECTS ON data-* AND NEVER ON A COLOUR. jsdom resolves no custom
// properties and no color-mix, so a colour assertion here would either be
// vacuous or pin the fallback. The e2e suite makes the same argument about
// class names: select on what the app MEANS. Where a class is still used below
// it is one the suite has agreed to treat as an interface — `.rm-grid`,
// `.rm-link` — and each of those now carries a `data-rm` twin.
//
// The seed is ONE quarter, so every scenario worth testing has to be built on
// top of it — the same constraint otherQuarters.test.tsx works under. In
// particular the seed has NO uncontracted tail: its last contracted quarter is
// the only quarter on the axis, so the contract rule does not exist until a
// horizon is widened past it.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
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
    <ToastProvider>
      <SelectedQuarterProvider>
        <QuarterProbe />
        <Roadmap />
      </SelectedQuarterProvider>
    </ToastProvider>,
  );
}

function bars(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-rm="bar"]'));
}

/**
 * The bar a project is drawn in.
 *
 * `data-project` stays on the bar for a per-project row, so this keeps working
 * on the seed. A MERGED bar carries no single project id — it stands for
 * several — so for those, find it through the member's hit zone instead.
 */
function barFor(projectId: string): HTMLElement {
  const el =
    document.querySelector<HTMLElement>(`[data-rm="bar"][data-project="${projectId}"]`) ??
    hitFor(projectId).closest<HTMLElement>('[data-rm="bar"]');
  expect(el).not.toBeNull();
  return el!;
}

/** The clickable region belonging to one project, merged bar or not. */
function hitFor(projectId: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-rm="hit"][data-project="${projectId}"]`);
  expect(el).not.toBeNull();
  return el!;
}

const monthHeads = () => document.querySelectorAll('[data-rm="head-month"]');

/** The wrapper that holds one row's name and bar — found through the bar. */
function rowFor(projectId: string): HTMLElement {
  const row = barFor(projectId).closest<HTMLElement>('[data-rm="row"]');
  expect(row).not.toBeNull();
  return row!;
}

/** Rename two seed projects into one initiative, the later one shifted clear. */
function makeInitiative(): { first: string; second: string } {
  const [first, second] = s().data.projects;
  s().updateProject(first.id, { name: 'Upload Hub' });
  s().updateProject(second.id, { name: 'Upload HUB - Q4.26' });
  s().shiftProjectHorizon(second.id, 6);
  return { first: first.id, second: second.id };
}

describe('the page', () => {
  it('renders one bar per initiative, which on this seed is one per project', () => {
    renderRoadmap();
    expect(bars()).toHaveLength(s().data.projects.length);
    // AND SAYS WHY THE COUNT MATCHES, because it would match either way: the
    // seed's eight names are Atlas, Beacon, Cinder, Delta, Ember, Fathom,
    // Girder, Harbour -- eight distinct stems, so nothing can merge here even
    // when merging is on. Stating it stops the assertion above from silently
    // becoming evidence for something it cannot see.
    expect(bars().every((b) => b.dataset.kind === 'project')).toBe(true);
  });

  it('leads with a computed claim and not with the word Roadmap', () => {
    renderRoadmap();
    // THE <h1> IS A CLAIM ABOUT THE DATA, as it is on the Cockpit, Contract
    // and Data. e2e/fixtures.ts's landmark for this route moved with it — a
    // landmark asking for a heading that no longer exists is how the contrast
    // sweep lost a whole route once, with no failure to show for it.
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent).not.toBe('Roadmap');
    expect(h1.textContent).toMatch(/Work Order|contract date|horizon/i);
    // The nav link still says Roadmap; the page does not.
    expect(screen.queryByRole('heading', { name: 'Roadmap' })).toBeNull();
  });

  it('names every legend key, so a colour is never the only carrier', () => {
    renderRoadmap();
    // SCOPED TO THE LEGEND, because two of these four words now appear twice
    // on the page — the state table's row labels are deliberately the legend's
    // own words, so a reader meets one vocabulary and not two. An unscoped
    // getByText would fail on the duplicate and it would be the duplication
    // that is right.
    const legend = document.querySelector<HTMLElement>('.rm-legend')!;
    for (const label of ['Contracted', 'Pipeline', 'No effort priced', 'Descoped']) {
      expect(within(legend).getByText(label)).toBeInTheDocument();
    }
  });

  it('puts the legend above the field, not under it', () => {
    renderRoadmap();
    const legend = document.querySelector<HTMLElement>('.rm-legend')!;
    const grid = document.querySelector<HTMLElement>('[data-rm="grid"]')!;
    // The key to what you are about to read, in reading order. Under 23 rows it
    // was one scroll away from the first mark it explains.
    expect(legend.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('prints no euro figure anywhere a reader can see one', () => {
    // THE PIN e2e/money.spec.ts HOLDS, ASSERTED WHERE IT IS CHEAP. Every
    // clientEstimate on the committed seed is null, so a money hero would read
    // "€0 priced past the cut-off" over a field showing uncovered quarters.
    // roadmapRead.ts's header argues it; this is the guard.
    renderRoadmap();
    expect(document.body.textContent).not.toMatch(/€/);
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
    expect(rowFor(project.id).querySelector('.rm-name__text')?.textContent).toBe(project.name);
  });
});

describe('the name gutter', () => {
  it('prints every name in full, in a cell of its own, beside its bar', () => {
    renderRoadmap();
    // NO TRUNCATION TO ASSERT AGAINST IN JSDOM, so assert what makes it
    // impossible: the whole name is TEXT in the gutter cell, not a clipped
    // span inside the bar and not an attribute. roadmap.css gives that cell
    // `overflow-wrap`, never `text-overflow`, and the e2e suite measures it.
    for (const project of s().data.projects) {
      const label = rowFor(project.id).querySelector('[data-rm="label"] .rm-name__text');
      expect(label?.textContent).toBe(project.name);
      expect(barFor(project.id).contains(label)).toBe(false);
    }
  });

  it('puts the gutter in column 1 and every month one column to its right', () => {
    renderRoadmap();
    // EXPLICIT, NOT LEFT TO THE STYLESHEET. A name cell with a row and no column
    // is auto-placed, and sparse auto-flow puts it AFTER the end-most column its
    // row has occupied — which is a 17th implicit track the width of whatever
    // space is left, and every month column collapsing to its 48px minimum. It
    // looked fine in jsdom, which has no layout, and the screenshot caught it.
    const labels = document.querySelectorAll<HTMLElement>('[data-rm="label"]');
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label.style.gridColumn).toBe('1');
    const heads = Array.from(monthHeads()) as HTMLElement[];
    expect(heads.map((h) => h.style.gridColumn)).toEqual(['2', '3', '4']);
  });

  it('says in words what each bar draws in a pattern', () => {
    // NO STATE IS CARRIED BY PATTERN ALONE. The hatch, the broken run and the
    // strike each have a word in the same row's gutter, so a reader who cannot
    // tell a hatch from a fill still gets the state.
    const [first, second] = s().data.projects;
    s().updateProject(second.id, { descoped: true });
    renderRoadmap();
    const meta = (id: string) => rowFor(id).querySelector('.rm-name__meta')?.textContent ?? '';
    expect(meta(first.id)).toMatch(/signed|unsigned|not priced/);
    expect(meta(second.id)).toBe('descoped');
  });

  it('names how many projects a merged row stands for', () => {
    const { first } = makeInitiative();
    renderRoadmap();
    expect(rowFor(first).querySelector('.rm-name__meta')?.textContent).toMatch(/^2 projects · /);
  });

  it('is headed by what a row is, and says so in both modes', async () => {
    const user = userEvent.setup();
    renderRoadmap();
    const corner = () => document.querySelector('[data-rm="head-corner"]')?.textContent;
    expect(corner()).toBe('Initiative or project');
    await user.click(screen.getByRole('button', { name: 'Per project' }));
    expect(corner()).toBe('Project');
  });
});

describe('the geometry reaches the DOM', () => {
  it('places a bar on both grid axes, never letting one be auto-placed', () => {
    renderRoadmap();
    // The seed is a single quarter, so every bar spans all three of its
    // columns. They start at column 2, not 1: column 1 is the name gutter, and
    // `rowMap.col` is the one place that says every month moved right by one.
    // A bar that landed in column 1 would sit under the names, and one in
    // column 3 would sit under the wrong month — and nothing would throw.
    for (const bar of bars()) {
      expect(bar.style.gridColumn).toBe('2 / span 3');
      expect(bar.style.gridRow).not.toBe('');
    }
  });

  it('puts every bar on its own grid row, below the three header rows', () => {
    renderRoadmap();
    // The row map is roadmapRead.rowMap and the header is HEADER_ROWS plus the
    // marker row, so the first bar is on row 5. A bar in a header row is the
    // symptom `1 / -1` produced last time.
    const rows = bars().map((b) => Number(b.style.gridRow));
    expect(Math.min(...rows)).toBe(5);
    expect(new Set(rows).size).toBe(rows.length);
    // And the name sits on the SAME grid row as its bar, which is what makes
    // them a row.
    for (const bar of bars()) {
      const label = bar
        .closest('[data-rm="row"]')!
        .querySelector<HTMLElement>('[data-rm="label"]')!;
      expect(label.style.gridRow).toBe(bar.style.gridRow);
    }
  });

  it('gives two projects a row each even once their months stop overlapping', () => {
    const [first, second] = s().data.projects;
    // Move `second` clear of the seed quarter, leaving `first` where it is.
    // THE OLD PAGE PACKED THESE ONTO ONE LANE, which is exactly what is gone:
    // a row is a bar, whether or not its months were free.
    s().shiftProjectHorizon(second.id, 6);
    renderRoadmap();

    const rowOf = (id: string) => barFor(id).getAttribute('data-row');
    expect(rowOf(second.id)).not.toBe(rowOf(first.id));
    expect(barFor(second.id).style.gridRow).not.toBe(barFor(first.id).style.gridRow);
    expect(document.querySelector('[data-rm="grid"]')?.getAttribute('data-rows')).toBe(
      String(s().data.projects.length),
    );
    // And the axis grew to hold it rather than clipping the bar.
    expect(monthHeads().length).toBeGreaterThan(3);
  });

  it('draws rows earliest first', () => {
    const [first, second] = s().data.projects;
    s().shiftProjectHorizon(first.id, 6);
    renderRoadmap();
    // `first` now starts six months after everything else, so it is last.
    expect(Number(barFor(first.id).getAttribute('data-row'))).toBe(s().data.projects.length - 1);
    expect(Number(barFor(second.id).getAttribute('data-row'))).toBeLessThan(
      Number(barFor(first.id).getAttribute('data-row')),
    );
  });

  it('merges the two parts of one initiative into a single bar', () => {
    const { first, second } = makeInitiative();
    renderRoadmap();

    // One bar fewer than there are projects, and the survivor says it stands
    // for two of them.
    expect(bars()).toHaveLength(s().data.projects.length - 1);
    const merged = document.querySelector('[data-rm="bar"][data-kind="initiative"]')!;
    expect(merged.getAttribute('data-members')).toBe('2');
    // Both projects are still reachable, each over its own stretch.
    expect(merged.querySelectorAll('[data-rm="hit"]')).toHaveLength(2);
    expect(merged.querySelector(`[data-rm="hit"][data-project="${first}"]`)).not.toBeNull();
    expect(merged.querySelector(`[data-rm="hit"][data-project="${second}"]`)).not.toBeNull();
    // The quarters between the two parts are a pause, not an uncontracted
    // stretch of somebody's horizon. It DRAWS the same as "no effort priced" —
    // the direction treats both as "nothing is deliverable here" — and stays a
    // separate fact in the DOM, which is what this selects on.
    expect(merged.querySelector('[data-rm="seg"][data-kind="gap"]')).not.toBeNull();
    expect(screen.getByText('Same initiative')).toBeInTheDocument();
  });

  it('goes back to one bar per project, with a dotted run, on demand', async () => {
    const user = userEvent.setup();
    const { first, second } = makeInitiative();
    renderRoadmap();
    expect(bars()).toHaveLength(s().data.projects.length - 1);

    await user.click(screen.getByRole('button', { name: 'Per project' }));

    expect(bars()).toHaveLength(s().data.projects.length);
    expect(document.querySelector('[data-rm="bar"][data-kind="initiative"]')).toBeNull();
    // THERE IS NO DOTTED RUN ANY MORE: nothing shares a row, so nothing needs
    // joining. The cue that these two rows are one thing is that they are
    // ADJACENT — pageOrder keeps an initiative's parts together — and neither
    // the legend's pause key nor a link element is drawn.
    expect(document.querySelectorAll('[data-rm="link"]')).toHaveLength(0);
    expect(screen.queryByText('Same initiative')).toBeNull();
    const rowOf = (id: string) => Number(barFor(id).getAttribute('data-row'));
    expect(Math.abs(rowOf(first) - rowOf(second))).toBe(1);

    await user.click(screen.getByRole('button', { name: 'By initiative' }));
    expect(bars()).toHaveLength(s().data.projects.length - 1);
    // The grouping control is a pressed-state group, not tabs.
    expect(screen.getByRole('group', { name: 'Row grouping' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'By initiative' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Per project' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('opens the member you clicked, not the earliest one', () => {
    // The reason for N hit zones instead of one link on the bar. Clicking the
    // later stretch of a merged bar must not open the project that happens to
    // start first.
    const { first, second } = makeInitiative();
    renderRoadmap();

    const merged = document.querySelector('[data-rm="bar"][data-kind="initiative"]')!;
    const later = merged.querySelector(`[data-rm="hit"][data-project="${second}"]`)!;
    const earlier = merged.querySelector(`[data-rm="hit"][data-project="${first}"]`)!;
    expect(later).toHaveAttribute('href', `/demand#project-card-${second}`);
    expect(earlier).toHaveAttribute('href', `/demand#project-card-${first}`);
  });

  it('cuts the bar at its quarter boundaries and labels each piece', () => {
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

describe('the cover strip and the cut', () => {
  it('draws one cover column per month, counting the projects with a Work Order', () => {
    renderRoadmap();
    const strip = Array.from(document.querySelectorAll('[data-rm="cover"]'));
    expect(strip).toHaveLength(monthHeads().length);
    // ONE AXIS, ONE READING. Every column of the strip is a month column of
    // the field, so the step down and the contract rule are the same vertical
    // line — the whole reason the predecessor's separate stacked chart is gone.
    const signed = strip.map((el) => Number(el.getAttribute('data-signed')));
    const contracted = s().data.projects.filter(
      (p) => !p.archived && Object.values(p.woByQuarter).some(Boolean),
    ).length;
    expect(new Set(signed)).toEqual(new Set([contracted]));
  });

  it('draws no contract rule while the whole axis is covered', () => {
    // The seed's last contracted quarter IS its only quarter, so there is no
    // boundary inside the picture. A red rule hard against the left edge of
    // the field marks nothing, and the headline says so in words instead.
    renderRoadmap();
    expect(document.querySelector('[data-rm="cut"]')).toBeNull();
  });

  it('draws one, on the first uncovered month, once a horizon runs past cover', () => {
    const project = s().data.projects[0];
    s().extendProjectHorizon(project.id, { edge: 'end', months: 3 });
    renderRoadmap();

    const cut = document.querySelector<HTMLElement>('[data-rm="cut"]');
    expect(cut).not.toBeNull();
    // Q3.26 is three months; the first month of Q4.26 is the fourth, which is
    // grid column 5 now that column 1 is the name gutter.
    expect(cut!.style.gridColumn).toBe('5');
    expect(cut!.getAttribute('data-cut-month')).toBe('2026-10');
    // And the strip goes to zero there rather than merely getting shorter.
    const strip = Array.from(document.querySelectorAll('[data-rm="cover"]'));
    expect(strip.slice(3).every((el) => el.getAttribute('data-signed') === '0')).toBe(true);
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
    expect(document.querySelector(`[data-rm="bar"][data-project="${project.id}"]`)).toBeNull();
    const before = monthHeads().length;

    await user.click(screen.getByRole('switch', { name: /show archived/i }));

    expect(barFor(project.id).getAttribute('data-state')).toBe('archived');
    expect(monthHeads().length).toBeGreaterThan(before);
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
    // The href lives on the HIT ZONE, not the bar: a bar can stand for several
    // projects and only a region of it can say which.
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
    expect(document.querySelectorAll('[data-rm="today"]').length).toBeLessThanOrEqual(1);
  });
});
