import type { RateCard, ResourceClass, SkillProfile } from '../domain/types';

/**
 * Resolve the day rate for a demand line.
 *
 * - `Baseline` always uses `rateCard.baselinePerDay`.
 * - `Flex` uses `rateCard.flexPremiumPerDay` when `profile.premiumFlex` is true,
 *   otherwise `rateCard.flexStandardPerDay`.
 */
export function resolveRatePerDay(
  demandClass: ResourceClass,
  profile: Pick<SkillProfile, 'premiumFlex'>,
  rateCard: RateCard,
): number {
  if (demandClass === 'Baseline') {
    return rateCard.baselinePerDay;
  }
  return profile.premiumFlex ? rateCard.flexPremiumPerDay : rateCard.flexStandardPerDay;
}
