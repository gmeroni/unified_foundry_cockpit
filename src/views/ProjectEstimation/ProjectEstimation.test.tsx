import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import ProjectEstimation from './index';
import { useStore } from '../../state/store';
import { businessDaysInMonth, quarterKeyOf } from '../../engine';
import { formatMoney } from '../../lib/format';
import type { Project, SkillProfile } from '../../domain/types';

const get = () => useStore.getState();

function seedProject(over: Partial<Omit<Project, 'id'>> = {}) {
  return get().addProject({
    name: 'Apollo',
    priced: true,
    startMonth: '2026-03',
    endMonth: '2026-03',
    ...over,
  });
}

function profileByName(name: string): SkillProfile {
  const p = get().data.skillProfiles.find((s) => s.name === name);
  if (!p) throw new Error(`no profile ${name}`);
  return p;
}

beforeEach(() => {
  get().resetToSeed();
});

describe('ProjectEstimation', () => {
  it('shows the empty state when there are no projects', () => {
    render(<ProjectEstimation />);
    expect(screen.getByText(/no projects yet/i)).toBeInTheDocument();
    expect(screen.getByText(/projects & sow/i)).toBeInTheDocument();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('entering an FTE upserts a demand line and the cost reflects fte × businessDays × rate', async () => {
    const user = userEvent.setup();
    const project = seedProject(); // single month 2026-03, Flex default
    const lead = profileByName('Delivery Lead'); // premiumFlex = false

    render(<ProjectEstimation />);

    // Find the cell input for the Delivery Lead row.
    const input = leadRowInput(lead.id);
    await user.clear(input);
    await user.type(input, '2{enter}');

    // Store mutated.
    const lines = get().data.demandLines.filter((l) => l.projectId === project.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      skillProfileId: lead.id,
      monthKey: '2026-03',
      fte: 2,
      demandClass: 'Flex',
    });

    // 2 FTE × businessDays(2026-03) × flexStandard(520).
    const days = businessDaysInMonth('2026-03', get().data.businessDayOverrides);
    const expected = 2 * days * 520;
    expect(screen.getByTestId('m-total-2026-03')).toHaveTextContent(
      formatMoney(expected),
    );
    expect(screen.getByTestId('project-total')).toHaveTextContent(
      formatMoney(expected),
    );
  });

  it('toggling the row class re-prices existing cells', async () => {
    const user = userEvent.setup();
    seedProject();
    const lead = profileByName('Delivery Lead'); // non-premium

    render(<ProjectEstimation />);

    const input = leadRowInput(lead.id);
    await user.clear(input);
    await user.type(input, '1{enter}');

    const days = businessDaysInMonth('2026-03', get().data.businessDayOverrides);
    // Flex (standard) first.
    expect(screen.getByTestId('project-total')).toHaveTextContent(
      formatMoney(days * 520),
    );

    // Flip the whole row to Baseline.
    const baselineBtn = within(leadRow(lead.id)).getByRole('button', {
      name: 'Baseline',
    });
    await user.click(baselineBtn);

    expect(get().data.demandLines[0].demandClass).toBe('Baseline');
    expect(screen.getByTestId('project-total')).toHaveTextContent(
      formatMoney(days * 835),
    );
  });

  it('prices a premium-flex profile at the premium flex rate', async () => {
    const user = userEvent.setup();
    seedProject();
    const sme = profileByName('Change Manager'); // premiumFlex = true

    render(<ProjectEstimation />);

    const input = within(rowOf(sme.id)).getByRole('textbox');
    await user.clear(input);
    await user.type(input, '1{enter}');

    const days = businessDaysInMonth('2026-03', get().data.businessDayOverrides);
    // Default class is Flex; premium profile => flexPremiumPerDay (1120).
    expect(screen.getByTestId('project-total')).toHaveTextContent(
      formatMoney(days * 1120),
    );
  });

  it('spans two quarters with separate quarter groups and totals', async () => {
    const user = userEvent.setup();
    // 2026-03 (Q1) .. 2026-04 (Q2) under fyStartMonth=1.
    const project = seedProject({ startMonth: '2026-03', endMonth: '2026-04' });
    const lead = profileByName('Delivery Lead');

    render(<ProjectEstimation />);

    // Two quarter group headers in the grid.
    const groups = screen.getAllByRole('columnheader', { name: /Q[12]/ });
    expect(groups.length).toBeGreaterThanOrEqual(2);

    // Enter 1 FTE in each month.
    const inputs = within(rowOf(lead.id)).getAllByRole('textbox');
    expect(inputs).toHaveLength(2);
    await user.clear(inputs[0]);
    await user.type(inputs[0], '1{enter}');
    await user.clear(inputs[1]);
    await user.type(inputs[1], '1{enter}');

    const q1 = quarterKeyOf('2026-03', get().data.fiscalConfig);
    const q2 = quarterKeyOf('2026-04', get().data.fiscalConfig);
    expect(q1).not.toBe(q2);

    const days3 = businessDaysInMonth('2026-03', get().data.businessDayOverrides);
    const days4 = businessDaysInMonth('2026-04', get().data.businessDayOverrides);

    expect(screen.getByTestId(`q-total-${q1}`)).toHaveTextContent(
      formatMoney(days3 * 520),
    );
    expect(screen.getByTestId(`q-total-${q2}`)).toHaveTextContent(
      formatMoney(days4 * 520),
    );
    expect(screen.getByTestId('project-total')).toHaveTextContent(
      formatMoney(days3 * 520 + days4 * 520),
    );

    expect(project.id).toBeTruthy();
  });
});

// ── row helpers ──────────────────────────────────────────────────────────────

function rowOf(skillProfileId: string): HTMLElement {
  // Body cells carry data-row = rowKey (the profile id).
  const cell = document.querySelector<HTMLElement>(
    `[data-row="${skillProfileId}"]`,
  );
  if (!cell) throw new Error(`no row for ${skillProfileId}`);
  return cell.closest('tr') as HTMLElement;
}

function leadRow(skillProfileId: string): HTMLElement {
  return rowOf(skillProfileId);
}

function leadRowInput(skillProfileId: string): HTMLInputElement {
  return within(rowOf(skillProfileId)).getByRole('textbox') as HTMLInputElement;
}
