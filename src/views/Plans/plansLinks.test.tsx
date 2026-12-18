// The Links view, the hero, the empty state and the report as a user meets
// them: the tray filter, drop and keyboard linking, the viewer's bare lists, and
// the one "Plan sources" region in both states.

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import type { PlanLink } from '@/domain/plan';
import { MatchReport } from './MatchReport';
import { PlanLinks } from './PlanLinks';
import { PlansEmpty } from './PlansEmpty';
import { PlansHero } from './PlansHero';
import { PROJECTS, fixtureModel, story } from './plansFixtures';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const importSource = vi.fn(async () => 'imported' as const);
const wrap = (ui: ReactNode) => render(<ToastProvider>{ui}</ToastProvider>);

const links: PlanLink[] = [
  { projectId: 'h1', planId: 'p-harbour' },
  { projectId: 'l1', planId: 'p-lumen' },
];

function renderLinks(over: Partial<Parameters<typeof PlanLinks>[0]> = {}) {
  const onLink = vi.fn();
  const onUnlink = vi.fn();
  const model = fixtureModel({ links });
  const utils = render(
    <PlanLinks
      model={model}
      projects={PROJECTS}
      planLinks={links}
      canEdit
      selectedPlanId="p-harbour"
      onSelectPlan={vi.fn()}
      onLink={onLink}
      onUnlink={onUnlink}
      report={<MatchReport model={model} />}
      {...over}
    />,
  );
  return { onLink, onUnlink, ...utils };
}

const trayRegion = () => screen.getByRole('region', { name: 'Quotations' });

describe('PlanLinks tray', () => {
  it('opens on "Unlinked only" and leaves out linked quotations', () => {
    renderLinks();
    const tray = screen.getByRole('region', { name: 'Quotations' });
    expect(
      screen.getByRole('button', { name: 'Unlinked only', pressed: true }),
    ).toBeInTheDocument();
    expect(within(tray).getByText('Harbour data')).toBeInTheDocument();
    expect(within(tray).getByText('Quarry portal')).toBeInTheDocument();
    expect(within(tray).queryByText('Harbour onboarding')).not.toBeInTheDocument();
    expect(within(tray).queryByText('Lumen analytics')).not.toBeInTheDocument();
    expect(within(tray).queryByText('Tidewater')).not.toBeInTheDocument();
  });

  it('"All" shows every non-archived quotation', async () => {
    renderLinks();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    const tray = screen.getByRole('region', { name: 'Quotations' });
    for (const name of ['Harbour onboarding', 'Harbour data', 'Lumen analytics', 'Quarry portal']) {
      expect(within(tray).getByText(name)).toBeInTheDocument();
    }
    expect(within(tray).queryByText('Tidewater')).not.toBeInTheDocument();
  });

  it('searches the tray', async () => {
    renderLinks();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search quotations' }), 'quarry');
    const tray = screen.getByRole('region', { name: 'Quotations' });
    expect(within(tray).queryByText('Harbour data')).not.toBeInTheDocument();
    expect(within(tray).getByText('Quarry portal')).toBeInTheDocument();
  });
});

