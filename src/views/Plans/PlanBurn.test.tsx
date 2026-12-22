// The Burn view as rendered: the ledger's rows and sections, selection, archive
// and restore, the stat strip and the stories list in the rail, and the
// no-extract state. jsdom applies no stylesheet, so this proves what is RENDERED
// and where, not how it paints.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  DevopsExport,
  DevopsItem,
  PlanExport,
  PlanProject,
  PlanSources,
  SourceImport,
} from '@/domain/plan';
import { fxProject } from '@/test/fixtures';
import { PlanBurn } from './PlanBurn';
import { buildPlansModel, type PlansModel } from './plansModel';
import { TRANCHES, trancheModel } from './plansFixtures';

// Invented names only (check:seed): Harbour, Lumen, Quarry, Northwind.

const story = (id: string, tags: string[], over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: `Title of ${id}`,
  effort: 10,
  state: 'New',
  parent: null,
  tags,
  closedDate: null,
  activatedDate: null,
  ...over,
});

const plan = (id: string, end: string): PlanProject => ({
  id,
  name: `Plan ${id}`,
  lead: '',
  closed: false,
  tasks: [
    {
      id: `${id}1`,
      level: 2,
      name: `${id}1`,
      owner: '',
      start: '2026-10-01',
      end,
      status: 'done',
      pct: 0,
      leaf: true,
      deps: [],
    },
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

const ITEMS = [
  story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01' }),
  ...['s2', 's3', 's4', 's5', 's6', 's7'].map((id) => story(id, ['HARBOUR'])),
  story('s8', ['Lumen'], { effort: 2 }),
  story('s9', ['Lumen'], { effort: null }),
];

interface BuildOptions {
  withExtract?: boolean;
  mdPerSp?: number;
  archive?: string[];
  planning?: boolean;
  items?: DevopsItem[];
}

function build({
  withExtract = true,
  mdPerSp = 1,
  archive = [],
  planning,
  items = ITEMS,
}: BuildOptions = {}): PlansModel {
  return buildPlansModel({
    sources: sources(withExtract ? devops('2026-12-16', items) : null),
    state: {
      projects,
      projectNames: [],
      planLinks: [{ projectId: 'h1', planId: 'A' }],
      tagRules: [],
      deliveryConfig: { mdPerSp },
      burnArchive: archive.map((projectName) => ({ projectName })),
    },
    projectMD,
    today: '2026-12-17',
    planning,
  });
}

function renderBurn(
  model: PlansModel,
  selected: string | null,
  { canEdit = true }: { canEdit?: boolean } = {},
) {
  const onSelect = vi.fn();
  const onArchive = vi.fn();
  const onRestore = vi.fn();
  const out = render(
    <PlanBurn
      model={model}
      selectedGroupId={selected}
      onSelectGroup={onSelect}
      canEdit={canEdit}
      onArchive={onArchive}
      onRestore={onRestore}
    />,
  );
  return { ...out, onSelect, onArchive, onRestore };
}

const groupId = (m: PlansModel, label: string) => m.groups.find((g) => g.label === label)!.group.id;
const body = (m: PlansModel, label: string) =>
  document.querySelector(`tbody[data-group="${CSS.escape(groupId(m, label))}"]`) as HTMLElement;
const picks = () => [...document.querySelectorAll('.pb-pick__n')].map((n) => n.textContent);

describe('PlanBurn ledger', () => {
  it('is a layout block with the rail first in the DOM and the ledger beside it', () => {
    const m = build();
    const { container } = renderBurn(m, groupId(m, 'Harbour'));
    const layout = container.firstElementChild!;
    expect(layout.classList.contains('layout')).toBe(true);
    expect(layout.children[0].tagName).toBe('ASIDE');
    expect(layout.children[1].classList.contains('pb-main')).toBe(true);
  });

  it('has the figure columns, an actions column for an editor, and no Forecast', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const heads = [...document.querySelectorAll('.pb-ledger thead th')].map((h) => h.textContent);
    expect(heads).toEqual([
      'Project and quotations',
      'Quoted',
      'Backlog',
      'Burned',
      'In flight',
      'Sized',
      'Headroom',
      'Actions',
    ]);
    expect(screen.queryByText('Forecast')).toBeNull();
  });

  it('lists the rows least headroom first with their quotation count and figures', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    expect(picks()).toEqual(['Harbour', 'Lumen']);

    const row = body(m, 'Harbour');
    const cells = [...row.querySelector('tr')!.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells.slice(0, 6)).toEqual(['60 MD', '70 MD', '10 MD', '0 MD', '7 of 7', '-10 MD']);
    expect(within(row).getByText('Over quote')).toBeInTheDocument();
    // Two quotations: the count is the disclosure's label (see 'PlanBurn estimates').
    expect(within(row).getByRole('button', { name: 'Estimates (2)' })).toBeInTheDocument();
    // The count only: the same name is not repeated.
    expect(row.textContent).not.toContain('Harbour, Harbour');
    expect(within(body(m, 'Lumen')).queryByText('Over quote')).toBeNull();
  });

  it('shows no plan rows and no Not linked section with planning off', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    expect(screen.queryByText('Plan A')).toBeNull();
    expect(screen.queryByText('Not linked')).toBeNull();
  });

  it('keeps plan rows and the Not linked section with planning on', () => {
    const m = build({ planning: true });
    renderBurn(m, groupId(m, 'Harbour'));
    const planRow = within(body(m, 'Harbour')).getByText('Plan A').closest('tr')!;
    expect(planRow.textContent).toContain('1 of 1 tasks');
    expect(planRow.textContent).toContain('ends 31 Dec 2026');
    const section = screen.getByText('Not linked').closest('tbody')!;
    expect(within(section).getByText('Plan B')).toBeInTheDocument();
  });

  it('marks coverage that is under half as provisional', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const lumen = body(m, 'Lumen');
    expect(within(lumen).getByText('1 of 2')).toBeInTheDocument();
    expect(lumen.textContent).not.toContain('provisional'); // exactly half: not under
  });

  it('folds quiet rows into one line, not a row each', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    expect(
      screen.getByText('2 quotations with no DevOps work: Northwind, Quarry'),
    ).toBeInTheDocument();
    expect(picks()).not.toContain('Quarry');
  });

  it('foots the table with All projects, and how many are over quote', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const foot = document.querySelector('.pb-ledger tfoot')!;
    expect(foot.textContent).toContain('All projects');
    expect(foot.textContent).toContain('65 MD'); // quoted, Harbour + Lumen
    expect(foot.textContent).toContain('72 MD'); // backlog
    expect(foot.textContent).toContain('1 of 2 over quote');
    expect(foot.textContent).not.toContain('at risk');
  });
});

