// What the page offers to import with planning off (plansFeatures.ts): the DevOps
// extract and nothing else. The plan-export zone, its words and the plan line in
// the hero are gone; with planning on they are back. Invented data only.

import { render, screen, within } from '@testing-library/react';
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

describe('PlansEmpty with planning off', () => {
  it('offers only the DevOps drop zone and never mentions plans', () => {
    wrap(<PlansEmpty canEdit importSource={importSource} names={[]} planning={false} />);
    const region = screen.getByRole('region', { name: 'Plan sources' });
    expect(within(region).getByLabelText('DevOps extract file')).toBeInTheDocument();
    expect(within(region).queryByLabelText('Plan export file')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bplans?\b/i);
  });

  it('shows a viewer the DevOps explanation only', () => {
    wrap(<PlansEmpty canEdit={false} importSource={importSource} names={[]} planning={false} />);
    expect(screen.getByText('DevOps extract (.csv)')).toBeInTheDocument();
    expect(screen.queryByText(/Plan export/)).toBeNull();
    expect(screen.getByText(/An editor imports this file/)).toBeInTheDocument();
  });
});

describe('ImportMenu with planning off', () => {
  it('holds the DevOps zone and no plan-export zone', async () => {
    wrap(<ImportMenu importSource={importSource} names={[]} planning={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('DevOps extract file')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Plan export file')).toBeNull();
  });

  it('holds both zones with planning on', async () => {
    wrap(<ImportMenu importSource={importSource} names={[]} planning />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('DevOps extract file')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Plan export file')).toBeInTheDocument();
  });
});

describe('the hero with planning off', () => {
  const off = (items = [story('s1', ['Lumen analytics'], 50)]) =>
    fixtureModel({ planning: false, items, md: { l1: 10 } });

  it('names the over-quote project, in man-days, and offers no plan shortcut', () => {
    const m = off();
    expect(heroClaim(m)).toBe(
      "Lumen analytics's DevOps backlog is 40 man-\u2060days past its quotation.",
    );
    wrap(<PlansHero model={m} canEdit importSource={importSource} onViewChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Match .* unlinked/ })).toBeNull();
    const sources = screen.getByRole('region', { name: 'Plan sources' });
    expect(sources).toHaveTextContent(/DevOps.*16 Dec 2026/);
    expect(sources).not.toHaveTextContent(/Plans/);
  });

  it('has three figures: burned, remaining and over quote', () => {
    const figs = heroFigures(off());
    expect(figs.map((f) => f.label)).toEqual(['Burned MD', 'Remaining MD', 'Over quote']);
    expect(figs[2]).toMatchObject({ value: '1 of 1', negative: true });
  });

  it('counts projects, not plans, in the eyebrow and imports only DevOps', () => {
    const m = off();
    expect(heroEyebrow(m)).toMatch(/^1 project · DevOps /);
    expect(importLines(m).map((l) => l.key)).toEqual(['devops']);
  });

  it('says every backlog fits, and has a plan-free lede without an extract', () => {
    const fits = off([story('s1', ['Lumen analytics'], 5)]);
    expect(heroClaim(fits)).toBe("Every project's DevOps backlog fits its quotation.");
    expect(heroFigures(fits)[2]).toMatchObject({ value: '0 of 1', negative: false });
    const none = fixtureModel({ planning: false, items: null });
    expect(heroClaim(none)).toBe('The burn needs a DevOps extract.');
    expect(heroLede(none)).not.toMatch(/plan/i);
  });
});