describe('PlanLinks linking', () => {
  it('links with the keyboard path button, to the selected plan', async () => {
    const { onLink } = renderLinks();
    const buttons = screen.getAllByRole('button', { name: 'Link to Harbour demand' });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[0]!);
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(onLink).toHaveBeenCalledWith(expect.stringMatching(/^(h2|q1)$/), 'p-harbour');
  });

  it('links on drop, from the tray item onto a plan, and never unlinks', () => {
    const { onLink, onUnlink } = renderLinks();
    const item = within(trayRegion())
      .getByText('Quarry portal')
      .closest('[draggable]') as HTMLElement;
    expect(item).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(item);
    const lumen = screen.getByRole('button', { name: /^Lumen rollout/ });
    fireEvent.dragOver(lumen);
    expect(within(lumen).getByText('Drop to link')).toBeInTheDocument();
    fireEvent.drop(lumen);
    expect(onLink).toHaveBeenCalledWith('q1', 'p-lumen');
    expect(onUnlink).not.toHaveBeenCalled();
  });

  it("links on drop into the selected plan's drop area", () => {
    const { onLink } = renderLinks();
    fireEvent.dragStart(
      within(trayRegion()).getByText('Harbour data').closest('[draggable]') as HTMLElement,
    );
    fireEvent.drop(screen.getByText(/Drop a quotation here to link it to Harbour demand/));
    expect(onLink).toHaveBeenCalledWith('h2', 'p-harbour');
  });

  it('does not duplicate an existing link', async () => {
    const { onLink } = renderLinks();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    const onPlan = within(trayRegion())
      .getByText('Harbour onboarding')
      .closest('li') as HTMLElement;
    expect(within(onPlan).queryByRole('button', { name: 'Link to Harbour demand' })).toBeNull();
    expect(within(onPlan).getByText('On Harbour demand')).toBeInTheDocument();
    expect(onLink).not.toHaveBeenCalled();
  });

  it('unlinks one quotation from one plan with its own button', async () => {
    const { onUnlink } = renderLinks();
    await userEvent.click(
      screen.getByRole('button', { name: 'Unlink Harbour onboarding from Harbour demand' }),
    );
    expect(onUnlink).toHaveBeenCalledWith('h1', 'p-harbour');
  });

  it('selects a plan and marks the selected one beyond colour', async () => {
    const onSelectPlan = vi.fn();
    renderLinks({ onSelectPlan });
    const selected = screen.getByRole('button', { name: /^Harbour demand/ });
    expect(selected).toHaveAttribute('aria-current', 'true');
    expect(selected.querySelector('svg')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Orchard build/ }));
    expect(onSelectPlan).toHaveBeenCalledWith('p-orchard');
  });
});

