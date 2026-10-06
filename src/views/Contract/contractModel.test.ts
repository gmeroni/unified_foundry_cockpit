// What this file is for: GENERATED PROSE IS A CORRECTNESS SURFACE.
//
// Four sentences shipped on the Cockpit that were true of the code and wrong
// on the page — a delta against an empty quarter printed the whole of supply
// as its own growth, a superlative was taken over a set of zeroes, and two
// generated sentences from the same data contradicted each other in 16px and
// 44px. None of those were visible in a screenshot and none of them failed a
// type check.
//
// This screen asserts more than the Cockpit did: every table carries an
// identity in words naming three figures and the relation between them, and
// the whole screen turns on a distinction (client ESTIMATE against internal
// COST) that is invisible unless somebody says it. So every sentence is pinned
// against the committed seed, and every branch that the seed cannot reach has
// a synthetic fixture — because the seed exercises exactly one shape of this
// view and it is the degenerate one.
//
// THE SEED'S SHAPE, STATED ONCE: one quarter (Q3.26), two Work Orders, eight
// live projects, six of them on a WO, and `clientEstimate === null` on every
// single one. So the whole official ledger is £0 and the whole cost ledger is
// not. src/engine/oracle.test.ts pins the inputs; this pins what the view says
// about them.

import { describe, expect, it } from 'vitest';
import type { AppState, Project } from '@/domain/types';
import { seedState } from '@/state/seed';
import { computeCost } from '@/engine/cost';
import { deriveOfficialContract, type OfficialContract } from '@/derive/contractOfficial';
import {
  buildContractModel,
  footingShares,
  thousands,
  type ContractModelInput,
} from './contractModel';

const seed: AppState = seedState();
const seedCost = computeCost(seed);
const seedOfficial = deriveOfficialContract(seed, seedCost);

const seedModel = buildContractModel({
  projects: seed.projects,
  official: seedOfficial,
  cost: seedCost,
  knownWoCodes: new Set(seed.sows.map((s) => s.code)),
});

/** Two decimal places, so a float tail cannot fail an equality. */
const money = (n: number): number => Math.round(n * 100) / 100;

