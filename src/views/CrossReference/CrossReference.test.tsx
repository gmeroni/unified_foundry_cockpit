import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useStore } from '../../state/store';
import {
  gapBySkillMonth,
  gapBySkillQuarter,
  isoWeeksOverlappingMonth,
  monthsInQuarter,
  quarterLabel,
} from '../../engine';
import { formatFte } from '../../lib/format';
import CrossReference from './index';
import { monthLabel } from './labels';

const Q1 = '2026-01'; // calendar Q1 anchor (seed fyStartMonth = 1)
const Q1_MONTHS = ['2026-01', '2026-02', '2026-03'];

/**
 * Seed a deterministic gap across all three months of Q1 so the
 * business-day-weighted quarter average is also clean:
 *  - skill[0]: 1.0 FTE supply (resource @100% every week of Q1), 2.0 demand
 *    => deficit of -1.0 every month and at quarter level.
 *  - skill[1]: 1.0 FTE supply, no demand => surplus of +1.0.
 * Allocating 100% to *every* ISO week overlapping a month yields exactly
 * pct/100 = 1.0 FTE for that month (business-day weights sum to the month);
 * filling all three months makes the quarter average exactly 1.0 too.
 */
function seedKnownGap() {
  const s = useStore.getState();
  const skills = s.data.skillProfiles;
  const deficitSkill = skills[0];
  const surplusSkill = skills[1];

  const rDef = s.addResource({
    name: 'Dee',
    skillProfileId: deficitSkill.id,
    resourceClass: 'Baseline',
    active: true,
  });
  const rSur = s.addResource({
    name: 'Sue',
    skillProfileId: surplusSkill.id,
    resourceClass: 'Baseline',
    active: true,
  });

  for (const month of Q1_MONTHS) {
    for (const { weekKey } of isoWeeksOverlappingMonth(month)) {
      s.setAllocation(rDef.id, weekKey, 100);
      s.setAllocation(rSur.id, weekKey, 100);
    }
  }

  const project = s.addProject({
    name: 'Proj',
    priced: true,
    startMonth: '2026-01',
    endMonth: '2026-03',
  });
  for (const month of Q1_MONTHS) {
    s.upsertDemandLine({
      projectId: project.id,
      skillProfileId: deficitSkill.id,
      monthKey: month,
      fte: 2,
      demandClass: 'Baseline',
    });
  }

  return { deficitSkill, surplusSkill };
}

describe('CrossReference view', () => {
  beforeEach(() => {
    useStore.getState().resetToSeed();
  });

  it('shows the empty state when there is no supply and no demand', () => {
    render(<CrossReference />);
    expect(screen.getByText(/fills in once you staff resources/i)).toBeInTheDocument();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it("renders each cell's gap equal to the engine's gap (quarter view)", () => {
    const { deficitSkill } = seedKnownGap();
    render(<CrossReference />);

    const cells = gapBySkillQuarter(useStore.getState().data);
    const expected = cells.find(
      (c) => c.skillProfileId === deficitSkill.id && c.periodKey === Q1,
    )!;
    expect(expected.gap).toBeCloseTo(-1, 5);

    // Locate the deficit skill's row, then its Q1 cell by header order.
    const row = screen.getByRole('row', { name: new RegExp(deficitSkill.name) });
    const gridcells = within(row).getAllByRole('gridcell');
    const q1Cell = gridcells[0]; // Q1 is the first/earliest period column
    const expectedText = formatFte(expected.gap); // negative => '-1.00'
    expect(q1Cell.textContent).toContain(expectedText);
    // supply / demand line also rendered
    expect(q1Cell.textContent).toContain(
      `${formatFte(expected.supplyFTE)} / ${formatFte(expected.demandFTE)}`,
    );
  });

  it('tints a deficit cell deficit and a surplus cell surplus', () => {
    const { deficitSkill, surplusSkill } = seedKnownGap();
    const { container } = render(<CrossReference />);

    const deficitRow = screen.getByRole('row', {
      name: new RegExp(deficitSkill.name),
    });
    const surplusRow = screen.getByRole('row', {
      name: new RegExp(surplusSkill.name),
    });

    const deficitCellEl = within(deficitRow)
      .getAllByRole('gridcell')[0]
      .querySelector('.cr-cell');
    const surplusCellEl = within(surplusRow)
      .getAllByRole('gridcell')[0]
      .querySelector('.cr-cell');

    expect(deficitCellEl).toHaveClass('cr-cell--deficit');
    expect(surplusCellEl).toHaveClass('cr-cell--surplus');

    // sanity: at least one of each tone exists in the grid
    expect(container.querySelectorAll('.cr-cell--deficit').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.cr-cell--surplus').length).toBeGreaterThan(0);
  });

  it('the month/quarter toggle switches the column set', async () => {
    seedKnownGap();
    const user = userEvent.setup();
    render(<CrossReference />);

    const data = useStore.getState().data;

    // Default = quarter: the quarter label header is present.
    const qLabel = quarterLabel(Q1, data.fiscalConfig);
    expect(screen.getByRole('columnheader', { name: qLabel })).toBeInTheDocument();

    // The Jan month header should NOT be present yet.
    const janLabel = monthLabel('2026-01');
    expect(
      screen.queryByRole('columnheader', { name: janLabel }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Month' }));

    // Now month columns appear (one per horizon month of the quarter).
    const months = monthsInQuarter(Q1, data.fiscalConfig);
    for (const m of months) {
      expect(
        screen.getByRole('columnheader', { name: monthLabel(m) }),
      ).toBeInTheDocument();
    }
    // Quarter header gone.
    expect(
      screen.queryByRole('columnheader', { name: qLabel }),
    ).not.toBeInTheDocument();

    // The month hook is the source of truth for that view.
    const monthCells = gapBySkillMonth(data);
    expect(monthCells.length).toBeGreaterThan(0);
  });

  it('surfaces the largest deficit and surplus as callouts', () => {
    const { deficitSkill, surplusSkill } = seedKnownGap();
    render(<CrossReference />);

    const data = useStore.getState().data;
    const qLabel = quarterLabel(Q1, data.fiscalConfig);

    const callouts = screen.getByLabelText('Largest gaps');
    expect(
      within(callouts).getByText(
        `Need +1.00 ${deficitSkill.name} — ${qLabel}`,
      ),
    ).toBeInTheDocument();
    expect(
      within(callouts).getByText(
        `−1.00 ${surplusSkill.name} surplus — ${qLabel}`,
      ),
    ).toBeInTheDocument();
  });
});