describe('PlanLinks as a viewer', () => {
  it('shows the lists with no drag, link or unlink controls', () => {
    const { container } = renderLinks({ canEdit: false });
    expect(container.querySelector('[draggable]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Link to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Unlink .* from / })).not.toBeInTheDocument();
    expect(screen.queryByText(/Drop a quotation here/)).not.toBeInTheDocument();
    expect(within(trayRegion()).getByText('Quarry portal')).toBeInTheDocument();
    expect(screen.getAllByText('Harbour onboarding').length).toBeGreaterThan(0);
  });
});

describe('PlanLinks stale links', () => {
  it('names them in a caution banner with an Unlink each for an editor', async () => {
    const stale: PlanLink[] = [...links, { projectId: 'q1', planId: 'gone' }];
    const model = fixtureModel({ links: stale });
    const onUnlink = vi.fn();
    render(
      <PlanLinks
        model={model}
        projects={PROJECTS}
        planLinks={stale}
        canEdit
        selectedPlanId="p-harbour"
        onSelectPlan={vi.fn()}
        onLink={vi.fn()}
        onUnlink={onUnlink}
        report={null}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/no longer in the export/);
    expect(screen.getByRole('status')).toHaveTextContent('Quarry portal');
    await userEvent.click(screen.getByRole('button', { name: 'Unlink Quarry portal' }));
    expect(onUnlink).toHaveBeenCalledWith('q1', 'gone');
  });
});

describe('the "Plan sources" landmark', () => {
  it('is exactly one region in the live hero, holding the imports line and Import', () => {
    const model = fixtureModel({ items: [story('s1', ['Harbour onboarding'], 5)], links });
    wrap(<PlansHero model={model} canEdit importSource={importSource} onViewChange={vi.fn()} />);
    const regions = screen.getAllByRole('region', { name: 'Plan sources' });
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveTextContent(/Plans.*3 Dec 2026.*DevOps.*16 Dec 2026/);
    expect(within(regions[0]!).getByRole('button', { name: 'Import' })).toBeInTheDocument();
  });

  it('is exactly one region in the empty state, with both drop zones', () => {
    wrap(<PlansEmpty canEdit importSource={importSource} names={[]} planning />);
    const regions = screen.getAllByRole('region', { name: 'Plan sources' });
    expect(regions).toHaveLength(1);
    expect(within(regions[0]!).getByLabelText('Plan export file')).toBeInTheDocument();
    expect(within(regions[0]!).getByLabelText('DevOps extract file')).toBeInTheDocument();
  });

  it('keeps one region for a viewer, with the explanation and no controls', () => {
    wrap(<PlansEmpty canEdit={false} importSource={importSource} names={[]} planning />);
    const regions = screen.getAllByRole('region', { name: 'Plan sources' });
    expect(regions).toHaveLength(1);
    expect(within(regions[0]!).queryByLabelText('Plan export file')).not.toBeInTheDocument();
    expect(regions[0]).toHaveTextContent(/An editor imports/);
    expect(regions[0]).toHaveTextContent(/Plan export \(\.html\)/);
  });

  it('hides Import from a viewer but keeps the region', () => {
    const model = fixtureModel({ items: [] });
    wrap(
      <PlansHero
        model={model}
        canEdit={false}
        importSource={importSource}
        onViewChange={vi.fn()}
      />,
    );
    const region = screen.getByRole('region', { name: 'Plan sources' });
    expect(within(region).queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });
});

describe('PlansHero', () => {
  it('offers to match unlinked plans, and goes to the links view', async () => {
    const onViewChange = vi.fn();
    const model = fixtureModel({ items: [], links });
    wrap(
      <PlansHero model={model} canEdit importSource={importSource} onViewChange={onViewChange} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Match 1 unlinked plan →' }));
    expect(onViewChange).toHaveBeenCalledWith('links');
  });

  it('makes a claim as the headline', () => {
    const model = fixtureModel({ items: null, links });
    wrap(<PlansHero model={model} canEdit importSource={importSource} onViewChange={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'The burn needs a DevOps extract.',
    );
  });
});

describe('ImportMenu', () => {
  const planHtml = `<script id="app-data">${JSON.stringify({ projects: [] })}</script>`;
  // Inline, not read off disk: this is the jsdom project, which has no `node:fs`
  // types (tsconfig.browser.json). Tagged stories and no names, so every story
  // lands in "Not matched" -- a warn line -- and "Work items read" stays plain.
  const devopsCsv = [
    'ID;Work Item Type;Title;Effort;State;Parent;Tags',
    '1;User Story;Harbour intake form;3;Active;;HARBOUR',
    '2;User Story;Lumen dashboard;2;New;;LUMEN',
  ].join('\n');
  const devopsFile = () => new File([devopsCsv], 'extract.csv', { type: 'text/csv' });

  async function pick(file: File, label = 'Plan export file') {
    wrap(<PlansEmpty canEdit importSource={importSource} names={[]} planning />);
    await userEvent.upload(screen.getByLabelText(label), file);
  }

  it('reads a chosen file and reviews it without storing', async () => {
    importSource.mockClear();
    await pick(new File([planHtml], 'plans.html', { type: 'text/html' }));
    const heading = await screen.findByRole('heading', { name: /^Review the .+ before storing$/ });
    expect(heading).toHaveFocus();
    expect(screen.getByText('plans.html')).toBeInTheDocument();
    expect(screen.getByText('Plans')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Store import' })).toBeEnabled();
    expect(importSource).not.toHaveBeenCalled();
  });

  it('marks a line that needs a look with a word, not only colour', async () => {
    await pick(devopsFile(), 'DevOps extract file');
    await screen.findByRole('heading', { name: /^Review the .+ before storing$/ });
    const label = screen.getByText('Not matched');
    const value = label.nextElementSibling as HTMLElement;
    expect(value.querySelector('.pl-review__warn')).toHaveTextContent('Check');
    expect(value).toHaveTextContent(/Needs a look/);
    const plain = screen.getByText('Work items read').nextElementSibling as HTMLElement;
    expect(plain.querySelector('.pl-review__warn')).toBeNull();
  });

  it('stores the prepared payload once, on Store import, and says so', async () => {
    importSource.mockClear();
    await pick(new File([planHtml], 'plans.html', { type: 'text/html' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    expect(await screen.findByText(/Plan export imported from plans\.html/)).toBeInTheDocument();
    expect(importSource).toHaveBeenCalledTimes(1);
    expect(importSource).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'plan',
        sourceLabel: 'plans.html',
        payload: expect.anything(),
      }),
    );
  });

  it('says a duplicate is already imported and now dated today', async () => {
    importSource.mockResolvedValueOnce('duplicate' as never);
    await pick(new File([planHtml], 'plans.html', { type: 'text/html' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    expect(await screen.findByText(/already imported with this content/)).toBeInTheDocument();
  });

  it('"Choose another file" returns to the picker and stores nothing', async () => {
    importSource.mockClear();
    await pick(new File([planHtml], 'plans.html', { type: 'text/html' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Choose another file' }));
    expect(screen.queryByRole('heading', { name: /^Review the .+ before storing$/ })).toBeNull();
    expect(screen.getByLabelText('Plan export file')).toBeEnabled();
    expect(importSource).not.toHaveBeenCalled();
  });

  it('keeps the review when storing fails, so it can be retried', async () => {
    importSource.mockRejectedValueOnce(new Error('boom'));
    await pick(new File([planHtml], 'plans.html', { type: 'text/html' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    expect(await screen.findByText(/could not be read|Try again/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /^Review the .+ before storing$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Store import' })).toBeEnabled();
  });

  it('explains a file that is the wrong export and stays on the picker', async () => {
    importSource.mockClear();
    await pick(new File(['<html></html>'], 'nope.html', { type: 'text/html' }));
    expect(await screen.findByText(/not a plan export/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Review the .+ before storing$/ })).toBeNull();
    expect(importSource).not.toHaveBeenCalled();
  });

  it('opens from the hero and holds both zones', async () => {
    const model = fixtureModel({ items: [] });
    wrap(<PlansHero model={model} canEdit importSource={importSource} onViewChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByLabelText('Plan export file')).toBeInTheDocument();
    expect(screen.getByLabelText('DevOps extract file')).toBeInTheDocument();
  });

  it('closes the dialog once the import is stored', async () => {
    importSource.mockClear();
    const model = fixtureModel({ items: [] });
    wrap(<PlansHero model={model} canEdit importSource={importSource} onViewChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await userEvent.upload(
      await screen.findByLabelText('Plan export file'),
      new File([planHtml], 'plans.html', { type: 'text/html' }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    await waitFor(() => expect(screen.queryByLabelText('Plan export file')).toBeNull());
    expect(importSource).toHaveBeenCalledTimes(1);
  });
});

describe('MatchReport', () => {
  it('is a navy claim with the tables in a card beneath, none inside the claim', () => {
    const model = fixtureModel({
      items: [story('a', ['mystery'], 7), story('b', ['Lumen analytics Dashboards'], 4)],
    });
    const { container } = render(<MatchReport model={model} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      '1 story matches no project, 7 MD unattributed',
    );
    const rail = container.querySelector('.rail') as HTMLElement;
    expect(rail.querySelector('table')).toBeNull();
    expect(container.querySelector('.card table')).not.toBeNull();
    expect(screen.getByRole('table', { name: 'Tags that match no project' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Matched by prefix' })).toBeInTheDocument();
  });

  it('lists a story with several unmatched tags once, under its set, and flags untagged ones', () => {
    const model = fixtureModel({
      items: [
        story('a', ['Core Asset', 'Data Foundation', 'Supply Chain'], 10),
        story('b', ['Supply Chain', 'Data Foundation', 'Core Asset'], 5),
        story('c', ['Data Foundation'], 2),
        story('d', [], 1),
      ],
    });
    render(<MatchReport model={model} />);
    const table = screen.getByRole('table', { name: 'Tags that match no project' });
    const rows = within(table).getAllByRole('row');
    // header, two sets, total: "Data Foundation" is not a row of its own for a and b.
    expect(rows.map((r) => r.textContent)).toEqual([
      'Tags on the storyStoriesSizedMD',
      'Core Asset · Data Foundation · Supply Chain2215 MD',
      'Data Foundation112 MD',
      'Total3317 MD',
    ]);
    expect(screen.getByText('Story with no tag at all')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      '4 stories match no project, 18 MD unattributed',
    );
  });

  it('lets an editor assign a set in place: rarest tag suggested, a preview, then the rule', async () => {
    const user = userEvent.setup();
    const onSetRule = vi.fn();
    const model = fixtureModel({
      items: [
        story('a', ['Core Asset', 'Data Foundation'], 10),
        story('b', ['Core Asset', 'Data Foundation'], 5),
        story('c', ['Data Foundation', 'Quarry portal'], 2),
        story('d', ['Data Foundation', 'Harbour data'], 1),
      ],
    });
    render(<MatchReport model={model} canEdit onSetRule={onSetRule} onRemoveRule={vi.fn()} />);
    await user.click(
      screen.getByRole('button', { name: 'Assign the stories tagged Core Asset, Data Foundation' }),
    );
    const form = screen.getByRole('form', { name: 'Make a tag rule' });
    // "Data Foundation" rides on every story; "Core Asset" is the one to rule on.
    expect(within(form).getByRole('radio', { name: 'Core Asset' })).toBeChecked();
    expect(within(form).getByRole('button', { name: 'Save rule' })).toBeDisabled();
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Stories tagged “Core Asset” count as' }),
      'Lumen analytics',
    );
    expect(form).toHaveTextContent(
      'Every story tagged “Core Asset” counts under Lumen analytics: 2 stories, 15 MD, in this extract',
    );
    await user.click(within(form).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledWith('Core Asset', 'Lumen analytics');
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('saves "not project work" as a rule with no project', async () => {
    const user = userEvent.setup();
    const onSetRule = vi.fn();
    const model = fixtureModel({ items: [story('a', ['PMO/SM'], 0)] });
    render(<MatchReport model={model} canEdit onSetRule={onSetRule} onRemoveRule={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Assign the stories tagged PMO/SM' }));
    const form = screen.getByRole('form', { name: 'Make a tag rule' });
    expect(within(form).queryByRole('radio')).toBeNull();
    await user.selectOptions(within(form).getByRole('combobox'), 'Not project work');
    await user.click(within(form).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledWith('PMO/SM', null);
  });

  it('cancels back to the table without a rule', async () => {
    const user = userEvent.setup();
    const onSetRule = vi.fn();
    render(
      <MatchReport
        model={fixtureModel({ items: [story('a', ['mystery'], 3)] })}
        canEdit
        onSetRule={onSetRule}
        onRemoveRule={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Assign the stories tagged mystery' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(onSetRule).not.toHaveBeenCalled();
  });

  it('lists the rules with what each decided, flags a stale one in words, and removes one', async () => {
    const user = userEvent.setup();
    const onRemoveRule = vi.fn();
    const model = fixtureModel({
      items: [story('a', ['Core Asset'], 4), story('b', ['PMO/SM'], 0)],
      rules: [
        { tag: 'Core Asset', projectName: 'Lumen analytics' },
        { tag: 'PMO/SM', projectName: null },
        { tag: 'Old tag', projectName: 'Retired name' },
      ],
    });
    render(<MatchReport model={model} canEdit onSetRule={vi.fn()} onRemoveRule={onRemoveRule} />);
    const items = within(screen.getByRole('region', { name: 'Tag rules' })).getAllByRole(
      'listitem',
    );
    expect(items.map((li) => li.textContent)).toEqual([
      'Core Assetcounts as Lumen analytics1 story · 4 MDRemove',
      'PMO/SMcounts as Not project work1 storyRemove',
      'Old tagCheckNeeds a look: counts as Retired name. No project has this name now; the rule decides nothing.Remove',
    ]);
    expect(screen.queryByRole('table', { name: 'Tags that match no project' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remove the rule for PMO/SM' }));
    expect(onRemoveRule).toHaveBeenCalledWith('PMO/SM');
  });

  it('shows a viewer the rules and no controls', () => {
    const model = fixtureModel({
      items: [story('a', ['mystery'], 3)],
      rules: [{ tag: 'PMO/SM', projectName: null }],
    });
    render(<MatchReport model={model} />);
    expect(screen.queryByRole('button', { name: /Assign|Remove/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'Tag rules' })).toHaveTextContent(
      'PMO/SMcounts as Not project work',
    );
  });

  it('carries only a claim without a DevOps import', () => {
    const { container } = render(<MatchReport model={fixtureModel({ items: null })} />);
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelector('.card')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/DevOps extract/);
  });
});