describe('contractModel — the seed, figure by figure', () => {
  it('pins the scope', () => {
    expect({
      quarterKeys: seedModel.quarterKeys,
      projectCount: seedModel.projectCount,
      unpricedCount: seedModel.unpricedCount,
      woCount: seedModel.woCount,
      partCount: seedModel.partCount,
      coveredParts: seedModel.coveredParts,
      unsignedParts: seedModel.unsignedParts,
      priced: seedModel.priced,
    }).toEqual({
      quarterKeys: ['Q3.26'],
      projectCount: 8,
      unpricedCount: 8,
      woCount: 2,
      // Eight project-quarters in one quarter. Six carry a Work Order code
      // (SOW-B2 x5, SOW-A1 x1); Fathom Analytics and Girder Refresh carry none.
      partCount: 8,
      coveredParts: 6,
      unsignedParts: 2,
      priced: false,
    });
  });

  it('pins both bases, and the divergence between them', () => {
    expect({
      contracted: money(seedModel.contracted),
      netPipeline: money(seedModel.netPipeline),
      portfolio: money(seedModel.portfolio),
      costContracted: money(seedModel.costContracted),
      costPipeline: money(seedModel.costPipeline),
      costTotal: money(seedModel.costTotal),
      divergence: money(seedModel.divergence),
    }).toEqual({
      // Official: every clientEstimate is null, so all three are a real zero.
      contracted: 0,
      netPipeline: 0,
      portfolio: 0,
      // Cost: the oracle's own figures. SOW-A1 157,350 + SOW-B2 366,130.
      costContracted: 523480,
      costPipeline: 95000,
      costTotal: 618480,
      divergence: 618480,
    });
  });

  it('the quarter ledger foots across and down', () => {
    for (const q of seedModel.quarters) {
      expect(money(q.contracted + q.pipeline)).toBe(money(q.total));
      expect(money(q.costContracted + q.costPipeline)).toBe(money(q.costTotal));
      expect(q.covered + q.unsigned).toBe(q.parts);
    }
    const sum = (f: (q: (typeof seedModel.quarters)[number]) => number): number =>
      money(seedModel.quarters.reduce((s, q) => s + f(q), 0));
    expect(sum((q) => q.contracted)).toBe(money(seedModel.contracted));
    expect(sum((q) => q.pipeline)).toBe(money(seedModel.netPipeline));
    expect(sum((q) => q.total)).toBe(money(seedModel.portfolio));
    expect(sum((q) => q.costContracted)).toBe(money(seedModel.costContracted));
    expect(sum((q) => q.costPipeline)).toBe(money(seedModel.costPipeline));
    expect(sum((q) => q.costTotal)).toBe(money(seedModel.costTotal));
  });

  it('the Work Order ledger foots, including its Unassigned row', () => {
    expect(
      seedModel.sows.map((s) => ({
        code: s.code,
        projectCount: s.projectCount,
        estimate: money(s.estimate),
        effective: money(s.effective),
        cost: money(s.cost),
        overridden: s.overridden,
      })),
    ).toEqual([
      { code: 'SOW-A1', projectCount: 1, estimate: 0, effective: 0, cost: 157350, overridden: false },
      { code: 'SOW-B2', projectCount: 5, estimate: 0, effective: 0, cost: 366130, overridden: false },
    ]);
    // Row by row: effective is the override, or estimate less credit.
    for (const s of seedModel.sows) {
      expect(money(s.effective)).toBe(money(s.override ?? s.estimate - s.credit));
    }
    // The column: Σ effective IS the contracted figure in the hero.
    expect(money(seedModel.sowEffectiveTotal)).toBe(money(seedModel.contracted));
    // And the cost column, INCLUDING the Unassigned row, is the whole portfolio
    // at cost — which is the identity the caption claims and the only reason
    // this table and the one above it are both worth printing.
    const woCost = seedModel.sows.reduce((s, x) => s + x.cost, 0);
    expect(money(woCost)).toBe(money(seedModel.costContracted));
    expect(money(woCost + seedModel.costPipeline)).toBe(money(seedModel.costTotal));
    expect(seedModel.unassignedNames).toEqual(['Fathom Analytics', 'Girder Refresh']);
  });

  it('the funding ledger foots, and its shares foot to 100.0', () => {
    expect(
      seedModel.funding.map((f) => ({
        source: f.source,
        code: f.code,
        amount: money(f.amount),
        share: f.share,
        projectCount: f.projectCount,
      })),
    ).toEqual([
      { source: 'EOS Core', code: 'CO', amount: 300080, share: 48.5, projectCount: 4 },
      { source: 'EOS Growth', code: 'GR', amount: 95000, share: 15.4, projectCount: 2 },
      { source: 'EOS Value', code: 'VA', amount: 66050, share: 10.7, projectCount: 1 },
      { source: 'D&A', code: 'DA', amount: 157350, share: 25.4, projectCount: 1 },
    ]);
    expect(money(seedModel.fundingTotal)).toBe(618480);
    expect(money(seedModel.funding.reduce((s, f) => s + f.amount, 0))).toBe(
      money(seedModel.fundingTotal),
    );
    expect(seedModel.funding.reduce((s, f) => s + f.share, 0)).toBeCloseTo(100, 10);
    // The funding table and the quarter ledger are the SAME cost, cut two ways.
    expect(money(seedModel.fundingTotal)).toBe(money(seedModel.costTotal));
    // No project is split-funded in the seed, so the project column foots to
    // the project count. The caption only mentions the difference when there
    // IS one; this is the branch where there is not.
    expect(seedModel.fundingRowCount).toBe(seedModel.projectCount);
  });

  it('the rail foots to the unsigned column', () => {
    expect(
      seedModel.asks.map((a) => ({
        projectName: a.projectName,
        quarterKey: a.quarterKey,
        amount: money(a.amount),
        share: Math.round(a.share * 1000) / 1000,
        basis: a.basis,
      })),
    ).toEqual([
      { projectName: 'Fathom Analytics', quarterKey: 'Q3.26', amount: 54450, share: 0.573, basis: 'cost' },
      { projectName: 'Girder Refresh', quarterKey: 'Q3.26', amount: 40550, share: 0.427, basis: 'cost' },
    ]);
    expect(money(seedModel.exposure)).toBe(95000);
    expect(money(seedModel.asksTotal)).toBe(money(seedModel.exposure));
    expect(seedModel.asksRestCount).toBe(0);
    expect(money(seedModel.asksRest)).toBe(0);
    expect(seedModel.emptyParts).toBe(0);
    // The rail's total IS the Unassigned row of the Work Order ledger, which
    // is what `railFoot` says in words.
    expect(money(seedModel.exposure)).toBe(money(seedModel.costPipeline));
  });
});

