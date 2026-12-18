// The Burn view as rendered: the ledger's rows and sections, selection, the
// stat strip in the rail and the no-extract state. jsdom applies no stylesheet,
// so this proves what is RENDERED and where, not how it paints.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  DevopsExport,
  DevopsItem,
  PlanExport,
  PlanProject,
  PlanSources,
  PlanTask,
  SourceImport,
} from '@/domain/plan';
import { fxProject } from '@/test/fixtures';
import { PlanBurn } from './PlanBurn';
import { buildPlansModel, type PlansModel } from './plansModel';

// Invented names only (check:seed): Harbour, Lumen, Quarry, Northwind.

const story = (id: string, tags: string[], over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: id,
  effort: 10,
  state: 'New',
  parent: null,
  tags,
  closedDate: null,
  activatedDate: null,
  ...over,
});

const task = (id: string, status: PlanTask['status'], end: string): PlanTask => ({
  id,
  level: 2,
  name: id,
  owner: '',
  start: '2026-10-01',
  end,
  status,
  pct: 0,
  leaf: true,
  deps: [],
});

const plan = (id: string, end: string): PlanProject => ({
  id,
  name: `Plan ${id}`,
  lead: '',
  closed: false,
  tasks: [
    task(`${id}1`, 'done', end),
    task(`${id}2`, 'not-started', end),
    task(`${id}3`, 'not-started', end),
  ],
});

const devops = (at: string, items: DevopsItem[]): SourceImport<DevopsExport> => ({
  id: `d-${at}`,
  kind: 'devops',
  importedAt: `${at}T09:00:00.000Z`,
  importedBy: null,
  sourceLabel: 'extract.csv',
  payload: { kind: 'devops', columns: [], items },
});

const planImport = (projects: PlanProject[]): SourceImport<PlanExport> => ({
  id: 'p-1',
  kind: 'plan',
  importedAt: '2026-12-01T09:00:00.000Z',
  importedBy: null,
  sourceLabel: 'plans.html',
  payload: { kind: 'plan', savedAt: '2026-12-01', rev: 1, projects },
});

const sources = (latest: SourceImport<DevopsExport> | null): PlanSources => ({
  plan: planImport([plan('A', '2026-12-31'), plan('B', '2027-01-31')]),
  devops: latest,
  history: { plan: [], devops: latest ? [latest] : [] },
});

const projects = [
  fxProject('h1', { name: 'Harbour' }),
  fxProject('h2', { name: 'Harbour' }),
  fxProject('l1', { name: 'Lumen' }),
  fxProject('q1', { name: 'Quarry' }),
  fxProject('n1', { name: 'Northwind' }),
];
const projectMD = new Map([
  ['h1', 40],
  ['h2', 20],
  ['l1', 5],
  ['q1', 30],
  ['n1', 12],
]);

function build(withExtract = true): PlansModel {
  const items = [
    story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01' }),
    ...['s2', 's3', 's4', 's5', 's6', 's7'].map((id) => story(id, ['HARBOUR'])),
    story('s8', ['Lumen'], { effort: 2 }),
    story('s9', ['Lumen'], { effort: null }),
  ];
  return buildPlansModel({
    sources: sources(withExtract ? devops('2026-12-16', items) : null),
    state: {
      projects,
      projectNames: [],
      planLinks: [{ projectId: 'h1', planId: 'A' }],
      tagRules: [],
    },
    projectMD,
    today: '2026-12-17',
  });
}

function renderBurn(model: PlansModel, selected: string | null, onSelect = vi.fn()) {
  const out = render(
    <PlanBurn model={model} selectedGroupId={selected} onSelectGroup={onSelect} />,
  );
  return { ...out, onSelect };
}

const groupId = (m: PlansModel, label: string) => m.groups.find((g) => g.label === label)!.group.id;

