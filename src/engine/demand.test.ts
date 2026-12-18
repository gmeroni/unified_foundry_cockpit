import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import { demandBySkillMonth, estimatedQuartersByProject } from './demand';

function baseState(partial: Partial<AppState>): AppState {
  return {
    schemaVersion: 1,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [{ id: 'A', name: 'A', premiumFlex: false, order: 0 }],
    resources: [],
    allocations: [],
    resourceQuarters: [],
    projects: [],
    estimateRows: [],
    estimates: [],
    sows: [],
    rateConfig: {
      currency: 'EUR',
      baselineThresholdMD: 420,
      baselineRate: 833,
      flexSimpleRate: 520,
      flexPremiumRate: 1120,
      newFlexSimpleRate: 395,
      newFlexPremiumRate: 840,
    },
    businessDayOverrides: [],
    projectNames: [],
    planLinks: [],
    tagRules: [],
    deliveryConfig: { mdPerSp: 1 },
    burnArchive: [],
    meta: { appName: 'test', createdAt: '', updatedAt: '' },
    ...partial,
  };
}

describe('demandBySkillMonth', () => {
  it('sums estimate cells by skill x month; includes pipeline, excludes descoped', () => {
    const state = baseState({
      projects: [
        {
          id: 'p1',
          name: 'pipeline',
          description: '',
          order: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
          fundingSource: 'D&A',
          fundingSplit: null,
          estimateMonths: ['2026-07'],
          woByQuarter: {},
          descoped: false,
          clientEstimate: null,
          creditWo: null,
          archived: false,
          manualRank: null,
        },
        {
          id: 'p2',
          name: 'descoped',
          description: '',
          order: 1,
          createdAt: '2026-01-01T00:00:00.000Z',
          fundingSource: 'D&A',
          fundingSplit: null,
          estimateMonths: ['2026-07'],
          woByQuarter: {},
          descoped: true,
          clientEstimate: null,
          creditWo: null,
          archived: false,
          manualRank: null,
        },
      ],
      estimateRows: [
        {
          id: 'row1',
          projectId: 'p1',
          roleLabel: 'x',
          skillProfileId: 'A',
          order: 0,
          rateOverride: null,
        },
        {
          id: 'row2',
          projectId: 'p2',
          roleLabel: 'y',
          skillProfileId: 'A',
          order: 1,
          rateOverride: null,
        },
      ],
      estimates: [
        { rowId: 'row1', monthKey: '2026-07', fte: 2 }, // pipeline => counts (prospective need)
        { rowId: 'row2', monthKey: '2026-07', fte: 5 }, // descoped => must NOT count
      ],
    });
    const cells = demandBySkillMonth(state);
    expect(cells).toHaveLength(1);
    expect(cells[0].fte).toBeCloseTo(2, 10);
  });

  it('excludes an ARCHIVED project, so a shelved plan stops asking for people', () => {
    // Left in, its cells would keep the Cockpit gap heatmap red for a project
    // nobody expects to happen -- the failure archiving exists to end.
    const project = {
      id: 'p1',
      name: 'shelved',
      description: '',
      order: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      fundingSource: 'D&A' as const,
      fundingSplit: null,
      estimateMonths: ['2026-07'],
      woByQuarter: {},
      descoped: false,
      clientEstimate: null,
      creditWo: null,
      archived: true,
      manualRank: null,
    };
    const estimateRows = [
      {
        id: 'row1',
        projectId: 'p1',
        roleLabel: 'x',
        skillProfileId: 'A',
        order: 0,
        rateOverride: null,
      },
    ];
    const estimates = [{ rowId: 'row1', monthKey: '2026-07', fte: 4 }];

    expect(
      demandBySkillMonth(baseState({ projects: [project], estimateRows, estimates }))[0].fte,
    ).toBe(0);

    // The same state with the flag off is the control: the cells are real.
    expect(
      demandBySkillMonth(
        baseState({ projects: [{ ...project, archived: false }], estimateRows, estimates }),
      )[0].fte,
    ).toBeCloseTo(4, 10);
  });

  it('honours a passed month list (Q4 months with no cells => zero)', () => {
    const state = baseState({
      projects: [
        {
          id: 'p1',
          name: 'pipeline',
          description: '',
          order: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
          fundingSource: 'D&A',
          fundingSplit: null,
          estimateMonths: ['2026-07'],
          woByQuarter: {},
          descoped: false,
          clientEstimate: null,
          creditWo: null,
          archived: false,
          manualRank: null,
        },
      ],
      estimateRows: [
        {
          id: 'row1',
          projectId: 'p1',
          roleLabel: 'x',
          skillProfileId: 'A',
          order: 0,
          rateOverride: null,
        },
      ],
      estimates: [{ rowId: 'row1', monthKey: '2026-07', fte: 2 }],
    });
    const cells = demandBySkillMonth(state, ['2026-10']);
    expect(cells).toEqual([{ skillProfileId: 'A', monthKey: '2026-10', fte: 0 }]);
  });

  it('emits a zero cell when a skill has no demand', () => {
    const cells = demandBySkillMonth(baseState({}));
    expect(cells).toEqual([{ skillProfileId: 'A', monthKey: '2026-07', fte: 0 }]);
  });

  it('scopes to a project subset when projectIds is passed', () => {
    const state = baseState({
      projects: [
        {
          id: 'p1',
          name: 'a',
          description: '',
          order: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
          fundingSource: 'D&A',
          fundingSplit: null,
          estimateMonths: ['2026-07'],
          woByQuarter: {},
          descoped: false,
          clientEstimate: null,
          creditWo: null,
          archived: false,
          manualRank: null,
        },
        {
          id: 'p2',
          name: 'b',
          description: '',
          order: 1,
          createdAt: '2026-01-01T00:00:00.000Z',
          fundingSource: 'D&A',
          fundingSplit: null,
          estimateMonths: ['2026-07'],
          woByQuarter: {},
          descoped: false,
          clientEstimate: null,
          creditWo: null,
          archived: false,
          manualRank: null,
        },
      ],
      estimateRows: [
        {
          id: 'row1',
          projectId: 'p1',
          roleLabel: 'x',
          skillProfileId: 'A',
          order: 0,
          rateOverride: null,
        },
        {
          id: 'row2',
          projectId: 'p2',
          roleLabel: 'y',
          skillProfileId: 'A',
          order: 1,
          rateOverride: null,
        },
      ],
      estimates: [
        { rowId: 'row1', monthKey: '2026-07', fte: 2 },
        { rowId: 'row2', monthKey: '2026-07', fte: 5 },
      ],
    });
    expect(demandBySkillMonth(state)[0].fte).toBeCloseTo(7, 10); // both
    expect(demandBySkillMonth(state, ['2026-07'], ['p1'])[0].fte).toBeCloseTo(2, 10); // p1 only
    expect(demandBySkillMonth(state, ['2026-07'], [])[0].fte).toBeCloseTo(0, 10); // none
  });
});

