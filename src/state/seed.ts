// Deterministic starting state for the Q3.26 cockpit, transcribed from the source
// sheet as compact literal tables so it reads like the spreadsheet it came from.
// Every id is freshly minted with newId(); role labels resolve to skills via ROLE_SKILL.

import type {
  Allocation,
  AppState,
  Area,
  BusinessDayOverride,
  Estimate,
  EstimateRow,
  FundingSource,
  ID,
  Project,
  RateConfig,
  Resource,
  SkillProfile,
  Sow,
  WeekIndex,
} from '../domain/types';
import { APP_NAME, Q3_26, WEEKS_PER_MONTH } from '../domain/period';
import { weekKey } from '../engine/index';
import { newId } from '../lib/ids';

// ---------------------------------------------------------------------------
// Role label -> skill profile mapping. Several sheet labels collapse onto one
// skill (e.g. 'Functional Analyst' and 'Functional Consultants' -> 'Functional').
// ---------------------------------------------------------------------------
export const ROLE_SKILL: Record<string, string> = {
  'Program Director': 'Program Director',
  'Change Manager': 'Change Manager',
  SME: 'SME',
  'Delivery Lead': 'Delivery Lead',
  'Functional Analyst': 'Functional',
  'Functional Consultants': 'Functional',
  'Data Visualization Experts': 'Data Viz',
  'Data Engineers': 'Data Eng',
  'Web Developer': 'Web App',
};

/** Role-label options for the Demand view's "add role" control (insertion order). */
export const ROLE_LABELS: string[] = Object.keys(ROLE_SKILL);

// ---------------------------------------------------------------------------
// Compact source tables
// ---------------------------------------------------------------------------

/** [name, premiumFlex] in display order (order 0..8). */
const SKILL_TABLE: ReadonlyArray<readonly [string, boolean]> = [
  ['Delivery Lead', false],
  ['Program Director', false],
  ['Change Manager', true],
  ['SME', true],
  ['Functional', false],
  ['Data Eng', false],
  ['Data Viz', false],
  ['Web App', false],
  ['Architect', true],
];

const twelve = (n: number): number[] => Array<number>(12).fill(n);

/** [area, name, skillName, 12 weekly FTE = Jul W1-4, Aug W1-4, Sep W1-4]. */
const RESOURCE_TABLE: ReadonlyArray<readonly [Area, string, string, readonly number[]]> = [
  ['Governance', 'gianmarco.meroni', 'Delivery Lead', [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]],
  ['Governance', 'jacopo.beltramo', 'Program Director', twelve(1)],
  ['Governance', 'lodovida.di.battista', 'Change Manager', twelve(1)],
  ['Execution', 'davide.minneci', 'SME', twelve(1)],
  ['Execution', 'enrica.porcari', 'Functional', twelve(1)],
  ['Execution', 'venkataramana.teegapuram', 'Data Eng', [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]],
  ['Execution', 'francesco.nasello', 'Functional', twelve(1)],
  ['Execution', 'raghav.b.singh', 'Data Eng', twelve(1)],
  ['Execution', 'abharna.balakrishnan', 'Data Eng', twelve(1)],
  ['Execution', 'umberto.di.canito', 'Data Viz', twelve(1)],
  ['Execution', 'francesco.mariniello', 'Data Viz', twelve(0.5)],
  ['Execution', 'abdul', 'Web App', twelve(1)],
];

interface ProjectSeed {
  name: string;
  /** Short free-text scope note, shown in the card's description popup. */
  description: string;
  /** quarterKey -> sowCode. A quarter present = CONTRACTED to that WO; absent = pipeline. */
  woByQuarter: Record<string, string>;
  descoped: boolean;
  fundingSource: FundingSource;
  /** [roleLabel, [Jul, Aug, Sep]] — order preserved; zero-FTE rows kept as empty rows. */
  rows: ReadonlyArray<readonly [string, readonly [number, number, number]]>;
}

