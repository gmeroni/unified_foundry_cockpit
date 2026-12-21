// projectEffortSplit — the client Estimate in man-days, beside the planned ones.
//
// The figures are built by hand so every expected value is arithmetic a reader
// can check: two quarters at deliberately different €/day, so a conversion at
// one blended rate and a conversion per quarter give different splits.

import { describe, expect, it } from 'vitest';
import type { Project } from '@/domain/types';
import { projectEffortSplit, quotedMDByProject } from './project';

const Q3Q4 = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

type Effortable = Pick<
  Project,
  'id' | 'estimateMonths' | 'clientEstimate' | 'descoped' | 'archived'
>;

function project(over: Partial<Effortable> = {}): Effortable {
  return {
    id: 'p1',
    estimateMonths: Q3Q4,
    clientEstimate: 30000,
    descoped: false,
    archived: false,
    ...over,
  };
}

/** Q3: €10,000 over 10 MD (€1,000/day). Q4: €5,000 over 10 MD (€500/day). */
function cost(q3 = { cost: 10000, md: 10 }, q4 = { cost: 5000, md: 10 }) {
  return {
    projectCost: new Map([['p1', q3.cost + q4.cost]]),
    projectCostByQuarter: new Map([
      [
        'p1',
        new Map([
          ['Q3.26', q3.cost],
          ['Q4.26', q4.cost],
        ]),
      ],
    ]),
    projectMD: new Map([['p1', q3.md + q4.md]]),
    projectMDByQuarter: new Map([
      [
        'p1',
        new Map([
          ['Q3.26', q3.md],
          ['Q4.26', q4.md],
        ]),
      ],
    ]),
  };
}

const BASELINE = 800;

describe('projectEffortSplit — at the project’s own rate', () => {
  it('converts each quarter’s Estimate at that quarter’s €/day', () => {
    // Estimate €30,000 prorated by cost share: Q3 €20,000, Q4 €10,000.
    // Q3 at €1,000/day = 20 MD; Q4 at €500/day = 20 MD.
    const e = projectEffortSplit(project(), cost(), BASELINE);

    expect(e.rateBasis).toBe('project');
    expect(e.estimateMDByQuarter.get('Q3.26')).toBeCloseTo(20, 9);
    expect(e.estimateMDByQuarter.get('Q4.26')).toBeCloseTo(20, 9);
    expect(e.estimateMD).toBeCloseTo(40, 9);
    expect(e.actualMD).toBe(20);
    expect(e.actualMDByQuarter.get('Q3.26')).toBe(10);
    expect(e.varianceMD).toBeCloseTo(20, 9);
  });

  it('reports the average rate, and Estimate € ÷ that rate is exactly Estimate MD', () => {
    const e = projectEffortSplit(project(), cost(), BASELINE);

    expect(e.rate).toBeCloseTo(750, 9); // €15,000 over 20 MD
    expect(30000 / e.rate!).toBeCloseTo(e.estimateMD!, 9);
  });

  it('agrees in sign with the € variance when the staffing exceeds the Estimate', () => {
    // Estimate €7,500 against an Actual of €15,000: € variance -€7,500.
    const e = projectEffortSplit(project({ clientEstimate: 7500 }), cost(), BASELINE);

    expect(e.estimateMD).toBeCloseTo(10, 9);
    expect(e.varianceMD).toBeCloseTo(-10, 9);
  });

  it('gives a quarter with no priced effort no Estimate days', () => {
    const e = projectEffortSplit(
      project(),
      cost({ cost: 10000, md: 10 }, { cost: 0, md: 0 }),
      BASELINE,
    );

    expect(e.estimateMDByQuarter.get('Q4.26')).toBe(0);
    expect(e.estimateMD).toBeCloseTo(30, 9); // all €30,000 at €1,000/day
  });
});

describe('projectEffortSplit — no staffing yet', () => {
  it('converts at the baseline rate over the even split, and says so', () => {
    const e = projectEffortSplit(
      project({ clientEstimate: 16000 }),
      cost({ cost: 0, md: 0 }, { cost: 0, md: 0 }),
      BASELINE,
    );

    expect(e.rateBasis).toBe('baseline');
    expect(e.rate).toBe(BASELINE);
    expect(e.estimateMDByQuarter.get('Q3.26')).toBe(10);
    expect(e.estimateMDByQuarter.get('Q4.26')).toBe(10);
    expect(e.estimateMD).toBe(20);
    expect(e.varianceMD).toBe(20);
  });

  it('invents no figure when the baseline rate is not positive', () => {
    const e = projectEffortSplit(project(), cost({ cost: 0, md: 0 }, { cost: 0, md: 0 }), 0);

    expect(e.estimateMD).toBeNull();
    expect(e.rate).toBeNull();
    expect(e.rateBasis).toBeNull();
  });
});

describe('projectEffortSplit — nothing to convert', () => {
  it('no client Estimate: no Estimate MD, but the ADR and planned man-days stay', () => {
    const e = projectEffortSplit(project({ clientEstimate: null }), cost(), BASELINE);

    expect(e.estimateMD).toBeNull();
    expect(e.varianceMD).toBeNull();
    expect(e.estimateMDByQuarter.size).toBe(0);
    expect(e.rate).toBeCloseTo(750, 9);
    expect(e.rateBasis).toBe('project');
    expect(e.actualMD).toBe(20);
  });

  it.each([
    ['descoped', { descoped: true }],
    ['archived', { archived: true }],
  ] as const)('%s: no ADR and no Estimate MD, but the planned man-days stay', (_label, over) => {
    const e = projectEffortSplit(project(over), cost(), BASELINE);

    expect(e.estimateMD).toBeNull();
    expect(e.varianceMD).toBeNull();
    expect(e.rate).toBeNull();
    expect(e.rateBasis).toBeNull();
    expect(e.estimateMDByQuarter.size).toBe(0);
    expect(e.actualMD).toBe(20);
  });
});

describe('quotedMDByProject — the quote is the Estimate, not the plan', () => {
  it('is each project’s Estimate in man-days, not its planned man-days', () => {
    // Planned 20 MD (Actual); Estimate €30,000 = 40 MD at the project's own rates.
    const quoted = quotedMDByProject([project()], cost(), BASELINE);
    expect(quoted.get('p1')).toBeCloseTo(40, 9);
    expect(quoted.get('p1')).not.toBe(cost().projectMD.get('p1'));
  });

  it.each([
    ['no Estimate', { clientEstimate: null }],
    ['descoped', { descoped: true }],
    ['archived', { archived: true }],
  ] as const)('%s: absent, never 0', (_label, over) => {
    expect(quotedMDByProject([project(over)], cost(), BASELINE).has('p1')).toBe(false);
  });
});
