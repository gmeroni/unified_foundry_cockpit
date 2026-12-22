// Fixtures for the Links / hero / report tests. Invented names only (check:seed).
//
// `fixtureModel` builds WITH PLANNING ON unless a test says otherwise: it serves
// the tests of the parked Timeline and Links views, which need plans and links in
// the model (the page itself runs with planning off, plansFeatures.ts). The Burn
// view's tests build their own models and leave the flag at its default.
//
// `trancheModel` is the burn-per-estimate case, built as the page runs
// (planning off): one name, Harbour, quoted twice -- Q4.26 at 30 MD and Q1-Q2.27
// at 60 MD -- burning 40 MD, so the first is used up and the second in use.

import type {
  DevopsExport,
  DevopsItem,
  PlanExport,
  PlanLink,
  PlanProject,
  PlanSources,
  SourceImport,
  TagRule,
} from '@/domain/plan';
import type { Project } from '@/domain/types';
import { fxProject } from '@/test/fixtures';
import { buildPlansModel, type PlansModel } from './plansModel';

export const story = (
  id: string,
  tags: string[],
  effort: number | null = 10,
  state = 'New',
): DevopsItem => ({
  id,
  type: 'User Story',
  title: `Story ${id}`,
  effort,
  state,
  parent: null,
  tags,
  closedDate: null,
  activatedDate: null,
});

export const plan = (id: string, name: string, end = '2027-03-12'): PlanProject => ({
  id,
  name,
  lead: '',
  closed: false,
  tasks: [
    {
      id: `${id}-t`,
      level: 2,
      name: 'Task',
      owner: '',
      start: '2026-10-01',
      end,
      status: 'not-started',
      pct: 0,
      leaf: true,
      deps: [],
    },
  ],
});

const devopsImport = (items: DevopsItem[]): SourceImport<DevopsExport> => ({
  id: 'd-1',
  kind: 'devops',
  importedAt: '2026-12-16T09:00:00.000Z',
  importedBy: null,
  sourceLabel: 'extract.csv',
  payload: { kind: 'devops', columns: [], items },
});

const planImport = (projects: PlanProject[]): SourceImport<PlanExport> => ({
  id: 'p-1',
  kind: 'plan',
  importedAt: '2026-12-03T09:00:00.000Z',
  importedBy: null,
  sourceLabel: 'plans.html',
  payload: { kind: 'plan', savedAt: '2026-12-03', rev: 1, projects },
});

export const PROJECTS: Project[] = [
  fxProject('h1', { name: 'Harbour onboarding', order: 1 }),
  fxProject('h2', { name: 'Harbour data', order: 2 }),
  fxProject('l1', { name: 'Lumen analytics', order: 3 }),
  fxProject('q1', { name: 'Quarry portal', order: 4 }),
  fxProject('old', { name: 'Tidewater', order: 5, archived: true }),
];

export const PLANS: PlanProject[] = [
  plan('p-harbour', 'Harbour demand'),
  plan('p-lumen', 'Lumen rollout'),
  plan('p-orchard', 'Orchard build'),
];

export interface FixtureOptions {
  plans?: PlanProject[] | null;
  items?: DevopsItem[] | null;
  links?: PlanLink[];
  rules?: TagRule[];
  projects?: Project[];
  md?: Record<string, number>;
  /** Default true here, see the header. */
  planning?: boolean;
  /** Man-days per story point; default 1. */
  mdPerSp?: number;
  /** Archived project names. */
  archive?: string[];
}

export function fixtureModel(opts: FixtureOptions = {}): PlansModel {
  const plans = opts.plans === undefined ? PLANS : opts.plans;
  const items = opts.items === undefined ? [] : opts.items;
  const projects = opts.projects ?? PROJECTS;
  const sources: PlanSources = {
    plan: plans ? planImport(plans) : null,
    devops: items ? devopsImport(items) : null,
    history: {
      plan: plans ? [planImport(plans)] : [],
      devops: items ? [devopsImport(items)] : [],
    },
  };
  return buildPlansModel({
    sources,
    state: {
      projects,
      projectNames: [],
      planLinks: opts.links ?? [],
      tagRules: opts.rules ?? [],
      deliveryConfig: { mdPerSp: opts.mdPerSp ?? 1 },
      burnArchive: (opts.archive ?? []).map((projectName) => ({ projectName })),
    },
    projectMD: new Map(Object.entries({ h1: 40, h2: 20, l1: 30, q1: 30, old: 9, ...opts.md })),
    today: '2026-12-17',
    planning: opts.planning ?? true,
  });
}

const done = (id: string, effort: number): DevopsItem => story(id, ['Harbour'], effort, 'Closed');

/** Harbour's two tranches and a one-quotation name, Lumen. */
export const TRANCHES: Project[] = [
  fxProject('t4', {
    name: 'Harbour',
    order: 1,
    estimateMonths: ['2026-10', '2026-11', '2026-12'],
  }),
  fxProject('t1', {
    name: 'Harbour',
    order: 2,
    estimateMonths: ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'],
  }),
  fxProject('l1', { name: 'Lumen', order: 3, estimateMonths: ['2026-10'] }),
];

/** Harbour burns 40 MD; 10 MD in flight is backlog, never burn. Lumen burns 4. */
export const TRANCHE_ITEMS: DevopsItem[] = [
  done('e1', 8),
  done('e2', 22),
  done('e3', 5),
  done('e4', 3),
  done('e5', 2),
  story('e6', ['Harbour'], 10, 'Active'),
  story('e7', ['Lumen'], 4, 'Closed'),
];

export interface TrancheOptions {
  /** False: no DevOps extract at all. */
  withExtract?: boolean;
  projects?: Project[];
  /** Quoted MD per project id; default t4 30, t1 60, l1 20. */
  md?: Record<string, number>;
  items?: DevopsItem[];
}

export function trancheModel(opts: TrancheOptions = {}): PlansModel {
  const latest = opts.withExtract === false ? null : devopsImport(opts.items ?? TRANCHE_ITEMS);
  return buildPlansModel({
    sources: { plan: null, devops: latest, history: { plan: [], devops: latest ? [latest] : [] } },
    state: {
      projects: opts.projects ?? TRANCHES,
      projectNames: [],
      planLinks: [],
      tagRules: [],
      deliveryConfig: { mdPerSp: 1 },
      burnArchive: [],
    },
    projectMD: new Map(Object.entries(opts.md ?? { t4: 30, t1: 60, l1: 20 })),
    today: '2026-12-17',
    planning: false,
  });
}
