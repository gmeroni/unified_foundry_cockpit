// The Rate column offers the WHOLE rate card, both eras at once.
//
// It used to offer Auto + the baseline + the project's OWN two flex rates,
// picked by `createdAt` against RATE_CUTOFF_ISO. So a pre-cutoff project could
// not be pinned to a post-cutoff rate at all — and on the live dataset that is
// 22 of 23 projects, against a card whose two eras differ.
//
// The two tests below are the whole claim: every distinct rate is offered, and
// the list is the SAME for a pre-cutoff and a post-cutoff project. The second
// one fails against the old code by construction — that is why it builds a
// post-cutoff project rather than reusing a seeded one (the seed has none).
//
// Figures come from db/seed.sql's card, which is invented and shares nothing
// with the live one; they are read off `rateConfig` here rather than pinned, so
// a re-scrubbed seed does not turn this red.

import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { formatMoney } from '@/lib/format';
import { RATE_CUTOFF_ISO } from '@/domain/rates';
import { ProjectEstimateGrid } from './ProjectEstimateGrid';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

/** The Rate select's options, in render order, as "label | title" pairs. */
function rateOptions(projectId: string): { label: string; title: string }[] {
  const project = s().data.projects.find((p) => p.id === projectId);
  expect(project).toBeTruthy();
  const { container } = render(
    <SelectedQuarterProvider>
      <ProjectEstimateGrid project={project!} />
    </SelectedQuarterProvider>,
  );
  const select = container.querySelector('.estimate-rate-cell select');
  expect(select).toBeTruthy();
  return [...select!.querySelectorAll('option')].map((o) => ({
    label: o.textContent?.trim() ?? '',
    title: o.getAttribute('title') ?? '',
  }));
}

describe('the Rate column offers the full rate card', () => {
  it('lists Auto and every distinct rate on the card, ascending', () => {
    const c = s().data.rateConfig;
    // The seeded card's five figures are distinct, so all five are offered.
    const expected = [
      c.newFlexSimpleRate,
      c.flexSimpleRate,
      c.baselineRate,
      c.newFlexPremiumRate,
      c.flexPremiumRate,
    ];
    expect([...expected].sort((a, b) => a - b)).toEqual(expected); // the card really is in this order

    const labels = rateOptions('prj-01').map((o) => o.label);
    expect(labels).toEqual([
      'Auto',
      `${formatMoney(c.newFlexSimpleRate)} simple`,
      `${formatMoney(c.flexSimpleRate)} simple`,
      `${formatMoney(c.baselineRate)} base`,
      `${formatMoney(c.newFlexPremiumRate)} prem`,
      `${formatMoney(c.flexPremiumRate)} prem`,
    ]);
  });

  it('names the era in the tooltip, since two options differ only by their figure', () => {
    const c = s().data.rateConfig;
    const byLabel = new Map(rateOptions('prj-01').map((o) => [o.label, o.title]));

    expect(byLabel.get(`${formatMoney(c.flexSimpleRate)} simple`)).toContain('LEGACY');
    expect(byLabel.get(`${formatMoney(c.newFlexSimpleRate)} simple`)).not.toContain('LEGACY');
    // The one mistake five options invite: the baseline FIGURE pinned flat is
    // not the baseline TIER, and the tooltip has to say so.
    expect(byLabel.get(`${formatMoney(c.baselineRate)} base`)).toContain(
      'not the same as being baseline-tier',
    );
  });

  it('offers the same list either side of the rate cutoff', () => {
    const seeded = s().data.projects.find((p) => p.id === 'prj-01');
    expect(seeded!.createdAt < RATE_CUTOFF_ISO).toBe(true);

    // `addProject` stamps `createdAt` from the clock, which is past the cutoff.
    const fresh = s().addProject('Post-cutoff');
    expect(fresh.createdAt >= RATE_CUTOFF_ISO).toBe(true);
    // The Rate column is per ROW, so an empty project renders none at all.
    s().addEstimateRow(fresh.id, 'Engineer', s().data.skillProfiles[0]!.id);

    expect(rateOptions(fresh.id).map((o) => o.label)).toEqual(
      rateOptions('prj-01').map((o) => o.label),
    );
  });
});