describe('PlanBurn ledger', () => {
  it('is a layout block with the rail first in the DOM and the ledger beside it', () => {
    const m = build();
    const { container } = renderBurn(m, groupId(m, 'Harbour'));
    const layout = container.firstElementChild!;
    expect(layout.classList.contains('layout')).toBe(true);
    expect(layout.children[0].tagName).toBe('ASIDE');
    expect(layout.children[1].classList.contains('pb-main')).toBe(true);
  });

  it('lists the groups worst first with their quotations and figures', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const picks = screen
      .getAllByRole('button')
      .map((b) => b.querySelector('.pb-pick__n')?.textContent);
    expect(picks).toEqual(['Harbour', 'Lumen']);

    const body = document.querySelector(
      `tbody[data-group="${CSS.escape(groupId(m, 'Harbour'))}"]`,
    )!;
    const cells = [...body.querySelector('tr')!.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells[0]).toBe('60 MD'); // quoted
    expect(cells[1]).toBe('70 MD'); // backlog
    expect(cells[2]).toBe('10 MD'); // burned
    expect(cells[3]).toBe('0 MD'); // in flight
    expect(cells[4]).toBe('7 of 7');
    expect(cells[5]).toBe('-10 MD'); // headroom, signed
    expect(cells[6]).toMatch(/^\+\d+ wk/); // forecast slip
    expect(within(body as HTMLElement).getByText('At risk')).toBeInTheDocument();
    expect(
      within(body as HTMLElement).getByText(/2 quotations · Harbour, Harbour/),
    ).toBeInTheDocument();
  });

  it('shows plan rows as schedule only: tasks done of total, percent, end date', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const body = document.querySelector(
      `tbody[data-group="${CSS.escape(groupId(m, 'Harbour'))}"]`,
    )!;
    const planRow = within(body as HTMLElement)
      .getByText('Plan A')
      .closest('tr')!;
    expect(planRow.textContent).toContain('1 of 3 tasks');
    expect(planRow.textContent).toContain('33%');
    expect(planRow.textContent).toContain('ends 31 Dec 2026');
    expect(planRow.textContent).not.toMatch(/\bMD\b/);
  });

  it('marks coverage that is under half as provisional', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const lumen = document.querySelector(`tbody[data-group="${CSS.escape(groupId(m, 'Lumen'))}"]`)!;
    expect(within(lumen as HTMLElement).getByText('1 of 2')).toBeInTheDocument();
    expect(lumen.textContent).not.toContain('provisional'); // exactly half: not under
  });

  it('folds quiet groups into one line, not a row each', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    expect(
      screen.getByText('2 quotations with no plan and no DevOps work: Northwind, Quarry'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Quarry/ })).toBeNull();
  });

  it('puts unlinked plans in a Not linked section with no effort columns', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const head = screen.getByText('Not linked');
    const section = head.closest('tbody')!;
    expect(within(section).getByText('Plan B')).toBeInTheDocument();
    expect(section.textContent).toContain('ends 31 Jan 2027');
    expect(section.textContent).not.toMatch(/\bMD\b/);
    expect(section.querySelector('button')).toBeNull();
  });

  it('foots the table with All groups from the portfolio', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const foot = document.querySelector('tfoot')!;
    expect(foot.textContent).toContain('All groups');
    expect(foot.textContent).toContain('65 MD'); // quoted, Harbour + Lumen
    expect(foot.textContent).toContain('72 MD'); // backlog
    expect(foot.textContent).toContain('1 of 2 at risk');
  });
});

describe('PlanBurn selection', () => {
  it('marks the chart group with aria-pressed and the words "In chart"', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Lumen'));
    const harbour = screen.getByRole('button', { name: /Harbour/ });
    const lumen = screen.getByRole('button', { name: /Lumen/ });
    expect(harbour).toHaveAttribute('aria-pressed', 'false');
    expect(lumen).toHaveAttribute('aria-pressed', 'true');
    expect(lumen.textContent).toContain('In chart');
    expect(harbour.textContent).not.toContain('In chart');
  });

  it('calls onSelectGroup with the group id, by click and by keyboard', async () => {
    const m = build();
    const { onSelect } = renderBurn(m, groupId(m, 'Harbour'));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Lumen/ }));
    expect(onSelect).toHaveBeenCalledWith(groupId(m, 'Lumen'));

    screen.getByRole('button', { name: /Lumen/ }).focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it('falls back to the first listed group when the selection is folded away', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Quarry'));
    expect(screen.getByRole('button', { name: /Harbour/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Harbour');
  });
});

describe('PlanBurn rail', () => {
  it('shows the stat strip for the selected group, MD in brackets', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const strip = screen.getByRole('group', { name: 'Figures for Harbour' });
    const text = strip.textContent!;
    expect(text).toContain('Burned10 MD');
    expect(text).toContain('Remaining60 MD');
    expect(text).toContain('Headroom-10 MD');
    expect(text).toContain('Behind plan today');
    expect(text).toContain('behind the planned curve');
    expect(text).toContain('Plan needs20 MD/week (3 wk left)');
    expect(text).toContain('Delivering2.5 MD/week');
    expect(text).toContain('from Closed Dates, last 4 weeks');
  });

  it('draws the chart for that group, as an image with a summary and a table', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const img = screen.getByRole('img');
    expect(img.getAttribute('aria-label')).toContain('Burn-up for Harbour');
    expect(
      screen.getByRole('table', { name: /Weekly cumulative man-days, Harbour/ }),
    ).toBeInTheDocument();
  });

  it('says there is nothing to chart for a group with no sized story, and no strip', () => {
    const m = build();
    const noSize = buildPlansModel({
      sources: sources(devops('2026-12-16', [story('s1', ['HARBOUR'], { effort: null })])),
      state: {
        projects,
        projectNames: [],
        planLinks: [{ projectId: 'h1', planId: 'A' }],
        tagRules: [],
      },
      projectMD,
      today: '2026-12-17',
    });
    renderBurn(noSize, groupId(noSize, 'Harbour'));
    expect(screen.getByText(/Nothing to chart yet/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('group', { name: /Figures for/ })).toBeNull();
    expect(m).toBeTruthy();
  });
});

describe('PlanBurn with no DevOps extract', () => {
  it('lists the quotes, dashes every effort column and says what fills them', () => {
    const m = build(false);
    renderBurn(m, groupId(m, 'Harbour'));
    const rows = screen
      .getAllByRole('button')
      .map((b) => b.querySelector('.pb-pick__n')?.textContent);
    expect(rows.sort()).toEqual(['Harbour', 'Lumen', 'Northwind', 'Quarry']);

    const body = document.querySelector(
      `tbody[data-group="${CSS.escape(groupId(m, 'Harbour'))}"]`,
    )!;
    const cells = [...body.querySelector('tr')!.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells[0]).toBe('60 MD');
    expect(cells.slice(1)).toEqual(['—', '—', '—', '—', '—', '—']);

    expect(
      screen.getAllByText(
        'Backlog, burned and forecast fill in once a DevOps extract is imported.',
      ),
    ).toHaveLength(1);
    expect(document.querySelector('tfoot')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/needs a DevOps extract/)).toBeInTheDocument();
  });
});
