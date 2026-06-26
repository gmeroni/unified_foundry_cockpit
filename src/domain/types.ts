export type ID = string; // nanoid()
export type ResourceClass = 'Baseline' | 'Flex';
export type MonthKey = string; // 'YYYY-MM'
export type WeekKey = string; // ISO 'YYYY-Www' (e.g. '2026-W03')
export type QuarterKey = string; // canonical: anchor month 'YYYY-MM' of quarter's first month

export interface SkillProfile {
  id: ID;
  name: string; // 'Delivery Lead', 'Data Eng', ...
  premiumFlex: boolean; // true => flex rate = flexPremiumPerDay
  order: number; // display order, admin-sortable
}

export interface RateCard {
  baselinePerDay: number; // 835
  flexStandardPerDay: number; // 520
  flexPremiumPerDay: number; // 1120
  currency: string; // 'EUR'
}

export interface FiscalConfig {
  fyStartMonth: number; // 1..12 (e.g. 9 = September)
  fyLabelScheme: 'startYear' | 'endYear'; // Accenture FY ends in calendar year => 'endYear'
}

export interface BusinessDayOverride {
  monthKey: MonthKey; // 'YYYY-MM'
  businessDays: number; // overrides computed Mon–Fri count
}

export interface Resource {
  id: ID;
  name: string;
  skillProfileId: ID;
  resourceClass: ResourceClass;
  active: boolean; // soft-delete / off-boarded
}

export interface Allocation {
  // sparse: only stored cells exist
  resourceId: ID;
  weekKey: WeekKey;
  pct: number; // 0..100 integer
}

export interface SOW {
  id: ID;
  name: string; // 'SOW1'
  value?: number; // optional € (reference only)
  notes?: string;
}

export interface Project {
  id: ID;
  name: string;
  sowId?: ID;
  priced: boolean;
  startMonth: MonthKey;
  endMonth: MonthKey;
  notes?: string;
}

export interface DemandLine {
  // sparse
  id: ID;
  projectId: ID;
  skillProfileId: ID;
  monthKey: MonthKey;
  fte: number; // >= 0
  demandClass: ResourceClass; // pricing tag
}

export interface QuarterCommitment {
  quarterKey: QuarterKey;
  committed: number; // € (manual)
}

export interface AppState {
  schemaVersion: number; // current = 1
  skillProfiles: SkillProfile[];
  rateCard: RateCard;
  fiscalConfig: FiscalConfig;
  businessDayOverrides: BusinessDayOverride[];
  resources: Resource[];
  allocations: Allocation[];
  sows: SOW[];
  projects: Project[];
  demandLines: DemandLine[];
  quarterCommitments: QuarterCommitment[];
  meta: { appName: string; createdAt: string; updatedAt: string };
}
