import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useStore } from '../../state/store';
import {
  quarterActual,
  quarterFinancials,
  quarterKeyOf,
} from '../../engine';
import { formatMoney } from '../../lib/format';
import QuarterFinancials from './index';

/**
 * Seed two quarters off the seed state:
 *  - Q1 (2026-01): two projects (Alpha, Beta) with demand → actual > 0.
 *  - Q2 (2026-04): commitment only, no demand → actual 0.
 * Returns the resolved quarter keys + fiscal config for assertions.
 */
function seedTwoQuarters() {
  useStore.getState().resetToSeed();
  const data = useStore.getState().data;
  const cfg = data.fiscalConfig;
  const skillId = data.skillProfiles[0].id;

  const next = structuredClone(data);
  next.projects.push({
    id: 'proj-alpha',
    name: 'Alpha',
    priced: true,
    startMonth: '2026-01',
    endMonth: '2026-03',
  });
  next.projects.push({
    id: 'proj-beta',
    name: 'Beta',
    priced: true,
    startMonth: '2026-01',
    endMonth: '2026-03',
  });
  next.demandLines.push({
    id: 'dl-alpha',
    projectId: 'proj-alpha',
    skillProfileId: skillId,
    monthKey: '2026-01',
    fte: 2,
    demandClass: 'Baseline',
  });
  next.demandLines.push({
    id: 'dl-beta',
    projectId: 'proj-beta',
    skillProfileId: skillId,
    monthKey: '2026-02',
    fte: 1,
    demandClass: 'Baseline',
  });
  useStore.setState({ data: next });

  return { q1: quarterKeyOf('2026-01', cfg), q2: quarterKeyOf('2026-04', cfg), cfg };
}

function setCommitment(quarterKey: string, committed: number) {
  useStore.getState().setCommitment(quarterKey, committed);
}

/** The data table (not the carryover strip) for scoped row queries. */
function dataTable() {
  return screen.getByRole('table');
}

/** Find the body row for a quarter via its data-quarter attribute. */
function quarterRow(quarterKey: string): HTMLElement {
  const row = dataTable().querySelector<HTMLElement>(
    `tr[data-quarter="${quarterKey}"]`,
  );
  if (!row) throw new Error(`row for ${quarterKey} not found`);
  return row;
}

/** Text content of a named cell within a quarter row. */
function cellText(quarterKey: string, name: string): string {
  const cell = quarterRow(quarterKey).querySelector<HTMLElement>(
    `td[data-cell="${name}"]`,
  );
  if (!cell) throw new Error(`cell ${name} not found in ${quarterKey}`);
  return cell.textContent ?? '';
}

describe('QuarterFinancials view', () => {
  beforeEach(() => {
    useStore.getState().resetToSeed();
  });

  it('shows committed/actual/variance/carryOut consistent with the engine', () => {
    const { q1 } = seedTwoQuarters();
    setCommitment(q1, 1_000_000);

    const fin = quarterFinancials(useStore.getState().data).find(
      (f) => f.quarterKey === q1,
    )!;

    render(<QuarterFinancials />);

    // committed shows in the editable money cell (formatted while unfocused)
    expect(
      within(quarterRow(q1)).getByDisplayValue(formatMoney(fin.committed)),
    ).toBeInTheDocument();
    // actual (formatMoney) in its own cell
    expect(cellText(q1, 'actual')).toBe(formatMoney(fin.actual));
    // variance = committed - actual, present and consistent
    expect(fin.variance).toBe(fin.committed - fin.actual);
    expect(cellText(q1, 'variance')).toBe(formatMoney(fin.variance));
    // carryOut = carryIn + variance, present and consistent
    expect(fin.carryOut).toBe(fin.carryIn + fin.variance);
    expect(cellText(q1, 'carry-out')).toBe(formatMoney(fin.carryOut));
  });

  it('editing the committed MoneyCell calls setCommitment and updates variance/carry', async () => {
    const user = userEvent.setup();
    const { q1 } = seedTwoQuarters();
    setCommitment(q1, 1_000_000);
    render(<QuarterFinancials />);

    const input = within(quarterRow(q1)).getByRole('textbox');
    await user.click(input); // focus -> raw value
    await user.clear(input);
    await user.type(input, '2000000');
    await user.tab();

    // store mutated through setCommitment
    const commitment = useStore
      .getState()
      .data.quarterCommitments.find((c) => c.quarterKey === q1);
    expect(commitment?.committed).toBe(2_000_000);

    // recomputed variance reflected in the re-queried row
    const fin = quarterFinancials(useStore.getState().data).find(
      (f) => f.quarterKey === q1,
    )!;
    expect(cellText(q1, 'variance')).toBe(formatMoney(fin.variance));
  });

  it('renders debit styling/badge when actual > committed, credit when actual < committed', () => {
    const { q1, q2 } = seedTwoQuarters();
    const q1actual = quarterActual(q1, useStore.getState().data);
    // q1: commit below actual -> debit; q2: commit, no demand -> credit
    setCommitment(q1, Math.max(1, Math.floor(q1actual / 2)));
    setCommitment(q2, 500_000);

    render(<QuarterFinancials />);

    const q1cells = within(quarterRow(q1));
    expect(q1cells.getByText('Debit')).toBeInTheDocument();
    expect(quarterRow(q1).querySelector('.qf-num--debit')).toBeTruthy();

    const q2cells = within(quarterRow(q2));
    expect(q2cells.getByText('Credit')).toBeInTheDocument();
    expect(quarterRow(q2).querySelector('.qf-num--credit')).toBeTruthy();
  });

  it('expanding a quarter shows the per-project breakdown summing to the quarter actual', async () => {
    const user = userEvent.setup();
    const { q1 } = seedTwoQuarters();
    setCommitment(q1, 1_000_000);
    const q1actual = quarterActual(q1, useStore.getState().data);

    render(<QuarterFinancials />);
    await user.click(
      within(quarterRow(q1)).getByRole('button', { name: /expand/i }),
    );

    // breakdown drawer for this quarter
    const drawer = dataTable().querySelector<HTMLElement>(
      `tr[data-breakdown="${q1}"]`,
    )!;
    expect(drawer).toBeTruthy();
    const d = within(drawer);

    // both projects with demand listed by name
    expect(d.getByText('Alpha')).toBeInTheDocument();
    expect(d.getByText('Beta')).toBeInTheDocument();

    // breakdown total equals the quarter actual
    const totalRow = d.getByText('Total actual').closest('div')!;
    expect(
      within(totalRow).getByText(formatMoney(q1actual)),
    ).toBeInTheDocument();
  });

  it('empty state offers an add-commitment form that creates the first quarter', async () => {
    const user = userEvent.setup();
    // fresh seed: no quarters
    render(<QuarterFinancials />);
    expect(screen.getByText('No quarters yet')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Quarter month'), '2026-05');
    await user.type(screen.getByLabelText('Committed amount'), '750000');
    await user.click(screen.getByRole('button', { name: /add commitment/i }));

    const cfg = useStore.getState().data.fiscalConfig;
    const expectedQuarter = quarterKeyOf('2026-05', cfg);
    const commitment = useStore
      .getState()
      .data.quarterCommitments.find((c) => c.quarterKey === expectedQuarter);
    expect(commitment?.committed).toBe(750_000);
  });
});