describe('PlanBurn archive', () => {
  it("gives an editor an Archive button per row that passes the row's names", async () => {
    const m = build();
    const { onArchive } = renderBurn(m, groupId(m, 'Harbour'));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Archive Harbour' }));
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onArchive).toHaveBeenCalledWith(['Harbour']);
    expect(screen.getByRole('button', { name: 'Archive Lumen' })).toBeInTheDocument();
  });

  it('gives a viewer no Archive and no Restore', () => {
    const m = build({ archive: ['Lumen'] });
    renderBurn(m, groupId(m, 'Harbour'), { canEdit: false });
    expect(screen.queryByRole('button', { name: /^Archive / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Restore / })).toBeNull();
    expect(document.querySelectorAll('.pb-ledger thead th')).toHaveLength(7);
    // The archived list is still there to read.
    expect(screen.getByText('Archived (1)')).toBeInTheDocument();
    expect(screen.getByText('Lumen')).toBeInTheDocument();
  });

  it('lists archived rows in an Archived section, never in the ledger or the chart', async () => {
    const m = build({ archive: ['Lumen'] });
    const { onRestore } = renderBurn(m, groupId(m, 'Harbour'));
    expect(picks()).toEqual(['Harbour']);
    const section = screen.getByRole('region', { name: 'Archived (1)' });
    expect(within(section).getByText('Lumen')).toBeInTheDocument();
    // Archived rows are in no total.
    expect(document.querySelector('.pb-ledger tfoot')!.textContent).toContain('60 MD'); // quote: Harbour only
    expect(document.querySelector('.pb-ledger tfoot')!.textContent).toContain('1 of 1 over quote');

    const user = userEvent.setup();
    await user.click(within(section).getByRole('button', { name: 'Restore Lumen' }));
    expect(onRestore).toHaveBeenCalledWith(['Lumen']);
  });

  it('charts the first live row when the selected one is archived', () => {
    const m = build({ archive: ['Harbour'] });
    renderBurn(m, groupId(m, 'Lumen'));
    expect(screen.getByRole('heading', { level: 3, name: 'Lumen' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Figures for Harbour' })).toBeNull();
  });

  it('says so when every project is archived, and still offers Restore', () => {
    const m = build({ archive: ['Harbour', 'Lumen', 'Quarry', 'Northwind'] });
    renderBurn(m, null);
    expect(screen.getByText(/Every project is archived/)).toBeInTheDocument();
    expect(screen.getByText('Archived (4)')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('lists an archive entry no project carries any more, with Restore', async () => {
    const m = build({ archive: ['Lumen', 'Renamed Away'] });
    const { onRestore } = renderBurn(m, groupId(m, 'Harbour'));
    const section = screen.getByRole('region', { name: 'Archived (2)' });
    expect(within(section).getByText(/no project carries this name now/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(section).getByRole('button', { name: 'Restore Renamed Away' }));
    expect(onRestore).toHaveBeenCalledWith(['Renamed Away']);
  });
});

describe('PlanBurn selection', () => {
  it('marks the chart row with aria-pressed and the words "In chart"', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Lumen'));
    const harbour = screen.getByRole('button', { name: /^Harbour/ });
    const lumen = screen.getByRole('button', { name: /^Lumen/ });
    expect(harbour).toHaveAttribute('aria-pressed', 'false');
    expect(lumen).toHaveAttribute('aria-pressed', 'true');
    expect(lumen.textContent).toContain('In chart');
    expect(harbour.textContent).not.toContain('In chart');
  });

  it('calls onSelectGroup with the row id, by click and by keyboard', async () => {
    const m = build();
    const { onSelect } = renderBurn(m, groupId(m, 'Harbour'));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Lumen/ }));
    expect(onSelect).toHaveBeenCalledWith(groupId(m, 'Lumen'));

    screen.getByRole('button', { name: /^Lumen/ }).focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it('falls back to the first listed row when the selection is folded away', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Quarry'));
    expect(screen.getByRole('button', { name: /^Harbour/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Harbour');
  });
});

describe('PlanBurn rail', () => {
  it('shows the stat strip for the selected row: five figures, no plan tiles', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const strip = screen.getByRole('group', { name: 'Figures for Harbour' });
    const text = strip.textContent!;
    expect(text).toContain('Burned10 MD');
    expect(text).toContain('Remaining60 MD');
    expect(text).toContain('Headroom-10 MD');
    expect(text).toContain('Burn rate2.5 MD/week');
    expect(text).toContain('from Closed Dates, last 4 weeks');
    expect(text).toContain('Sized7 of 7');
    expect(text).not.toContain('Behind plan');
    expect(text).not.toContain('Plan needs');
    expect(text).not.toContain('Delivering');
    // MD factor 1: no story points beside the figure.
    expect(text).not.toContain('SP');
  });

  it('puts the story points in brackets on the same line when the factor is not 1', () => {
    const m = build({ mdPerSp: 1.5 });
    renderBurn(m, groupId(m, 'Harbour'));
    const text = screen.getByRole('group', { name: 'Figures for Harbour' }).textContent!;
    expect(text).toContain('Burned15 MD (10 SP)');
    expect(text).toContain('Remaining90 MD (60 SP)');
    expect(text).toContain('Headroom-45 MD');
  });

  it('draws the chart for that row, as an image with a summary and a table', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Harbour'));
    const img = screen.getByRole('img');
    expect(img.getAttribute('aria-label')).toContain('Burn-up for Harbour');
    expect(
      screen.getByRole('table', { name: /Weekly cumulative man-days, Harbour/ }),
    ).toBeInTheDocument();
    expect(img.textContent).not.toMatch(/Forecast/);
  });

  it('says there is nothing to chart for a row with no sized story, and no strip', () => {
    const noSize = build({ items: [story('s1', ['HARBOUR'], { effort: null })] });
    renderBurn(noSize, groupId(noSize, 'Harbour'));
    expect(screen.getByText(/Nothing to chart yet/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('group', { name: /Figures for/ })).toBeNull();
  });
});

describe('PlanBurn stories behind these figures', () => {
  it('is a closed disclosure counting every story, sized or not', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Lumen'));
    const details = document.querySelector('details.pb-stories') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByText('Stories behind these figures (2)')).toBeInTheDocument();
  });

  it('sums the sized stories to the row backlog, in SP and in MD', () => {
    const m = build({ mdPerSp: 1.5 });
    renderBurn(m, groupId(m, 'Harbour'));
    const row = m.groups.find((g) => g.label === 'Harbour')!;
    const table = screen.getByRole('table', { name: 'Stories counted under Harbour' });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 7 + 1);
    const foot = table.querySelector('tfoot tr')!;
    const [sp, md] = [...foot.querySelectorAll('td')].map((c) => c.textContent);
    expect(sp).toBe(String(row.sp.backlog)); // 70
    expect(md).toBe(String(row.totals.effort.backlogMD)); // 105
    expect(foot.textContent).toContain('7 sized of 7');
    // One story, in its own words.
    const first = within(table).getByText('s1').closest('tr')!;
    expect(first.textContent).toContain('Title of s1');
    expect(first.textContent).toContain('Closed');
    expect(first.textContent).toContain('name tag');
  });

  it('shows — for an unsized story and leaves it out of the sums', () => {
    const m = build();
    renderBurn(m, groupId(m, 'Lumen'));
    const table = screen.getByRole('table', { name: 'Stories counted under Lumen' });
    const unsized = within(table).getByText('s9').closest('tr')!;
    expect([...unsized.querySelectorAll('td')].map((c) => c.textContent).slice(1, 4)).toEqual([
      'New',
      '—',
      '—',
    ]);
    const foot = table.querySelector('tfoot tr')!;
    expect(foot.textContent).toContain('1 sized of 2');
    expect([...foot.querySelectorAll('td')].slice(0, 2).map((c) => c.textContent)).toEqual([
      '2',
      '2',
    ]);
  });
});

describe('PlanBurn with no DevOps extract', () => {
  it('lists the quotes, dashes every effort column and says what fills them', () => {
    const m = build({ withExtract: false });
    renderBurn(m, groupId(m, 'Harbour'));
    expect(picks().sort()).toEqual(['Harbour', 'Lumen', 'Northwind', 'Quarry']);

    const cells = [...body(m, 'Harbour').querySelector('tr')!.querySelectorAll('td')].map(
      (c) => c.textContent,
    );
    expect(cells[0]).toBe('60 MD');
    expect(cells.slice(1, 6)).toEqual(['—', '—', '—', '—', '—']);

    expect(
      screen.getAllByText('Backlog and burned fill in once a DevOps extract is imported.'),
    ).toHaveLength(1);
    expect(document.querySelector('.pb-ledger tfoot')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/needs a DevOps extract/)).toBeInTheDocument();
  });
});

describe('PlanBurn estimates', () => {
  const harbour = (m: PlansModel) => body(m, 'Harbour');
  const toggle = (m: PlansModel) =>
    within(harbour(m)).getByRole('button', { name: 'Estimates (2)' });
  const lines = (m: PlansModel) =>
    [...harbour(m).querySelectorAll('tr.pb-est')].map((r) => r.textContent ?? '');

  it('gives a one-quotation row no disclosure, only its count', () => {
    const m = trancheModel();
    renderBurn(m, null);
    const lumen = body(m, 'Lumen');
    expect(within(lumen).queryByRole('button', { name: /Estimates/ })).toBeNull();
    expect(within(lumen).getByText('1 quotation')).toBeInTheDocument();
  });

  it('toggles aria-expanded and lists both periods with used and remaining', async () => {
    const m = trancheModel();
    renderBurn(m, null);
    const btn = toggle(m);
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(lines(m)).toEqual([]);

    await userEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    for (const id of btn.getAttribute('aria-controls')!.split(' ')) {
      expect(document.getElementById(id)).not.toBeNull();
    }
    const [first, second] = lines(m);
    expect(first).toContain('Oct–Dec 2026 · Q4.26');
    expect(first).toContain('used 30 of 30 MD · 100%');
    expect(first).toContain('used up');
    expect(second).toContain('Jan–Jun 2027 · Q1.27–Q2.27');
    expect(second).toContain('used 10 of 60 MD · 17%');
    expect(second).toContain('50 MD remaining');
    expect(second).toContain('in use');

    await userEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(lines(m)).toEqual([]);
  });

  it('shows over on the last estimate when burn runs past every quote', async () => {
    const m = trancheModel({ md: { t4: 30, t1: 4, l1: 20 } });
    renderBurn(m, null);
    await userEvent.click(toggle(m));
    expect(lines(m)[1]).toContain('over by 6 MD');
    expect(within(harbour(m)).getByText('over')).toHaveClass('chip--negative');
  });

  it('lists descoped and no-Estimate tranches, and the burn as unallocated', async () => {
    const [t4, t1] = TRANCHES;
    const m = trancheModel({ projects: [{ ...t4, descoped: true }, t1], md: { t4: 30 } });
    renderBurn(m, null);
    await userEvent.click(toggle(m));
    const [d, n, u] = lines(m);
    expect(d).toContain('descoped');
    expect(d).toContain('takes no burn');
    expect(n).toContain('no Estimate');
    expect(u).toContain('Unallocated: no Estimate to draw from');
    expect(u).toContain('burned 40 MD');
  });

  it('gives no disclosure with no extract', () => {
    const m = trancheModel({ withExtract: false });
    renderBurn(m, null);
    expect(screen.queryByRole('button', { name: /Estimates/ })).toBeNull();
  });

  it('shows it to a viewer too', async () => {
    const m = trancheModel();
    renderBurn(m, null, { canEdit: false });
    await userEvent.click(toggle(m));
    expect(lines(m)).toHaveLength(2);
    // No action column for a viewer: the wide cell ends the row.
    expect(harbour(m).querySelector('tr.pb-est')!.children).toHaveLength(3);
  });
});
