import { CURRENT_SCHEMA_VERSION, seedState } from './defaults';

describe('seedState', () => {
  it('seeds 9 skill profiles', () => {
    expect(seedState().skillProfiles).toHaveLength(9);
  });

  it('flags exactly 3 profiles as premium flex (SME, Change Manager, Architect)', () => {
    const premium = seedState()
      .skillProfiles.filter((p) => p.premiumFlex)
      .map((p) => p.name)
      .sort();
    expect(premium).toEqual(['Architect', 'Change Manager', 'SME']);
  });

  it('seeds the rate card at 835 / 520 / 1120 EUR', () => {
    const { rateCard } = seedState();
    expect(rateCard).toMatchObject({
      baselinePerDay: 835,
      flexStandardPerDay: 520,
      flexPremiumPerDay: 1120,
      currency: 'EUR',
    });
  });

  it('starts with the current schema version and empty data arrays', () => {
    const s = seedState();
    expect(s.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(s.resources).toEqual([]);
    expect(s.projects).toEqual([]);
    expect(s.demandLines).toEqual([]);
  });

  it('gives each profile a unique id and sequential order', () => {
    const ids = seedState().skillProfiles.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(seedState().skillProfiles.map((p) => p.order)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
  });
});