const PROJECT_TABLE: ReadonlyArray<ProjectSeed> = [
  {
    name: 'RC Roles',
    description:
      'Core Royal Canin governance roles — Program Director, Change Manager and SME steering the Unified Foundry program.',
    woByQuarter: { 'Q3.26': 'WO06' },
    descoped: false,
    fundingSource: 'EOS Core',
    rows: [
      ['Program Director', [1, 0.7, 1]],
      ['Change Manager', [1, 0.7, 1]],
      ['SME', [1, 1, 1]],
    ],
  },
  {
    name: 'Warehouse Design',
    description:
      'Functional and data design of the warehouse reporting layer, ahead of the build workstream.',
    woByQuarter: { 'Q3.26': 'WO06' },
    descoped: false,
    fundingSource: 'EOS Core',
    rows: [
      ['Delivery Lead', [0.05, 0.05, 0.05]],
      ['Functional Analyst', [0.5, 1, 1]],
      ['Data Visualization Experts', [0, 0, 0]],
      ['Data Engineers', [0, 0, 0]],
    ],
  },
  {
    name: 'Upload Hub',
    description:
      'Web front-end for the data upload hub, letting business users load and validate source files.',
    woByQuarter: { 'Q3.26': 'WO06' },
    descoped: false,
    fundingSource: 'EOS Core',
    rows: [
      ['Delivery Lead', [0, 0, 0]],
      ['Web Developer', [1, 0, 0]],
    ],
  },
  {
    name: 'Aurora R5 Scaling',
    description:
      'Scaling the Aurora platform to Release 5 with added data-engineering and functional capacity.',
    woByQuarter: { 'Q3.26': 'WO06' },
    descoped: false,
    fundingSource: 'EOS Core',
    rows: [
      ['Delivery Lead', [0.15, 0.15, 0.15]],
      ['Functional Analyst', [0.5, 0.5, 0.5]],
      ['Data Visualization Experts', [0, 0, 0]],
      ['Data Engineers', [1, 1, 1]],
    ],
  },
  {
    name: 'EOS Value Dashboard',
    description:
      'Executive dashboard surfacing EOS value, adoption and outcome metrics for leadership.',
    woByQuarter: { 'Q3.26': 'WO06' },
    descoped: false,
    fundingSource: 'EOS Value',
    rows: [
      ['Delivery Lead', [0.05, 0.05, 0.05]],
      ['Functional Consultants', [0.5, 0.5, 0.5]],
      ['Data Visualization Experts', [0, 1, 1]],
      ['Data Engineers', [0.8, 0.8, 0.8]],
    ],
  },
  {
    name: 'Aurora Clinical Alliance',
    description:
      'Aurora extension scoped for the clinical-alliance workstream; still in the pipeline.',
    woByQuarter: {},
    descoped: false,
    fundingSource: 'EOS Growth',
    rows: [
      ['Delivery Lead', [0.15, 0.15, 0.15]],
      ['Functional Analyst', [1, 1, 1]],
      ['Data Visualization Experts', [0, 0, 0]],
      ['Data Engineers', [0.5, 0.5, 0.5]],
    ],
  },
  {
    name: 'CEE Portfolio',
    description:
      'Central & Eastern Europe portfolio reporting and data-visualization buildout.',
    woByQuarter: {},
    descoped: false,
    fundingSource: 'EOS Growth',
    rows: [
      ['Delivery Lead', [0.1, 0.1, 0.1]],
      ['Functional Analyst', [0, 0, 0]],
      ['Data Visualization Experts', [1.2, 1.5, 0.7]],
      ['Data Engineers', [0, 0, 0]],
    ],
  },
  {
    name: 'Gateway - Data Visualization',
    description:
      'Gateway analytics layer delivering the client-facing data-visualization suite.',
    woByQuarter: { 'Q3.26': 'WO05' },
    descoped: false,
    fundingSource: 'D&A',
    rows: [
      ['Delivery Lead', [0.15, 0.15, 0.15]],
      ['Functional Analyst', [1, 1, 1]],
      ['Data Visualization Experts', [2, 1, 2]],
      ['Data Engineers', [2, 1.8, 2]],
    ],
  },
];

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------
export function seedState(): AppState {
  const now = new Date().toISOString();
  const months = Q3_26.months;

  const skillProfiles: SkillProfile[] = SKILL_TABLE.map(([name, premiumFlex], order) => ({
    id: newId(),
    name,
    premiumFlex,
    order,
  }));

  const skillIdByName = new Map(skillProfiles.map((s) => [s.name, s.id]));
  const skillId = (name: string): ID => {
    const id = skillIdByName.get(name);
    if (!id) throw new Error(`seed: unknown skill profile '${name}'`);
    return id;
  };

  const resources: Resource[] = [];
  const allocations: Allocation[] = [];
  RESOURCE_TABLE.forEach(([area, name, skillName, weekly], order) => {
    const resource: Resource = {
      id: newId(),
      name,
      area,
      skillProfileId: skillId(skillName),
      order,
    };
    resources.push(resource);
    weekly.forEach((fte, idx) => {
      if (fte <= 0) return;
      const month = months[Math.floor(idx / WEEKS_PER_MONTH)];
      const i = ((idx % WEEKS_PER_MONTH) + 1) as WeekIndex;
      allocations.push({ resourceId: resource.id, weekKey: weekKey(month, i), fte });
    });
  });

  const projects: Project[] = [];
  const estimateRows: EstimateRow[] = [];
  const estimates: Estimate[] = [];
  // Stagger creation dates ~6 days apart so newest-first ordering + the
  // "Created …" label read realistically across the seeded engagement.
  const PROJECT_EPOCH = Date.parse('2026-03-02T09:00:00Z');
  PROJECT_TABLE.forEach((p, order) => {
    const project: Project = {
      id: newId(),
      name: p.name,
      description: p.description,
      order,
      createdAt: new Date(PROJECT_EPOCH + order * 6 * 86400000).toISOString(),
      fundingSource: p.fundingSource,
      fundingSplit: null,
      estimateMonths: [...months],
      woByQuarter: { ...p.woByQuarter },
      descoped: p.descoped,
      clientEstimate: null,
      creditWo: null,
    };
    projects.push(project);
    p.rows.forEach(([roleLabel, monthly], rowOrder) => {
      const skillName = ROLE_SKILL[roleLabel];
      if (!skillName) throw new Error(`seed: unmapped role label '${roleLabel}'`);
      const row: EstimateRow = {
        id: newId(),
        projectId: project.id,
        roleLabel,
        skillProfileId: skillId(skillName),
        order: rowOrder,
        rateOverride: null,
      };
      estimateRows.push(row);
      monthly.forEach((fte, mIdx) => {
        if (fte <= 0) return;
        estimates.push({ rowId: row.id, monthKey: months[mIdx], fte });
      });
    });
  });

  const sows: Sow[] = [
    { code: 'WO05', order: 0 },
    { code: 'WO06', order: 1 },
  ];

  const rateConfig: RateConfig = {
    currency: 'EUR',
    baselineThresholdMD: 420,
    baselineRate: 833,
    flexSimpleRate: 520, // legacy — pre-cutoff projects
    flexPremiumRate: 1120, // legacy — pre-cutoff projects
    newFlexSimpleRate: 395, // $450 × 0.8764 (USD→EUR, highest euros/$ Dec'25–Aug'26), rounded up
    newFlexPremiumRate: 840, // $960 × 0.8764, rounded
  };

  const businessDayOverrides: BusinessDayOverride[] = [
    { monthKey: '2026-07', businessDays: 23 },
    { monthKey: '2026-08', businessDays: 21 },
    { monthKey: '2026-09', businessDays: 22 },
  ];

  return {
    schemaVersion: 4,
    period: { label: Q3_26.label, months: [...Q3_26.months] },
    estimateMonths: [...Q3_26.months],
    skillProfiles,
    resources,
    allocations,
    projects,
    estimateRows,
    estimates,
    sows,
    rateConfig,
    businessDayOverrides,
    meta: { appName: APP_NAME, createdAt: now, updatedAt: now },
  };
}
