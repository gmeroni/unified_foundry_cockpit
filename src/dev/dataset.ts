import { seedState } from '../domain/defaults';
import { quarterKeyOf, weeksInQuarter } from '../engine';
import { newId } from '../lib/ids';
import type {
  Allocation,
  AppState,
  DemandLine,
  MonthKey,
  Project,
  Resource,
  SOW,
} from '../domain/types';
import { WO04_ROLES, WO04_ROSTER } from './wo04';

/**
 * Unified role set: the WO.04 supply roles + 'Architect' (new on the demand
 * sheet). Supply and demand both reference these, so the Cross-Reference
 * reconciles. SAP is the only premium-flex role (1120/day); the rest bill the
 * standard flex rate (520) when a demand line is Flex.
 */
const UNIFIED_ROLES = [...WO04_ROLES, 'Architect'];

/** Demand-sheet role names → unified role names. */
const ROLE_MAP: Record<string, string> = {
  'Program Director': 'Program Director',
  'Change Manager': 'Change Manager & A-PMO',
  'SAP Specialist': 'SAP - Onshore',
  'Delivery Lead': 'Delivery Lead',
  'Functional Analyst': 'Functional Consultants',
  'Functional Consultants': 'Functional Consultants',
  'Data Visualization Experts': 'Data Visualization Experts',
  'Data Engineers': 'Data Engineers',
  'Web Developer': 'Web App Developers',
  Architect: 'Architect',
};

interface DemandRow {
  role: string;
  months: [number, number, number]; // [Jul, Aug, Sep] FTE
}
interface DemandProject {
  project: string;
  sow: string | null; // SOW name, or null (Descoped / New)
  priced: boolean;
  notes?: string;
  rows: DemandRow[];
}

/**
 * The WO.05/WO.06 project demand for Q3 (Jul–Sep 2026), transcribed from the
 * team-estimation sheet. Zero-FTE rows are omitted (sparse). All lines are Flex
 * ('Lift'); the app prices them from its rate card, so € will differ from the
 * sheet's per-role rates (833 / 450) — captured as a known limitation.
 */
const DEMAND: DemandProject[] = [
  {
    project: 'RC Roles',
    sow: 'WO06',
    priced: true,
    rows: [
      { role: 'Program Director', months: [1, 0.7, 1] },
      { role: 'Change Manager', months: [1, 0.7, 1] },
      { role: 'SAP Specialist', months: [1, 1, 1] },
    ],
  },
  {
    project: 'Warehouse Design',
    sow: 'WO06',
    priced: true,
    rows: [
      { role: 'Delivery Lead', months: [0.05, 0.05, 0.05] },
      { role: 'Functional Analyst', months: [0.5, 1, 1] },
    ],
  },
  {
    project: 'Upload Hub',
    sow: 'WO06',
    priced: true,
    rows: [{ role: 'Web Developer', months: [1, 0, 0] }],
  },
  {
    project: 'Aurora R5 Scaling',
    sow: 'WO06',
    priced: true,
    rows: [
      { role: 'Delivery Lead', months: [0.15, 0.15, 0.15] },
      { role: 'Functional Analyst', months: [0.5, 0.5, 0.5] },
      { role: 'Data Engineers', months: [1, 1, 1] },
    ],
  },
  {
    project: 'EOS Value Dashboard',
    sow: 'WO06',
    priced: true,
    rows: [
      { role: 'Delivery Lead', months: [0.05, 0.05, 0.05] },
      { role: 'Functional Consultants', months: [0.5, 0.5, 0.5] },
      { role: 'Data Visualization Experts', months: [0, 1, 1] },
      { role: 'Architect', months: [0.3, 0.3, 0.3] },
      { role: 'Data Engineers', months: [0.5, 0.5, 0.5] },
    ],
  },
  {
    project: 'Aurora Clinical Alliance',
    sow: null,
    priced: false,
    notes: 'Descoped',
    rows: [
      { role: 'Delivery Lead', months: [0.15, 0.15, 0.15] },
      { role: 'Functional Analyst', months: [1, 1, 1] },
      { role: 'Data Engineers', months: [0.5, 0.5, 0.5] },
    ],
  },
  {
    project: 'CEE Portfolio',
    sow: null,
    priced: false,
    notes: 'New — not yet priced',
    rows: [
      { role: 'Delivery Lead', months: [0.1, 0.1, 0.1] },
      { role: 'Data Visualization Experts', months: [1.2, 1.5, 0.7] },
    ],
  },
  {
    project: 'Gateway - Data Visualization',
    sow: 'WO05',
    priced: true,
    rows: [
      { role: 'Delivery Lead', months: [0.15, 0.15, 0.15] },
      { role: 'Functional Analyst', months: [1, 1, 1] },
      { role: 'Data Visualization Experts', months: [2, 1, 2] },
      { role: 'Data Engineers', months: [2, 1.8, 2] },
    ],
  },
];