describe('contractModel — the seed, sentence by sentence', () => {
  // EVERY STRING, WHOLE. A diff on a 300-character generated sentence is
  // unreadable if it is asserted by substring, and a substring assertion is
  // also what lets a clause change meaning without failing anything.
  it('pins the hero', () => {
    expect(seedModel.eyebrow).toBe('Q3.26 · 2 work orders · 8 projects');
    expect(seedModel.headline).toBe(
      'Not one of eight projects carries a price the client has agreed.',
    );
    expect(seedModel.lede).toBe(
      'Contracted is what a Work Order signs for. Net pipeline is everything else that has ' +
        'been priced. The two foot to the portfolio total. Both are read from each project’s ' +
        'client estimate and no project has one, so every official figure below is €0 by ' +
        'construction — a missing price, not a worthless portfolio. The work itself is costed ' +
        'at €618,480.',
    );
    expect(seedModel.ctaLabel).toBe('Price the portfolio');
  });

  it('pins the banner, which is the whole reason this screen was rebuilt', () => {
    expect(seedModel.bannerTitle).toBe('Every official figure on this page is zero. The work is not.');
    expect(seedModel.bannerDetail).toBe(
      'Contracted and pipeline are read from each project’s client estimate. Eight of eight ' +
        'projects have none, so the ledger foots to €0. The same work costs €618,480 to ' +
        'deliver — €523,480 of it inside a Work Order and €95,000 outside one — and that is ' +
        'the figure the funding table splits.',
    );
  });

  it('pins the band and the two footing captions', () => {
    expect(seedModel.splitClaim).toBe(
      'Six of eight project-quarters sit on a Work Order; two sit on nothing.',
    );
    expect(seedModel.splitNote).toBe(
      'Solid is covered by a Work Order. The hatch is priced and unsigned, and it takes no ' +
        'colour at all — the pattern is the whole signal. Every quarter in the horizon carries ' +
        'at least one unsigned project.',
    );
    expect(seedModel.quarterCap).toBe(
      'Contracted €0 plus pipeline €0 is the €0 portfolio, and every quarter column foots the ' +
        'same way. All three are €0 because every figure in this table is the client estimate ' +
        'and no project carries one — a missing price, not a defended zero.',
    );
    expect(seedModel.costCap).toBe(
      '€523,480 of cost sits inside a Work Order and €95,000 outside one; together they are ' +
        'the €618,480 the funding table splits four ways. This is the internal basis — FTE ' +
        'times rate — and it is a different measurement from the table above it, not a ' +
        'different answer to the same one.',
    );
  });

  it('pins the two ledger heads and captions', () => {
    expect(seedModel.woClaim).toBe('Neither Work Order has an estimate behind it, and both are covering work.');
    expect(seedModel.woCap).toBe(
      'Every estimate is €0, so the effective total is €0: the Work Orders exist and nothing ' +
        'has been priced into them. That is the whole of why the hero reads zero. The cost ' +
        'column is the other basis: it foots to €618,480, which is €523,480 inside a Work ' +
        'Order and €95,000 on the Unassigned row — the same split the ledger above makes.',
    );
    expect(seedModel.fundClaim).toBe(
      'EOS Core is the largest source at 48.5%, and no single source funds half.',
    );
    expect(seedModel.fundCap).toBe(
      '€300,080 + €95,000 + €66,050 + €157,350 = €618,480, the same internal cost the ledger ' +
        'above foots to, cut a fourth way. The shares are apportioned by largest remainder, so ' +
        'the column foots to exactly 100%.',
    );
  });

  it('pins the rail', () => {
    expect(seedModel.railTitle).toBe('One signature closes 57% of the exposure');
    expect(seedModel.railP).toBe(
      '€95,000 of work at internal cost, because nothing here is priced to the client, across ' +
        'two project-quarters. Fathom Analytics in Q3.26 is the largest at €54,450 — 57% of ' +
        'everything unsigned.',
    );
    expect(seedModel.railNote).toBe(
      'Two lines above foot to €95,000, which is the unsigned column of the ledger.',
    );
    expect(seedModel.railFoot).toBe(
      'The same €95,000 is the Unassigned row of the Work Order ledger and the "on nothing" ' +
        'row of the cost ledger.',
    );
  });

  // THE CLAIM THE SCREEN MAKES ABOUT ITSELF, CHECKED AS ARITHMETIC AND NOT AS
  // PROSE. Every euro figure a caption quotes has to appear somewhere in the
  // model, or the sentence is describing a number the tables do not contain.
  it('every euro figure in a caption is a figure the model holds', () => {
    const known = new Set(
      [
        seedModel.contracted,
        seedModel.netPipeline,
        seedModel.portfolio,
        seedModel.costContracted,
        seedModel.costPipeline,
        seedModel.costTotal,
        seedModel.exposure,
        seedModel.sowEstimateTotal,
        seedModel.sowEffectiveTotal,
        ...seedModel.funding.map((f) => f.amount),
        ...seedModel.asks.map((a) => a.amount),
      ].map((n) => `€${Math.round(n).toLocaleString('en-IE')}`),
    );
    const prose = [
      seedModel.lede,
      seedModel.bannerDetail,
      seedModel.quarterCap,
      seedModel.costCap,
      seedModel.woCap,
      seedModel.fundCap,
      seedModel.railP,
      seedModel.railNote,
      seedModel.railFoot,
    ].join(' ');
    // ANCHORED ON THE GROUP SHAPE, NOT ON `[\d,]+`, which eats the comma
    // AFTER a figure and turns €618,480 into €618,480, — three false
    // positives on the first run of this very test.
    const quoted = prose.match(/€\d{1,3}(?:,\d{3})*/g) ?? [];
    expect(quoted.length).toBeGreaterThan(0);
    expect([...new Set(quoted)].filter((f) => !known.has(f))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The branches the seed cannot reach
// ---------------------------------------------------------------------------
//
// The seed is ONE shape of this screen and it is the degenerate one: nothing
// priced, nothing overridden, nothing descoped, one quarter, two unsigned
// project-quarters. Every other branch below is unreachable from it, and an
// unreachable branch is the one that is wrong when it is first rendered.

type Mutable = {
  -readonly [K in keyof OfficialContract]: OfficialContract[K];
};

function project(over: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    seq: 0,
    description: null,
    order: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    fundingSource: 'EOS Core',
    fundingSplit: null,
    descoped: false,
    archived: false,
    clientEstimate: null,
    creditWo: null,
    estimateMonths: ['2026-07'],
    woByQuarter: {},
    ...over,
  } as Project;
}

function official(over: Partial<OfficialContract> = {}): OfficialContract {
  const base: Mutable = {
    quarterKeys: ['Q3.26'],
    sows: [],
    contractedByQuarter: new Map(),
    contractedTotal: 0,
    contractedUnphased: 0,
    grossPipelineByQuarter: new Map(),
    grossPipelineTotal: 0,
    descopedByQuarter: new Map(),
    descopedTotal: 0,
    netPipelineByQuarter: new Map(),
    netPipelineTotal: 0,
    pipelineEstByProject: new Map(),
  };
  return { ...base, ...over };
}

function cost(over: Partial<ContractModelInput['cost']> = {}): ContractModelInput['cost'] {
  return {
    projectCost: new Map(),
    projectCostByQuarter: new Map(),
    sowComputed: new Map(),
    contractedValue: 0,
    pipelineValue: 0,
    ...over,
  };
}

describe('contractModel — the branches the seed cannot reach', () => {
  it('an empty horizon says so rather than printing superlatives over zero', () => {
    const m = buildContractModel({
      projects: [],
      official: official({ quarterKeys: [] }),
      cost: cost(),
      knownWoCodes: new Set(),
    });
    expect(m.headline).toBe('Nothing has been planned into the horizon yet.');
    expect(m.bannerTitle).toBeNull();
    expect(m.railTitle).toBe('Nothing is running outside the contract');
    expect(m.railNote).toBe('There is nothing in the horizon to cover.');
    expect(m.railFoot).toBe('There is nothing outside a Work Order to measure.');
  });

  it('a fully priced, fully signed portfolio makes a claim rather than a label', () => {
    const p = project({
      id: 'p1',
      name: 'Atlas',
      clientEstimate: 100000,
      woByQuarter: { 'Q3.26': 'SOW-A1' },
    });
    const m = buildContractModel({
      projects: [p],
      official: official({
        sows: [
          {
            code: 'SOW-A1',
            estimateComputed: 100000,
            credit: 0,
            override: null,
            effective: 100000,
            estByQuarter: new Map([['Q3.26', 100000]]),
            projectCount: 1,
            order: 0,
          },
        ],
        contractedByQuarter: new Map([['Q3.26', 100000]]),
        contractedTotal: 100000,
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
      }),
      cost: cost({
        projectCost: new Map([['p1', 80000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 80000]])]]),
        sowComputed: new Map([['SOW-A1', 80000]]),
      }),
      knownWoCodes: new Set(['SOW-A1']),
    });
    expect(m.priced).toBe(true);
    expect(m.headline).toBe('Every euro in the portfolio is on a Work Order.');
    expect(m.splitClaim).toBe('Every project-quarter in the horizon sits on a Work Order.');
    expect(m.bannerTitle).toBeNull();
    expect(m.railTitle).toBe('Nothing is running outside the contract');
    expect(m.quarterCap).toBe(
      'Contracted €100,000 plus pipeline €0 is the €100,000 portfolio, and every quarter ' +
        'column foots the same way.',
    );
    // THE DIVERGENCE IS NEGATIVE HERE and the screen must not read it as a
    // problem: selling for more than it costs is the normal case.
    expect(m.divergence).toBe(-20000);
  });

  it('an override is a caution and its delta is the whole of the difference', () => {
    const p = project({
      id: 'p1',
      name: 'Atlas',
      clientEstimate: 100000,
      woByQuarter: { 'Q3.26': 'SOW-A1' },
    });
    const m = buildContractModel({
      projects: [p],
      official: official({
        sows: [
          {
            code: 'SOW-A1',
            estimateComputed: 100000,
            credit: 0,
            override: 122300,
            effective: 122300,
            estByQuarter: new Map([['Q3.26', 100000]]),
            projectCount: 1,
            order: 0,
          },
        ],
        contractedByQuarter: new Map([['Q3.26', 122300]]),
        contractedTotal: 122300,
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
      }),
      cost: cost({
        projectCost: new Map([['p1', 80000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 80000]])]]),
      }),
      knownWoCodes: new Set(['SOW-A1']),
    });
    expect(m.sows[0].overridden).toBe(true);
    expect(m.overrideCount).toBe(1);
    expect(m.sowOverrideTotal).toBe(122300);
    expect(m.overrideDelta).toBe(22300);
    expect(m.woClaim).toBe('SOW-A1 is signed €22,300 above its own estimate.');
    expect(m.woCap).toContain(
      'One override replaces its row, and the effective total is €122,300 — the €22,300 ' +
        'difference is the whole of it',
    );
  });

  it('a descoped adjustment is named in both places that quote the pipeline', () => {
    const live = project({ id: 'p1', name: 'Atlas', clientEstimate: 100000 });
    const m = buildContractModel({
      projects: [live],
      official: official({
        grossPipelineByQuarter: new Map([['Q3.26', 100000]]),
        grossPipelineTotal: 100000,
        descopedByQuarter: new Map([['Q3.26', 30000]]),
        descopedTotal: 30000,
        netPipelineByQuarter: new Map([['Q3.26', 70000]]),
        netPipelineTotal: 70000,
        pipelineEstByProject: new Map([['p1', new Map([['Q3.26', 100000]])]]),
      }),
      cost: cost({
        projectCost: new Map([['p1', 60000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 60000]])]]),
      }),
      knownWoCodes: new Set(),
    });
    expect(m.quarterCap).toContain('Pipeline is net: €100,000 priced less €30,000 descoped.');
    // THE EXPOSURE IS GROSS AND THE HERO IS NET, so the cross-reference has to
    // say which. Claiming "the same figure is the net pipeline in the hero"
    // here would be a sentence that is right on the seed and wrong the moment
    // anything is descoped.
    expect(m.exposure).toBe(100000);
    expect(m.railFoot).toBe(
      'The same €100,000 is the gross pipeline; the hero shows €70,000 net, after €30,000 of ' +
        'descoped scope.',
    );
  });

  it('a rail of more than five lines does not claim that five of them foot', () => {
    const projects = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) =>
      project({ id: k, name: `P${k.toUpperCase()}`, clientEstimate: null }),
    );
    const costByQ = new Map(
      projects.map((p, i) => [p.id, new Map([['Q3.26', (7 - i) * 1000]])] as const),
    );
    const m = buildContractModel({
      projects,
      official: official({
        grossPipelineByQuarter: new Map([['Q3.26', 0]]),
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
      }),
      cost: cost({
        projectCost: new Map(projects.map((p, i) => [p.id, (7 - i) * 1000])),
        projectCostByQuarter: costByQ,
      }),
      knownWoCodes: new Set(),
    });
    // 7+6+5+4+3+2+1 = 28k, of which the top five are 7+6+5+4+3 = 25k.
    expect(m.exposure).toBe(28000);
    expect(m.asks).toHaveLength(5);
    expect(m.asksTotal).toBe(25000);
    expect(m.asksRestCount).toBe(2);
    expect(m.asksRest).toBe(3000);
    expect(m.railNote).toBe(
      'The five lines above come to €25,000 of the €28,000 unsigned; two further ' +
        'project-quarters carry the remaining €3,000.',
    );
  });

  it('an unsigned project-quarter carrying nothing is excluded and then counted', () => {
    const paying = project({ id: 'p1', name: 'Atlas' });
    // On a Work Order, so it is a covered part. The EMPTY one below is the
    // subject: a quarter somebody put a project in and never priced.
    const empty = project({ id: 'p2', name: 'Beacon' });
    const m = buildContractModel({
      projects: [paying, empty],
      official: official({
        grossPipelineByQuarter: new Map([['Q3.26', 0]]),
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
        // The roll-up registers Beacon's quarter as a pipeline part at €0.
        pipelineEstByProject: new Map([['p2', new Map([['Q3.26', 0]])]]),
      }),
      cost: cost({
        projectCost: new Map([['p1', 10000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 10000]])]]),
      }),
      knownWoCodes: new Set(),
    });
    // Beacon has neither cost nor estimate and no WO, so it is not a line of
    // the ledger at all — counting it would make "N project-quarters" a count
    // of rows somebody typed rather than a count of work.
    expect(m.partCount).toBe(1);
    expect(m.asks).toHaveLength(1);
    expect(m.emptyParts).toBe(0);
    expect(m.railNote).toBe(
      'One line above foots to €10,000, which is the unsigned column of the ledger.',
    );
  });

  it('an orphan Work Order code is surfaced rather than lost', () => {
    const p = project({ id: 'p1', name: 'Atlas', woByQuarter: { 'Q3.26': 'SOW-A1' } });
    const m = buildContractModel({
      projects: [p],
      official: official({
        sows: [
          {
            code: 'SOW-A1',
            estimateComputed: 0,
            credit: 0,
            override: null,
            effective: 0,
            estByQuarter: new Map(),
            projectCount: 1,
            order: 0,
          },
        ],
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
      }),
      cost: cost({
        projectCost: new Map([['p1', 10000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 10000]])]]),
        sowComputed: new Map([
          ['SOW-A1', 10000],
          ['SOW-GHOST', 4000],
        ]),
      }),
      knownWoCodes: new Set(['SOW-A1']),
    });
    expect(m.orphanWos).toEqual([{ code: 'SOW-GHOST', amount: 4000 }]);
  });

  it('a split-funded project is two rows and the caption reconciles the count', () => {
    const p = project({
      id: 'p1',
      name: 'Atlas',
      fundingSource: 'EOS Core',
      fundingSplit: { secondarySource: 'D&A', secondaryPct: 25 },
      woByQuarter: { 'Q3.26': 'SOW-A1' },
    });
    const m = buildContractModel({
      projects: [p],
      official: official({ netPipelineByQuarter: new Map([['Q3.26', 0]]) }),
      cost: cost({
        projectCost: new Map([['p1', 100000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 100000]])]]),
      }),
      knownWoCodes: new Set(['SOW-A1']),
    });
    expect(m.funding.map((f) => money(f.amount))).toEqual([75000, 0, 0, 25000]);
    expect(m.projectCount).toBe(1);
    expect(m.fundingRowCount).toBe(2);
    expect(m.fundCap).toContain(
      'One project is split across two sources, which is why the project column comes to 2 ' +
        'and not 1.',
    );
  });
});

