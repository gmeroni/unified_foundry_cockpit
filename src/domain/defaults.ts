import { newId } from '../lib/ids';
import type { AppState, SkillProfile } from './types';

export const CURRENT_SCHEMA_VERSION = 1;

/** Seed skill profiles. `premiumFlex` => Flex billed at the premium rate (1120). */
const PROFILE_SEED: ReadonlyArray<{ name: string; premiumFlex: boolean }> = [
  { name: 'Delivery Lead', premiumFlex: false },
  { name: 'Program Director', premiumFlex: false },
  { name: 'Change Manager', premiumFlex: true },
  { name: 'SME', premiumFlex: true },
  { name: 'Functional', premiumFlex: false },
  { name: 'Data Eng', premiumFlex: false },
  { name: 'Data Viz', premiumFlex: false },
  { name: 'Web App', premiumFlex: false },
  { name: 'Architect', premiumFlex: true },
];

export function seedSkillProfiles(): SkillProfile[] {
  return PROFILE_SEED.map((p, i) => ({
    id: newId(),
    name: p.name,
    premiumFlex: p.premiumFlex,
    order: i,
  }));
}

/** A fresh, empty engagement with seeded reference data. */
export function seedState(): AppState {
  const now = new Date().toISOString();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    skillProfiles: seedSkillProfiles(),
    rateCard: {
      baselinePerDay: 835,
      flexStandardPerDay: 520,
      flexPremiumPerDay: 1120,
      currency: 'EUR',
    },
    fiscalConfig: { fyStartMonth: 1, fyLabelScheme: 'endYear' },
    businessDayOverrides: [],
    resources: [],
    allocations: [],
    sows: [],
    projects: [],
    demandLines: [],
    quarterCommitments: [],
    meta: {
      appName: 'Resource & Budget Cockpit',
      createdAt: now,
      updatedAt: now,
    },
  };
}
