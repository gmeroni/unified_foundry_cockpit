// What the page offers to import, and the hero and "Plan sources" landmark as a
// user meets them: the DevOps extract and nothing else. The tests of the Import
// control, the empty state and the hero that lived with the removed Links view
// are here. Invented data only.

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { heroClaim, heroEyebrow, heroFigures, heroLede, importLines } from './heroModel';
import { ImportMenu } from './ImportMenu';
import { PlansEmpty } from './PlansEmpty';
import { PlansHero } from './PlansHero';
import { fixtureModel, story } from './plansFixtures';

const importSource = vi.fn(async () => 'imported' as const);
const wrap = (ui: ReactNode) => render(<ToastProvider>{ui}</ToastProvider>);

describe('PlansEmpty', () => {
  it('offers only the DevOps drop zone and never mentions plans', () => {
    wrap(<PlansEmpty canEdit importSource={importSource} names={[]} />);
    const region = screen.getByRole('region', { name: 'Plan sources' });
    expect(within(region).getByLabelText('DevOps extract file')).toBeInTheDocument();
    expect(within(region).queryByLabelText('Plan export file')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bplans?\b/i);
  });

  it('is exactly one region, holding the one drop zone', () => {
    wrap(<PlansEmpty canEdit importSource={importSource} names={[]} />);
    expect(screen.getAllByRole('region', { name: 'Plan sources' })).toHaveLength(1);
  });

  it('shows a viewer the DevOps explanation only, in the same one region', () => {
    wrap(<PlansEmpty canEdit={false} importSource={importSource} names={[]} />);
    const regions = screen.getAllByRole('region', { name: 'Plan sources' });
    expect(regions).toHaveLength(1);
    expect(screen.getByText('DevOps extract (.csv)')).toBeInTheDocument();
    expect(screen.queryByText(/Plan export/)).toBeNull();
    expect(screen.getByText(/An editor imports this file/)).toBeInTheDocument();
    expect(within(regions[0]!).queryByLabelText('DevOps extract file')).toBeNull();
  });
});

