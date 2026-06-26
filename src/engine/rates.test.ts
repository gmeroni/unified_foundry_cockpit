import type { RateCard, SkillProfile } from '../domain/types';
import { resolveRatePerDay } from './rates';

const rateCard: RateCard = {
  baselinePerDay: 835,
  flexStandardPerDay: 520,
  flexPremiumPerDay: 1120,
  currency: 'EUR',
};

const nonPremiumProfile: Pick<SkillProfile, 'premiumFlex'> = { premiumFlex: false };
const premiumProfile: Pick<SkillProfile, 'premiumFlex'> = { premiumFlex: true };

describe('resolveRatePerDay', () => {
  it('Baseline returns baselinePerDay regardless of premiumFlex', () => {
    expect(resolveRatePerDay('Baseline', nonPremiumProfile, rateCard)).toBe(835);
    expect(resolveRatePerDay('Baseline', premiumProfile, rateCard)).toBe(835);
  });

  it('Flex non-premium returns flexStandardPerDay (520)', () => {
    expect(resolveRatePerDay('Flex', nonPremiumProfile, rateCard)).toBe(520);
  });

  it('Flex premium returns flexPremiumPerDay (1120)', () => {
    expect(resolveRatePerDay('Flex', premiumProfile, rateCard)).toBe(1120);
  });

  it('Baseline 835, Flex standard 520, Flex premium 1120 all differ', () => {
    const baseline = resolveRatePerDay('Baseline', nonPremiumProfile, rateCard);
    const flexStd = resolveRatePerDay('Flex', nonPremiumProfile, rateCard);
    const flexPrem = resolveRatePerDay('Flex', premiumProfile, rateCard);
    expect(baseline).toBe(835);
    expect(flexStd).toBe(520);
    expect(flexPrem).toBe(1120);
    expect(new Set([baseline, flexStd, flexPrem]).size).toBe(3);
  });
});
