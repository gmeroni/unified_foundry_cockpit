// The burn-up chart: what it draws for a late group, its text alternative, and
// the sentence it gives a group with nothing to chart. jsdom has no layout and
// no ResizeObserver, so the chart draws at its default width.

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DevopsItem, PlanSources, PlanProject } from '@/domain/plan';
import { fxProject } from '@/test/fixtures';
import { BurnUpChart } from './BurnUpChart';
import { buildPlansModel } from './plansModel';

// Invented names only (check:seed).

const story = (id: string, over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: id,
  effort: 10,
  state: 'New',
  parent: null,
  tags: ['HARBOUR'],
  closedDate: null,
  activatedDate: null,
  ...over,
});

const plan: PlanProject = {
  id: 'A',
  name: 'Plan A',
  lead: '',
  closed: false,
  tasks: [
    {
      id: 't',
      level: 2,
      name: 't',
      owner: '',
      start: '2026-10-01',
      end: '2026-12-31',
      status: 'not-started',
      pct: 0,
      leaf: true,
      deps: [],
    },
  ],
};

function rowFor(items: DevopsItem[], planned = true) {
  const sources: PlanSources = {
    plan: planned
      ? {
          id: 'p',
          kind: 'plan',
          importedAt: '2026-12-01T09:00:00.000Z',
          importedBy: null,
          sourceLabel: 'p.html',
          payload: { kind: 'plan', savedAt: null, rev: null, projects: [plan] },
        }
      : null,
    devops: {
      id: 'd',
      kind: 'devops',
      importedAt: '2026-12-16T09:00:00.000Z',
      importedBy: null,
      sourceLabel: 'e.csv',
      payload: { kind: 'devops', columns: [], items },
    },
    history: { plan: [], devops: [] },
  };
  const m = buildPlansModel({
    sources,
    state: {
      projects: [fxProject('h1', { name: 'Harbour' })],
      projectNames: [],
      planLinks: planned ? [{ projectId: 'h1', planId: 'A' }] : [],
      tagRules: [],
    },
    projectMD: new Map([['h1', 60]]),
    today: '2026-12-17',
  });
  return { row: m.groups[0], asOf: m.asOf };
}

const late = () => [
  story('s1', { state: 'Closed', closedDate: '2026-12-01' }),
  ...['s2', 's3', 's4', 's5', 's6', 's7'].map((id) => story(id)),
];

describe('BurnUpChart', () => {
  it('draws planned, actual and a late forecast, with direct labels and two rules', () => {
    const { row, asOf } = rowFor(late());
    const { container } = render(<BurnUpChart row={row} asOf={asOf} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 560 340');
    expect(svg.getAttribute('width')).toBe('100%');

    expect(svg.querySelector('.pb-line--planned')).not.toBeNull();
    expect(svg.querySelector('.pb-line--actual')).not.toBeNull();
    expect(svg.querySelector('.pb-line--forecast.is-late')).not.toBeNull();
    expect(svg.querySelector('.pb-dot--forecast.is-late')).not.toBeNull();

    const text = svg.textContent!;
    expect(text).toContain('Planned');
    expect(text).toContain('Actual');
    expect(text).toMatch(/Forecast \+\d+ wk/);
    expect(text).toContain('DevOps backlog 70 MD');
    expect(text).toContain('Quoted 60 MD');
    expect(text).toContain('Today');
    expect(text).toContain('Plan end');
    // Month labels on x.
    expect(text).toMatch(/Oct 26/);
    // The forecast is not "late" ink when it is not late: covered by the class.
  });

  it('is an image with a summary label and a hidden table of the weekly points', () => {
    const { row, asOf } = rowFor(late());
    render(<BurnUpChart row={row} asOf={asOf} />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('aria-label')).toMatch(/^Burn-up for Harbour, as of 16 Dec 2026\./);
    const table = screen.getByRole('table', { name: /Weekly cumulative man-days, Harbour/ });
    const rows = within(table).getAllByRole('row');
    expect(rows.length).toBeGreaterThan(2);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Week of', 'Planned cumulative MD', 'Actual cumulative MD']);
    // The one closed week carries the actual cumulative.
    expect(within(table).getByText('30 Nov 2026').closest('tr')!.textContent).toContain('10 MD');
  });

  it('draws the forecast in neutral ink when the group is not late', () => {
    const done = [story('s1', { state: 'Closed', closedDate: '2026-12-01' })];
    const { row, asOf } = rowFor(done);
    const { container } = render(<BurnUpChart row={row} asOf={asOf} />);
    // Nothing remaining: no forecast segment to draw at all.
    expect(container.querySelector('.pb-line--forecast')).toBeNull();
    expect(container.querySelector('.is-late')).toBeNull();
  });

  it('gives a sentence, not an empty axis, when no story is sized', () => {
    const { row, asOf } = rowFor([story('s1', { effort: null })]);
    const { container } = render(<BurnUpChart row={row} asOf={asOf} />);
    expect(container.querySelector('svg')).toBeNull();
    expect(
      screen.getByText(/Nothing to chart yet: this group has no sized DevOps stories/),
    ).toBeInTheDocument();
  });
});