describe('ImportMenu', () => {
  // Inline, not read off disk: this is the jsdom project, which has no `node:fs`
  // types (tsconfig.browser.json). Tagged stories and no names, so every story
  // lands in "Not matched" -- a warn line -- and "Work items read" stays plain.
  const devopsCsv = [
    'ID;Work Item Type;Title;Effort;State;Parent;Tags',
    '1;User Story;Harbour intake form;3;Active;;HARBOUR',
    '2;User Story;Lumen dashboard;2;New;;LUMEN',
  ].join('\n');
  const devopsFile = () => new File([devopsCsv], 'extract.csv', { type: 'text/csv' });

  async function pick(file: File) {
    wrap(<PlansEmpty canEdit importSource={importSource} names={[]} />);
    await userEvent.upload(screen.getByLabelText('DevOps extract file'), file);
  }

  it('holds the DevOps zone and no plan-export zone', async () => {
    wrap(<ImportMenu importSource={importSource} names={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('DevOps extract file')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Plan export file')).toBeNull();
  });

  it('reads a chosen file and reviews it without storing', async () => {
    importSource.mockClear();
    await pick(devopsFile());
    const heading = await screen.findByRole('heading', { name: /^Review the .+ before storing$/ });
    expect(heading).toHaveFocus();
    expect(screen.getByText('extract.csv')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Store import' })).toBeEnabled();
    expect(importSource).not.toHaveBeenCalled();
  });

  it('marks a line that needs a look with a word, not only colour', async () => {
    await pick(devopsFile());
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
    await pick(devopsFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    expect(
      await screen.findByText(/DevOps extract imported from extract\.csv/),
    ).toBeInTheDocument();
    expect(importSource).toHaveBeenCalledTimes(1);
    expect(importSource).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'devops',
        sourceLabel: 'extract.csv',
        payload: expect.anything(),
      }),
    );
  });

  it('says a duplicate is already imported and now dated today', async () => {
    importSource.mockResolvedValueOnce('duplicate' as never);
    await pick(devopsFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    expect(await screen.findByText(/already imported with this content/)).toBeInTheDocument();
  });

  it('"Choose another file" returns to the picker and stores nothing', async () => {
    importSource.mockClear();
    await pick(devopsFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Choose another file' }));
    expect(screen.queryByRole('heading', { name: /^Review the .+ before storing$/ })).toBeNull();
    expect(screen.getByLabelText('DevOps extract file')).toBeEnabled();
    expect(importSource).not.toHaveBeenCalled();
  });

  it('keeps the review when storing fails, so it can be retried', async () => {
    importSource.mockRejectedValueOnce(new Error('boom'));
    await pick(devopsFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    expect(await screen.findByText(/could not be read|Try again/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /^Review the .+ before storing$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Store import' })).toBeEnabled();
  });

  it('explains a file that is not an extract and stays on the picker', async () => {
    importSource.mockClear();
    await pick(new File(['<html></html>'], 'nope.csv', { type: 'text/csv' }));
    expect(await screen.findByText(/not a DevOps extract/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Review the .+ before storing$/ })).toBeNull();
    expect(importSource).not.toHaveBeenCalled();
  });

  it('opens from the hero and holds the one zone', async () => {
    const model = fixtureModel({ items: [] });
    wrap(<PlansHero model={model} canEdit importSource={importSource} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByLabelText('DevOps extract file')).toBeInTheDocument();
    expect(screen.queryByLabelText('Plan export file')).toBeNull();
  });

  it('closes the dialog once the import is stored', async () => {
    importSource.mockClear();
    const model = fixtureModel({ items: [] });
    wrap(<PlansHero model={model} canEdit importSource={importSource} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await userEvent.upload(await screen.findByLabelText('DevOps extract file'), devopsFile());
    await userEvent.click(await screen.findByRole('button', { name: 'Store import' }));
    await waitFor(() => expect(screen.queryByLabelText('DevOps extract file')).toBeNull());
    expect(importSource).toHaveBeenCalledTimes(1);
  });
});

describe('the hero', () => {
  const over = (items = [story('s1', ['Lumen analytics'], 50)]) =>
    fixtureModel({ items, md: { l1: 10 } });

  it('names the over-quote project, in man-days, and offers no plan shortcut', () => {
    const m = over();
    expect(heroClaim(m)).toBe(
      "Lumen analytics's DevOps backlog is 40 man-\u2060days past its quotation.",
    );
    expect(heroLede(m)?.split(/(?<=\.)\s/).length).toBeLessThanOrEqual(2);
    wrap(<PlansHero model={m} canEdit importSource={importSource} />);
    expect(screen.queryByRole('button', { name: /Match .* unlinked/ })).toBeNull();
    const sources = screen.getByRole('region', { name: 'Plan sources' });
    expect(sources).toHaveTextContent(/DevOps.*16 Dec 2026/);
    expect(sources).not.toHaveTextContent(/Plans/);
  });

  it('is exactly one region in the live hero, holding the imports line and Import', () => {
    wrap(
      <PlansHero
        model={fixtureModel({ items: [story('s1', ['Harbour onboarding'], 5)] })}
        canEdit
        importSource={importSource}
      />,
    );
    const regions = screen.getAllByRole('region', { name: 'Plan sources' });
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveTextContent(/DevOps.*16 Dec 2026/);
    expect(within(regions[0]!).getByRole('button', { name: 'Import' })).toBeInTheDocument();
  });

  it('hides Import from a viewer but keeps the region', () => {
    wrap(
      <PlansHero model={fixtureModel({ items: [] })} canEdit={false} importSource={importSource} />,
    );
    const region = screen.getByRole('region', { name: 'Plan sources' });
    expect(within(region).queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });

  it('has three figures: burned, remaining and over quote', () => {
    const figs = heroFigures(over());
    expect(figs.map((f) => f.label)).toEqual(['Burned MD', 'Remaining MD', 'Over quote']);
    expect(figs[2]).toMatchObject({ value: '1 of 1', negative: true });
  });

  it('counts projects in the eyebrow and imports only DevOps', () => {
    const m = over();
    expect(heroEyebrow(m)).toMatch(/^1 project · DevOps /);
    expect(importLines(m).map((l) => l.key)).toEqual(['devops']);
    expect(importLines(fixtureModel({ items: [] }))[0]?.source).toBe('extract.csv');
    expect(importLines(fixtureModel({ items: null })).map((l) => l.date)).toEqual([null]);
  });

  it('asks for a DevOps extract when there is none, as the headline', () => {
    const none = fixtureModel({ items: null });
    expect(heroClaim(none)).toBe('The burn needs a DevOps extract.');
    expect(heroFigures(none)[0]?.value).toBe('—');
    expect(heroLede(none)).not.toMatch(/plan/i);
    wrap(<PlansHero model={none} canEdit importSource={importSource} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'The burn needs a DevOps extract.',
    );
  });

  it('says nothing matches when no quotation carries the work', () => {
    const m = fixtureModel({ items: [story('s1', ['No such project'], 5)] });
    expect(heroClaim(m)).toBe('No quotation matches the DevOps work yet.');
  });

  it('says every backlog fits when a project is read and none is over quote', () => {
    const fits = over([story('s1', ['Lumen analytics'], 5)]);
    expect(heroClaim(fits)).toBe("Every project's DevOps backlog fits its quotation.");
    expect(heroFigures(fits)[2]).toMatchObject({ value: '0 of 1', negative: false });
  });
});