describe('estimatedQuartersByProject', () => {
  const rows = [
    {
      id: 'row1',
      projectId: 'p1',
      roleLabel: 'x',
      skillProfileId: 'A',
      order: 0,
      rateOverride: null,
    },
    {
      id: 'row2',
      projectId: 'p2',
      roleLabel: 'y',
      skillProfileId: 'A',
      order: 1,
      rateOverride: null,
    },
  ];

  it('maps each project to the quarters it has priced (fte>0) cells in', () => {
    const map = estimatedQuartersByProject(
      [
        { rowId: 'row1', monthKey: '2026-07', fte: 2 }, // Q3.26
        { rowId: 'row1', monthKey: '2026-11', fte: 1 }, // Q4.26
        { rowId: 'row2', monthKey: '2026-07', fte: 0 }, // fte 0 => ignored
      ],
      rows,
    );
    expect([...(map.get('p1') ?? [])].sort()).toEqual(['Q3.26', 'Q4.26']);
    expect(map.has('p2')).toBe(false); // only had an fte=0 cell
  });

  it('ignores estimates whose row is unknown', () => {
    const map = estimatedQuartersByProject([{ rowId: 'ghost', monthKey: '2026-07', fte: 3 }], rows);
    expect(map.size).toBe(0);
  });
});
