import { seedState } from '../domain/defaults';
import { quarterKeyOf, weeksInQuarter } from '../engine';
import { newId } from '../lib/ids';
import type { Allocation, AppState, Resource, ResourceClass } from '../domain/types';

/** One planned resource: which role, Baseline/Flex, and its Jul/Aug/Sep %. */
interface RosterSpec {
  name: string;
  role: string;
  cls: ResourceClass;
  months: [number, number, number]; // [Jul, Aug, Sep] allocation %
}

/** Roles exactly as they appear on the WO.04 team table. */
export const WO04_ROLES = [
  'Delivery Lead',
  'Change Manager & A-PMO',
  'Program Director',
  'Functional Consultants',
  'Data Visualization Experts',
  'UI/UX',
  'Data Engineers',
  'Web App Developers',
  'SAP - Onshore',
] as const;

/**
 * Named resources derived from the WO.04 monthly FTE table. People per role are
 * sized to the peak monthly FTE; a fractional FTE becomes a part-time person.
 * Base FTEs → Baseline class, Lift FTEs → Flex class. The Jul/Aug/Sep % columns
 * reproduce the monthly Forecast (Data Eng ramps 2→4→4; Web App 0→1→1).
 */
export const WO04_ROSTER: RosterSpec[] = [
  { name: 'Delivery Lead', role: 'Delivery Lead', cls: 'Baseline', months: [100, 100, 100] },
  { name: 'Change Manager & A-PMO', role: 'Change Manager & A-PMO', cls: 'Baseline', months: [100, 100, 100] },
  { name: 'Program Director', role: 'Program Director', cls: 'Baseline', months: [100, 100, 100] },
  { name: 'Functional Consultant 1', role: 'Functional Consultants', cls: 'Baseline', months: [100, 100, 100] },
  { name: 'Functional Consultant 2', role: 'Functional Consultants', cls: 'Flex', months: [100, 100, 100] },
  { name: 'Data Viz Expert 1', role: 'Data Visualization Experts', cls: 'Baseline', months: [100, 100, 100] },
  { name: 'Data Viz Expert 2', role: 'Data Visualization Experts', cls: 'Flex', months: [100, 100, 100] },
  { name: 'Data Viz Expert 3', role: 'Data Visualization Experts', cls: 'Flex', months: [50, 50, 50] },
  { name: 'Data Engineer 1', role: 'Data Engineers', cls: 'Baseline', months: [100, 100, 100] },
  { name: 'Data Engineer 2', role: 'Data Engineers', cls: 'Flex', months: [100, 100, 100] },
  { name: 'Data Engineer 3', role: 'Data Engineers', cls: 'Flex', months: [0, 100, 100] },
  { name: 'Data Engineer 4', role: 'Data Engineers', cls: 'Flex', months: [0, 100, 100] },
  { name: 'Web App Developer 1', role: 'Web App Developers', cls: 'Flex', months: [0, 100, 100] },
  { name: 'SAP Onshore 1', role: 'SAP - Onshore', cls: 'Flex', months: [100, 100, 100] },
];

/**
 * A complete AppState whose Team Management roster reflects the WO.04 Q3 table
 * (Jul–Sep 2026). Skill profiles are replaced with the WO.04 role taxonomy;
 * rate card and fiscal config are kept from the seed. Store-free and import-ready.
 */
export function buildWO04Q3State(): AppState {
  const base = seedState();
  const cfg = base.fiscalConfig; // Jan-start FY -> Q3 = Jul/Aug/Sep

  const skillProfiles = WO04_ROLES.map((name, i) => ({
    id: newId(),
    name,
    premiumFlex: false,
    order: i,
  }));
  const roleId = (name: string) => skillProfiles.find((p) => p.name === name)!.id;

  const resources: Resource[] = WO04_ROSTER.map((s) => ({
    id: newId(),
    name: s.name,
    skillProfileId: roleId(s.role),
    resourceClass: s.cls,
    active: true,
  }));

  const q3 = quarterKeyOf('2026-07', cfg); // '2026-07'
  const weeks = weeksInQuarter(q3, cfg); // [{ weekKey, monthKey }]
  const monthIndex: Record<string, 0 | 1 | 2> = {
    '2026-07': 0,
    '2026-08': 1,
    '2026-09': 2,
  };

  const allocations: Allocation[] = [];
  resources.forEach((r, i) => {
    const months = WO04_ROSTER[i].months;
    for (const w of weeks) {
      const pct = months[monthIndex[w.monthKey]];
      if (pct > 0) allocations.push({ resourceId: r.id, weekKey: w.weekKey, pct });
    }
  });

  return {
    ...base,
    skillProfiles,
    resources,
    allocations,
    meta: { ...base.meta, updatedAt: new Date().toISOString() },
  };
}