describe('footingShares', () => {
  // THE WHOLE POINT IS THE CASE NAIVE ROUNDING GETS WRONG. Four equal shares
  // of three are 33.333…, which rounds to 33.3 four times and foots to 99.9 —
  // under a caption that claims 100. Largest remainder is what makes the
  // claim producible instead of hopeful.
  it('always foots to exactly 100.0', () => {
    for (const amounts of [
      [1, 1, 1],
      [1, 1, 1, 1, 1, 1, 1],
      [300080, 95000, 66050, 157350],
      [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      [999999, 1],
    ]) {
      const total = amounts.reduce((s, a) => s + a, 0);
      const shares = footingShares(amounts, total);
      expect(Math.round(shares.reduce((s, x) => s + x, 0) * 10) / 10).toBe(100);
    }
  });

  it('is all zeros when there is nothing to share', () => {
    expect(footingShares([0, 0, 0], 0)).toEqual([0, 0, 0]);
  });

  // ONE DECIMAL, ALWAYS, INCLUDING THE ZERO. `0` rendering as `0` next to
  // `523.5` breaks the decimal point as an optical anchor, which is the only
  // reason the column drops its currency symbol in the first place.
  it('always shows one decimal, so the point is a fixed anchor down a column', () => {
    expect([0, 523480, 95000, 618480, 1501600, -1200].map(thousands)).toEqual([
      '0.0',
      '523.5',
      '95.0',
      '618.5',
      '1,501.6',
      '-1.2',
    ]);
  });

  it('agrees with naive rounding on the seed, which is why nothing moved', () => {
    expect(footingShares([300080, 95000, 66050, 157350], 618480)).toEqual([48.5, 15.4, 10.7, 25.4]);
  });
});