/**
 * The full Q3 cockpit: WO.04 supply roster + WO.05/06 project demand, on one
 * unified role set. Replaces current state on load. Money is card-priced.
 */
export function buildQ3CockpitState(): AppState {
  const base = seedState();
  const cfg = base.fiscalConfig; // Jan-start FY -> Q3 = Jul/Aug/Sep
  const months: MonthKey[] = ['2026-07', '2026-08', '2026-09'];
  const monthIndex: Record<string, 0 | 1 | 2> = { '2026-07': 0, '2026-08': 1, '2026-09': 2 };

  const skillProfiles = UNIFIED_ROLES.map((name, i) => ({
    id: newId(),
    name,
    premiumFlex: name === 'SAP - Onshore',
    order: i,
  }));
  const pid = (name: string) => skillProfiles.find((p) => p.name === name)!.id;

  // Supply: WO.04 roster (weekly %).
  const resources: Resource[] = WO04_ROSTER.map((s) => ({
    id: newId(),
    name: s.name,
    skillProfileId: pid(s.role),
    resourceClass: s.cls,
    active: true,
  }));
  const weeks = weeksInQuarter(quarterKeyOf('2026-07', cfg), cfg);
  const allocations: Allocation[] = [];
  resources.forEach((r, i) => {
    const m = WO04_ROSTER[i].months;
    for (const w of weeks) {
      const pct = m[monthIndex[w.monthKey]];
      if (pct > 0) allocations.push({ resourceId: r.id, weekKey: w.weekKey, pct });
    }
  });

  // SOWs referenced by the demand.
  const sows: SOW[] = ['WO05', 'WO06'].map((name) => ({ id: newId(), name }));
  const sid = (name: string) => sows.find((s) => s.name === name)!.id;

  // Demand: projects + monthly FTE lines (all Flex).
  const projects: Project[] = [];
  const demandLines: DemandLine[] = [];
  for (const d of DEMAND) {
    const project: Project = {
      id: newId(),
      name: d.project,
      priced: d.priced,
      startMonth: '2026-07',
      endMonth: '2026-09',
      ...(d.sow ? { sowId: sid(d.sow) } : {}),
      ...(d.notes ? { notes: d.notes } : {}),
    };
    projects.push(project);
    for (const row of d.rows) {
      const skillProfileId = pid(ROLE_MAP[row.role]);
      row.months.forEach((fte, idx) => {
        if (fte > 0) {
          demandLines.push({
            id: newId(),
            projectId: project.id,
            skillProfileId,
            monthKey: months[idx],
            fte,
            demandClass: 'Flex',
          });
        }
      });
    }
  }

  return {
    ...base,
    skillProfiles,
    resources,
    allocations,
    sows,
    projects,
    demandLines,
    meta: { ...base.meta, updatedAt: new Date().toISOString() },
  };
}
