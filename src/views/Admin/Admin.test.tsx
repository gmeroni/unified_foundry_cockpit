import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import Admin from './index';
import { useStore } from '../../state/store';
import { demandLineCost } from '../../engine';
import type { SkillProfile } from '../../domain/types';

const state = () => useStore.getState().data;

// jsdom's File does not implement Blob.text(); importJsonFile relies on it.
// Polyfill against the real bytes so the import path runs end to end.
beforeAll(() => {
  if (typeof File.prototype.text !== 'function') {
    File.prototype.text = function (this: File) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
});

beforeEach(() => {
  useStore.getState().resetToSeed();
});

function findProfile(name: string): SkillProfile {
  const p = state().skillProfiles.find((sp) => sp.name === name);
  if (!p) throw new Error(`seed profile ${name} not found`);
  return p;
}

describe('Admin — skill profiles', () => {
  it("toggling a profile's premiumFlex updates the store and re-prices Flex demand", async () => {
    const user = userEvent.setup();

    // Seed a Flex demand line on a standard-flex profile, capture its cost.
    const functional = findProfile('Functional'); // premiumFlex: false in seed
    const project = useStore.getState().addProject({
      name: 'P1',
      priced: true,
      startMonth: '2026-03',
      endMonth: '2026-03',
    });
    useStore.getState().upsertDemandLine({
      projectId: project.id,
      skillProfileId: functional.id,
      monthKey: '2026-03',
      fte: 1,
      demandClass: 'Flex',
    });

    const costStandard = (() => {
      const s = state();
      const line = s.demandLines[0];
      const profile = s.skillProfiles.find((p) => p.id === line.skillProfileId)!;
      return demandLineCost(line, profile, s.rateCard, s.businessDayOverrides);
    })();

    render(<Admin />);

    const toggle = screen.getByRole('checkbox', { name: /premium flex for functional/i });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);

    expect(findProfile('Functional').premiumFlex).toBe(true);

    // Re-price the same line through the engine: premium > standard.
    const costPremium = (() => {
      const s = state();
      const line = s.demandLines[0];
      const profile = s.skillProfiles.find((p) => p.id === line.skillProfileId)!;
      return demandLineCost(line, profile, s.rateCard, s.businessDayOverrides);
    })();
    expect(costPremium).toBeGreaterThan(costStandard);
  });

  it('blocks removing a referenced profile and shows the usage message; removes an unused one', async () => {
    const user = userEvent.setup();

    // Reference 'SME' from a resource so removal is blocked.
    const sme = findProfile('SME');
    useStore.getState().addResource({
      name: 'Alice',
      skillProfileId: sme.id,
      resourceClass: 'Flex',
      active: true,
    });

    render(<Admin />);

    const before = state().skillProfiles.length;
    await user.click(screen.getByRole('button', { name: /remove sme/i }));

    // Still present + usage toast visible.
    expect(state().skillProfiles.some((p) => p.id === sme.id)).toBe(true);
    expect(state().skillProfiles.length).toBe(before);
    expect(
      await screen.findByText(/used by 1 resources and 0 demand lines; reassign first/i),
    ).toBeInTheDocument();

    // An unused profile removes cleanly.
    const webApp = findProfile('Web App');
    await user.click(screen.getByRole('button', { name: /remove web app/i }));
    expect(state().skillProfiles.some((p) => p.id === webApp.id)).toBe(false);
    expect(state().skillProfiles.length).toBe(before - 1);
  });

  it('reorders a profile up via the move control', async () => {
    const user = userEvent.setup();
    render(<Admin />);

    const ordered = [...state().skillProfiles].sort((a, b) => a.order - b.order);
    const second = ordered[1];

    await user.click(screen.getByRole('button', { name: new RegExp(`move ${second.name} up`, 'i') }));

    const after = [...state().skillProfiles].sort((a, b) => a.order - b.order);
    expect(after[0].id).toBe(second.id);
  });
});

describe('Admin — rate card', () => {
  it('editing a rate card field updates data.rateCard', async () => {
    render(<Admin />);

    const input = screen.getByRole('spinbutton', { name: /baseline per day/i });
    // fireEvent.change is RTL's recommended path for number inputs: it sets the
    // final value in one shot (valueAsNumber resolves cleanly), avoiding the
    // NaN-on-empty intermediate states that user.type produces mid-edit.
    fireEvent.change(input, { target: { value: '900' } });

    expect(state().rateCard.baselinePerDay).toBe(900);
  });

  it('editing the currency updates data.rateCard.currency', async () => {
    const user = userEvent.setup();
    render(<Admin />);

    const input = screen.getByRole('textbox', { name: /currency code/i });
    await user.clear(input);
    await user.type(input, 'usd');

    expect(state().rateCard.currency).toBe('USD');
  });
});

describe('Admin — fiscal config', () => {
  it('changing fyStartMonth updates fiscalConfig and the re-bucketing warning is visible', async () => {
    const user = userEvent.setup();
    render(<Admin />);

    expect(screen.getByText(/re-buckets quarters/i)).toBeInTheDocument();

    const select = screen.getByRole('combobox', { name: /fiscal year start month/i });
    await user.selectOptions(select, '9');

    expect(state().fiscalConfig.fyStartMonth).toBe(9);
    expect(screen.getByText(/re-buckets quarters/i)).toBeInTheDocument();
  });
});

describe('Admin — business-day overrides', () => {
  it('adding then removing an override updates data.businessDayOverrides', async () => {
    const user = userEvent.setup();
    render(<Admin />);

    const monthInput = screen.getByLabelText(/override month/i);
    const daysInput = screen.getByRole('spinbutton', { name: /override business days/i });

    await user.clear(monthInput);
    await user.type(monthInput, '2026-04');
    await user.clear(daysInput);
    await user.type(daysInput, '18');
    await user.click(screen.getByRole('button', { name: /add override/i }));

    expect(state().businessDayOverrides).toContainEqual({ monthKey: '2026-04', businessDays: 18 });

    await user.click(screen.getByRole('button', { name: /remove override for 2026-04/i }));
    expect(state().businessDayOverrides.some((o) => o.monthKey === '2026-04')).toBe(false);
  });
});

describe('Admin — data import', () => {
  it('import of an invalid JSON shape shows an error and does not change state', async () => {
    const user = userEvent.setup();
    render(<Admin />);

    const snapshot = JSON.stringify(state());

    const bad = new File(['{"not":"a valid app state"}'], 'bad.json', {
      type: 'application/json',
    });
    const input = screen.getByTestId('admin-import-input') as HTMLInputElement;
    await user.upload(input, bad);

    // An error region appears and the state is byte-for-byte unchanged.
    const heading = await screen.findByText(/import rejected — state unchanged/i);
    const errorRegion = heading.closest('[role="alert"]') as HTMLElement;
    expect(errorRegion).not.toBeNull();
    expect(within(errorRegion).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(JSON.stringify(state())).toBe(snapshot);
  });

  it('import of malformed (non-JSON) text shows an error', async () => {
    const user = userEvent.setup();
    render(<Admin />);

    const bad = new File(['this is not json'], 'bad.json', { type: 'application/json' });
    const input = screen.getByTestId('admin-import-input') as HTMLInputElement;
    await user.upload(input, bad);

    expect(await screen.findByText(/not valid json/i)).toBeInTheDocument();
  });
});
