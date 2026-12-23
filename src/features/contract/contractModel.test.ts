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
  hasNoQuarter,
  placeByTerm,
  signedPct,
  thousands,
  type ContractModel,
  type ContractModelInput,
} from './contractModel';

// A FIXED DAY, NOT THE CLOCK: which Work Orders are archived is a fact about the
// date, and a test that read it would change its answer when the seed's dates
// stop being in the past.
const TODAY = '2026-11-25';

const seed: AppState = seedState();
const seedCost = computeCost(seed);
const seedOfficial = deriveOfficialContract(seed, seedCost);

const seedModel = buildContractModel({
  projects: seed.projects,
  official: seedOfficial,
  cost: seedCost,
  knownWoCodes: new Set(seed.sows.map((s) => s.code)),
  sows: seed.sows,
  today: TODAY,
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
      expect(q.covered + q.unsigned).toBe(q.parts);
    }
    const sum = (f: (q: (typeof seedModel.quarters)[number]) => number): number =>
      money(seedModel.quarters.reduce((s, q) => s + f(q), 0));
    expect(sum((q) => q.contracted)).toBe(money(seedModel.contracted));
    expect(sum((q) => q.pipeline)).toBe(money(seedModel.netPipeline));
    expect(sum((q) => q.total)).toBe(money(seedModel.portfolio));
  });

  it('the Work Order table foots, archived rows included', () => {
    expect(
      seedModel.sows.map((s) => ({
        code: s.code,
        projectCount: s.projectCount,
        estimate: money(s.estimate),
        effective: money(s.effective),
        overridden: s.overridden,
        closed: s.closed,
      })),
    ).toEqual([
      {
        code: 'SOW-A1',
        projectCount: 1,
        estimate: 0,
        effective: 0,
        overridden: false,
        closed: true,
      },
      {
        code: 'SOW-B2',
        projectCount: 5,
        estimate: 0,
        effective: 0,
        overridden: false,
        closed: false,
      },
    ]);
    // Row by row: effective is the override, or estimate less credit.
    for (const s of seedModel.sows) {
      expect(money(s.effective)).toBe(money(s.override ?? s.estimate - s.credit));
    }
    // The column: Σ effective IS the Contracted figure in the banner, and a
    // closed Work Order is in it — the archive hides a row, not a euro.
    expect(money(seedModel.sowEffectiveTotal)).toBe(money(seedModel.contracted));
    expect(seedModel.closedCount).toBe(1);
    // The cost basis still splits in two, and the two halves are the whole.
    const woCost = seedModel.costContracted;
    expect(money(woCost + seedModel.costPipeline)).toBe(money(seedModel.costTotal));
    // Distinct projects on a Work Order: six of the eight, the other two are
    // the rail's whole exposure.
    expect(seedModel.woProjectCount).toBe(6);
    expect(seedModel.woProjectCount + 2).toBe(seedModel.projectCount);
  });

  it('carries the owner and the term, and archives on the end date only', () => {
    const [a1, b2] = seedModel.sows;
    // INVENTED NAMES, so a pin on them is safe in a public seed. What is pinned
    // is the SHAPE: an owner string, a term in words, a closed flag.
    expect(typeof a1.owner).toBe('string');
    expect(a1.term).toMatch(/\d{4}/);
    expect(a1.closed).toBe(true);
    expect(b2.closed).toBe(false);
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
    // The funding band and the banner's cost bar are the SAME cost, cut two ways.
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
      {
        projectName: 'Fathom Analytics',
        quarterKey: 'Q3.26',
        amount: 54450,
        share: 0.573,
        basis: 'cost',
      },
      {
        projectName: 'Girder Refresh',
        quarterKey: 'Q3.26',
        amount: 40550,
        share: 0.427,
        basis: 'cost',
      },
    ]);
    expect(money(seedModel.exposure)).toBe(95000);
    expect(money(seedModel.asksTotal)).toBe(money(seedModel.exposure));
    expect(seedModel.asksRestCount).toBe(0);
    expect(money(seedModel.asksRest)).toBe(0);
    expect(seedModel.emptyParts).toBe(0);
    // The rail's total IS the internal cost outside a Work Order, which is
    // what `railFoot` says in words.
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
    expect(seedModel.bannerTitle).toBe(
      'Every official figure on this page is zero. The work is not.',
    );
    expect(seedModel.bannerDetail).toBe(
      'Contracted and pipeline are read from each project’s client estimate. Eight of eight ' +
        'projects have none, so the ledger foots to €0. The same work costs €618,480 to ' +
        'deliver — €523,480 of it inside a Work Order and €95,000 outside one — and that is ' +
        'the figure the funding band splits.',
    );
  });

  it('pins the band and its footing caption', () => {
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
  });

  it('pins the Work Order and funding heads and captions', () => {
    expect(seedModel.woClaim).toBe('No Work Order has an estimate behind it.');
    expect(seedModel.woCap).toBe(
      'Every estimate is €0, so every value is €0: the Work Orders exist and nothing has been ' +
        'priced into them. That is the whole of why the banner reads zero. One closed order ' +
        'is in the archive and the footer includes it.',
    );
    expect(seedModel.fundClaim).toBe(
      'EOS Core is the largest source at 48.5%, and no single source funds half.',
    );
    expect(seedModel.fundCap).toBe(
      '€300,080 + €95,000 + €66,050 + €157,350 = €618,480, the internal cost in the banner, ' +
        'cut four ways. The shares are apportioned by largest remainder, so they foot to ' +
        'exactly 100%.',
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
      'The same €95,000 is the part of the internal cost that sits outside a Work Order.',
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
      sows: [],
      today: TODAY,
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
      sows: [],
      today: TODAY,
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
      sows: [],
      today: TODAY,
    });
    expect(m.sows[0].overridden).toBe(true);
    expect(m.overrideCount).toBe(1);
    expect(m.sowOverrideTotal).toBe(122300);
    expect(m.overrideDelta).toBe(22300);
    expect(m.woClaim).toBe('SOW-A1 is signed €22,300 above its own estimate.');
    expect(m.woCap).toContain(
      'One override replaces its row, and the contracted total is €122,300 — the €22,300 ' +
        'difference is the whole of it',
    );
  });

  // THE SENTENCE THAT USED TO NAME THE FIRST OVERRIDDEN ROW BESIDE THE SUM OF ALL
  // OF THEM. With one override that is the same number; with nine it attributed
  // eight Work Orders' money to one code.
  it('several overrides are not credited to the first one', () => {
    const row = (code: string, override: number | null, order: number) => ({
      code,
      estimateComputed: 100000,
      credit: 0,
      override,
      effective: override ?? 100000,
      estByQuarter: new Map([['Q3.26', 100000]]),
      projectCount: 1,
      order,
    });
    const m = buildContractModel({
      projects: [],
      official: official({
        sows: [row('SOW-A1', 120000, 0), row('SOW-B2', 90000, 1), row('SOW-C3', null, 2)],
        contractedTotal: 310000,
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
      }),
      cost: cost(),
      knownWoCodes: new Set(['SOW-A1', 'SOW-B2', 'SOW-C3']),
      sows: [],
      today: TODAY,
    });
    expect(m.overrideCount).toBe(2);
    // +20,000 and −10,000: the sum is €10,000 above, and no single code owns it.
    expect(m.overrideDelta).toBe(10000);
    expect(m.woClaim).toBe('Two overrides put the contract €10,000 above the estimates.');
    expect(m.woClaim).not.toContain('SOW-A1');
  });

  // THE TERM COMES FROM THE REGISTRY, THE MONEY FROM THE ROLL-UP, AND ARCHIVING
  // IS THE END DATE AND NOTHING ELSE.
  it('closes a Work Order on its end date, and only on its end date', () => {
    const line = (code: string, order: number) => ({
      code,
      estimateComputed: 50000,
      credit: 0,
      override: null,
      effective: 50000,
      estByQuarter: new Map([['Q3.26', 50000]]),
      projectCount: 0,
      order,
    });
    const m = buildContractModel({
      projects: [],
      official: official({
        sows: [line('PAST', 0), line('TODAY', 1), line('FUTURE', 2), line('UNDATED', 3)],
        contractedTotal: 200000,
        netPipelineByQuarter: new Map([['Q3.26', 0]]),
      }),
      cost: cost(),
      knownWoCodes: new Set(['PAST', 'TODAY', 'FUTURE', 'UNDATED']),
      sows: [
        { code: 'PAST', owner: 'Ava Test', startDate: '2026-01-01', endDate: '2026-11-24' },
        { code: 'TODAY', owner: null, startDate: null, endDate: TODAY },
        { code: 'FUTURE', owner: 'Ava Test', startDate: null, endDate: '2027-03-31' },
        { code: 'UNDATED', owner: '', startDate: null, endDate: null },
      ],
      today: TODAY,
    });
    expect(m.sows.map((s) => [s.code, s.closed])).toEqual([
      ['PAST', true],
      // The end date itself is still the last day of the term.
      ['TODAY', false],
      ['FUTURE', false],
      // No end date is open: the honest default for an order nobody has dated.
      ['UNDATED', false],
    ]);
    expect(m.closedCount).toBe(1);
    // An empty owner is an absent one.
    expect(m.sows.map((s) => s.owner)).toEqual(['Ava Test', null, 'Ava Test', null]);
    // The archive hides a row and not a euro: closed money is in every total.
    expect(m.sowEffectiveTotal).toBe(200000);
    expect(m.woCap).toContain('One closed order is in the archive and the footer includes it.');
  });

  it('says why the Projects footer is smaller than the rows when a project is on two orders', () => {
    const a = project({
      id: 'p1',
      name: 'Atlas',
      estimateMonths: ['2026-07', '2026-10'],
      woByQuarter: { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-B2' },
    });
    const row = (code: string, order: number) => ({
      code,
      estimateComputed: 10000,
      credit: 0,
      override: null,
      effective: 10000,
      estByQuarter: new Map([['Q3.26', 10000]]),
      projectCount: 1,
      order,
    });
    const m = buildContractModel({
      projects: [a],
      official: official({
        quarterKeys: ['Q3.26', 'Q4.26'],
        sows: [row('SOW-A1', 0), row('SOW-B2', 1)],
        contractedTotal: 20000,
        netPipelineByQuarter: new Map([
          ['Q3.26', 0],
          ['Q4.26', 0],
        ]),
      }),
      cost: cost({
        projectCost: new Map([['p1', 8000]]),
        projectCostByQuarter: new Map([
          [
            'p1',
            new Map([
              ['Q3.26', 4000],
              ['Q4.26', 4000],
            ]),
          ],
        ]),
      }),
      knownWoCodes: new Set(['SOW-A1', 'SOW-B2']),
      sows: [],
      today: TODAY,
    });
    expect(m.woProjectCount).toBe(1);
    expect(m.sows.map((s) => s.projectCount)).toEqual([1, 1]);
    expect(m.woCap).toContain(
      'One project sits on more than one Work Order, which is why the rows add to 2 and the ' +
        'footer prints 1.',
    );
  });

  it('claims the funding total equals the banner cost only when it does', () => {
    const p = project({ id: 'p1', name: 'Atlas', woByQuarter: { 'Q3.26': 'SOW-A1' } });
    const m = buildContractModel({
      projects: [p],
      official: official({ netPipelineByQuarter: new Map([['Q3.26', 0]]) }),
      // The project's whole cost is 100k but only 60k of it falls in the horizon.
      cost: cost({
        projectCost: new Map([['p1', 100000]]),
        projectCostByQuarter: new Map([['p1', new Map([['Q3.26', 60000]])]]),
      }),
      knownWoCodes: new Set(['SOW-A1']),
      sows: [],
      today: TODAY,
    });
    expect(m.fundingTotal).toBe(100000);
    expect(m.costTotal).toBe(60000);
    expect(m.fundCap).not.toContain('the internal cost in the banner');
    expect(m.fundCap).toContain(
      'The banner measures €60,000 in the horizon, so the two differ by €40,000',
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
      sows: [],
      today: TODAY,
    });
    expect(m.quarterCap).toContain('Pipeline is net: €100,000 priced less €30,000 descoped.');
    // THE EXPOSURE IS GROSS AND THE BANNER IS NET, so the cross-reference has to
    // say which. Claiming "the same figure is the net pipeline in the banner"
    // here would be a sentence that is right on the seed and wrong the moment
    // anything is descoped.
    expect(m.exposure).toBe(100000);
    expect(m.railFoot).toBe(
      'The same €100,000 is the gross pipeline; the banner shows €70,000 net, after €30,000 of ' +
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
      sows: [],
      today: TODAY,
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
      sows: [],
      today: TODAY,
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
      sows: [],
      today: TODAY,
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
      sows: [],
      today: TODAY,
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

// ---------------------------------------------------------------------------
// The year ledger
// ---------------------------------------------------------------------------
//
// THE ROWS MUST FOOT TO THE BANNER ON EVERY SHAPE, so every fixture below ends
// by asserting it. A year is its quarters plus the lump sums its Work Orders'
// terms place in it, and No year is a residual; the identity is the contract,
// and the figures are only how a given store meets it.

/** Σ years + No year, contracted and pipeline, against the banner's own figures. */
function expectYearsFoot(m: ContractModel): void {
  const sumOf = (pick: (x: { contracted: number; pipeline: number }) => number): number =>
    m.years.reduce((s, y) => s + pick(y), 0) + (m.noYear ? pick(m.noYear) : 0);
  expect(money(sumOf((x) => x.contracted))).toBe(money(m.contracted));
  expect(money(sumOf((x) => x.pipeline))).toBe(money(m.netPipeline));
  expect(money(sumOf((x) => x.contracted + x.pipeline))).toBe(money(m.portfolio));
}

describe('placeByTerm — a lump sum spread over its term', () => {
  it('a term inside one year puts the whole of it in that year', () => {
    expect(placeByTerm(350_000, { startDate: '2026-01-01', endDate: '2026-12-31' })).toEqual(
      new Map([[2026, 350_000]]),
    );
  });

  it('a term across two years splits by months covered, inclusive', () => {
    // Nov, Dec | Jan, Feb: four months, two each side.
    expect(placeByTerm(40_000, { startDate: '2026-11-15', endDate: '2027-02-10' })).toEqual(
      new Map([
        [2026, 20_000],
        [2027, 20_000],
      ]),
    );
  });

  it('a term across three years gives the middle year all twelve months', () => {
    // Dec 2025 + 12 months of 2026 + Jan 2027 = 14 months.
    const out = placeByTerm(140_000, { startDate: '2025-12-01', endDate: '2027-01-31' });
    expect(out).toEqual(
      new Map([
        [2025, 10_000],
        [2026, 120_000],
        [2027, 10_000],
      ]),
    );
  });

  it('one date places the whole of it in that date’s year', () => {
    expect(placeByTerm(60_000, { startDate: '2026-03-01' })).toEqual(new Map([[2026, 60_000]]));
    expect(placeByTerm(60_000, { endDate: '2027-01-31', startDate: null })).toEqual(
      new Map([[2027, 60_000]]),
    );
  });

  it('no date, or no readable date, places nothing', () => {
    expect(placeByTerm(60_000, {})).toBeNull();
    expect(placeByTerm(60_000, { startDate: null, endDate: null })).toBeNull();
    expect(placeByTerm(60_000, { startDate: 'soon', endDate: '2026-13-01' })).toBeNull();
  });

  it('an end before the start (a store older than the rule) falls back to the start', () => {
    expect(placeByTerm(10_000, { startDate: '2027-03-01', endDate: '2026-01-31' })).toEqual(
      new Map([[2027, 10_000]]),
    );
  });
});

describe('signedPct — 100 and 0 are only ever exact', () => {
  it('holds a near-total and a near-nothing inside 1..99', () => {
    expect(signedPct(99_999, 1)).toBe(99);
    expect(signedPct(1, 99_999)).toBe(1);
  });

  it('says 100 and 0 only when the other side is under half a euro', () => {
    expect(signedPct(100, 0)).toBe(100);
    expect(signedPct(100, 0.4)).toBe(100);
    expect(signedPct(0, 100)).toBe(0);
    expect(signedPct(20_000, 50_000)).toBe(29);
  });

  it('has nothing to say about nothing, or about a negative pipeline', () => {
    expect(signedPct(0, 0)).toBeNull();
    expect(signedPct(100, -40)).toBe(100);
  });
});

describe('contractModel — the year ledger on the seed', () => {
  it('one year, all zero, and it foots', () => {
    expect(seedModel.years).toEqual([
      {
        fiscalYear: 2026,
        label: 'FY26',
        contracted: 0,
        pipeline: 0,
        total: 0,
        quarterKeys: ['Q3.26'],
        lumpSumCodes: [],
      },
    ]);
    expect(seedModel.noYear).toBeNull();
    expect(seedModel.lumpSums).toEqual([]);
    expect(seedModel.contractedNoQuarter).toBe(0);
    expect(hasNoQuarter(seedModel)).toBe(false);
    expectYearsFoot(seedModel);
  });

  it('says why the year is zero rather than reading a share off it', () => {
    expect(seedModel.yearClaim).toBe('No year carries a price the client has agreed.');
    expect(seedModel.yearNote).toBe(
      'A year is the calendar year: the sum of its quarters in the table below, at client estimate.',
    );
    expect(seedModel.yearCap).toBe(
      'FY26 €0 = the €0 portfolio: €0 contracted and €0 pipeline, and every row foots the same ' +
        'way. All of it is €0 because no project carries a client estimate.',
    );
  });
});

describe('contractModel — the year ledger, lump sums and No year', () => {
  // THE LIVE STORE'S SHAPE IN MINIATURE: Work Orders written as lump sums with
  // no project behind them (WO01–03), next to one phased by its project's
  // estimate (WO08), and pipeline in the next year. WO01 has a 2026 term, WO03
  // runs Nov 2026 – Feb 2027, WO02 has no term at all.
  const lump = (code: string, effective: number, order: number) => ({
    code,
    estimateComputed: 0,
    credit: 0,
    override: effective,
    effective,
    estByQuarter: new Map<string, number>(),
    projectCount: 0,
    order,
  });
  const atlas = project({
    id: 'p1',
    name: 'Atlas',
    clientEstimate: 100_000,
    estimateMonths: ['2026-10'],
    woByQuarter: { 'Q4.26': 'WO08' },
  });
  const borealis = project({
    id: 'p2',
    name: 'Borealis',
    clientEstimate: 50_000,
    estimateMonths: ['2027-01'],
  });
  const m = buildContractModel({
    projects: [atlas, borealis],
    official: official({
      quarterKeys: ['Q4.26', 'Q1.27'],
      sows: [
        lump('WO01', 350_000, 0),
        lump('WO02', 60_000, 1),
        lump('WO03', 40_000, 2),
        {
          code: 'WO08',
          estimateComputed: 100_000,
          credit: 0,
          override: null,
          effective: 100_000,
          estByQuarter: new Map([['Q4.26', 100_000]]),
          projectCount: 1,
          order: 3,
        },
      ],
      contractedByQuarter: new Map([['Q4.26', 100_000]]),
      contractedTotal: 550_000,
      contractedUnphased: 450_000,
      grossPipelineByQuarter: new Map([['Q1.27', 50_000]]),
      grossPipelineTotal: 50_000,
      netPipelineByQuarter: new Map([
        ['Q4.26', 0],
        ['Q1.27', 50_000],
      ]),
      netPipelineTotal: 50_000,
      pipelineEstByProject: new Map([['p2', new Map([['Q1.27', 50_000]])]]),
    }),
    cost: cost({
      projectCost: new Map([
        ['p1', 80_000],
        ['p2', 40_000],
      ]),
      projectCostByQuarter: new Map([
        ['p1', new Map([['Q4.26', 80_000]])],
        ['p2', new Map([['Q1.27', 40_000]])],
      ]),
    }),
    knownWoCodes: new Set(['WO01', 'WO02', 'WO03', 'WO08']),
    sows: [
      { code: 'WO01', startDate: '2026-01-01', endDate: '2026-12-31' },
      { code: 'WO02' },
      { code: 'WO03', startDate: '2026-11-01', endDate: '2027-02-28' },
      { code: 'WO08' },
    ],
    today: TODAY,
  });

  it('the quarter ledger draws a No quarter column worth exactly the lump sums', () => {
    expect(m.contractedNoQuarter).toBe(450_000);
    expect(m.pipelineNoQuarter).toBe(0);
    expect(hasNoQuarter(m)).toBe(true);
    expect(m.lumpSums).toEqual([
      { code: 'WO01', amount: 350_000, placed: true },
      { code: 'WO02', amount: 60_000, placed: false },
      { code: 'WO03', amount: 40_000, placed: true },
    ]);
  });

  it('each year is its quarters plus the lump sums its terms place in it', () => {
    expect(m.years).toEqual([
      {
        fiscalYear: 2026,
        label: 'FY26',
        // WO08's Q4.26 + WO01 whole + WO03's Nov and Dec.
        contracted: 470_000,
        pipeline: 0,
        total: 470_000,
        quarterKeys: ['Q4.26'],
        lumpSumCodes: ['WO01', 'WO03'],
      },
      {
        fiscalYear: 2027,
        label: 'FY27',
        // WO03's Jan and Feb; Borealis is the pipeline.
        contracted: 20_000,
        pipeline: 50_000,
        total: 70_000,
        quarterKeys: ['Q1.27'],
        lumpSumCodes: ['WO03'],
      },
    ]);
  });

  it('No year holds the Work Order with no term, and names it', () => {
    expect(m.noYear).toEqual({ contracted: 60_000, pipeline: 0, total: 60_000, codes: ['WO02'] });
    expectYearsFoot(m);
  });

  it('the claim reads each year’s own share', () => {
    expect(m.yearClaim).toBe('FY26 is fully signed; FY27 is 29% signed.');
  });

  it('the note says how the lump sums were placed, and what moves WO02', () => {
    expect(m.yearNote).toBe(
      'A year is the calendar year: the sum of its quarters in the table below, at client ' +
        'estimate. WO01 and WO03 have no project and so no quarter; they are placed by their ' +
        'term. WO02 has neither a quarter nor a term, so €60,000 sits in No year. Give it a ' +
        'term under Financials settings → Work Order registry and it moves into its year.',
    );
  });

  it('the caption is the identity, No year included', () => {
    expect(m.yearCap).toBe(
      'FY26 €470,000 + FY27 €70,000 + no year €60,000 = the €600,000 portfolio: €550,000 ' +
        'contracted and €50,000 pipeline, and every row foots the same way.',
    );
  });

  it('the quarter caption says what No quarter is and where each code went', () => {
    expect(m.quarterCap).toBe(
      'Contracted €550,000 plus pipeline €50,000 is the €600,000 portfolio, and every quarter ' +
        'column foots the same way. No quarter is €450,000 on WO01, WO02 and WO03, Work Orders ' +
        'with no project behind them to phase by; the year table above places WO01 and WO03 by ' +
        'term and holds WO02 in No year.',
    );
  });
});

describe('contractModel — the year ledger, the shapes between', () => {
  it('a lump sum on an unpriced portfolio is contract, and no caption calls it €0', () => {
    const m = buildContractModel({
      projects: [],
      official: official({
        sows: [
          {
            code: 'WO01',
            estimateComputed: 0,
            credit: 0,
            override: 350_000,
            effective: 350_000,
            estByQuarter: new Map(),
            projectCount: 0,
            order: 0,
          },
        ],
        contractedTotal: 350_000,
        contractedUnphased: 350_000,
      }),
      cost: cost(),
      knownWoCodes: new Set(['WO01']),
      sows: [{ code: 'WO01', startDate: '2026-02-01' }],
      today: TODAY,
    });
    expect(m.priced).toBe(false);
    expect(m.years.map((y) => [y.label, y.contracted])).toEqual([['FY26', 350_000]]);
    expect(m.noYear).toBeNull();
    expect(m.yearClaim).toBe('FY26 is fully signed: €350,000 on Work Orders.');
    expect(m.quarterCap).not.toContain('All three are €0');
    expect(m.quarterCap).toContain('the year table above places it by term.');
    expect(m.yearCap).not.toContain('All of it is €0');
    expectYearsFoot(m);
  });

  it('one year with pipeline left says how much is still open', () => {
    const m = buildContractModel({
      projects: [],
      official: official({
        contractedByQuarter: new Map([['Q3.26', 100_000]]),
        contractedTotal: 100_000,
        grossPipelineTotal: 50_000,
        netPipelineByQuarter: new Map([['Q3.26', 50_000]]),
        netPipelineTotal: 50_000,
      }),
      cost: cost(),
      knownWoCodes: new Set(),
      sows: [],
      today: TODAY,
    });
    expect(m.yearClaim).toBe('FY26 is 67% signed: €50,000 of it is still pipeline.');
    expect(m.noYear).toBeNull();
    expect(hasNoQuarter(m)).toBe(false);
    expectYearsFoot(m);
  });

  it('a lump sum with no term at all sits in No year, and the column waits for it', () => {
    const m = buildContractModel({
      projects: [],
      official: official({
        sows: [
          {
            code: 'WO02',
            estimateComputed: 0,
            credit: 0,
            override: 60_000,
            effective: 60_000,
            estByQuarter: new Map(),
            projectCount: 0,
            order: 0,
          },
        ],
        contractedTotal: 60_000,
        contractedUnphased: 60_000,
      }),
      cost: cost(),
      knownWoCodes: new Set(['WO02']),
      sows: [{ code: 'WO02' }],
      today: TODAY,
    });
    expect(m.years.map((y) => y.total)).toEqual([0]);
    expect(m.noYear?.codes).toEqual(['WO02']);
    expect(m.yearClaim).toBe('None of the portfolio has a year yet.');
    expect(m.quarterCap).toContain('the year table above holds it in No year until it has a term.');
    expectYearsFoot(m);
  });

  it('a residual nobody can name is still drawn, and the sentence does not guess', () => {
    // Contract phased to a quarter outside the horizon: in the total, in no
    // column, and caused by no lump sum.
    const m = buildContractModel({
      projects: [],
      official: official({
        contractedByQuarter: new Map([['Q1.28', 25_000]]),
        contractedTotal: 25_000,
      }),
      cost: cost(),
      knownWoCodes: new Set(),
      sows: [],
      today: TODAY,
    });
    expect(m.noYear).toEqual({ contracted: 25_000, pipeline: 0, total: 25_000, codes: [] });
    expect(m.quarterCap).toContain(
      'No quarter is €25,000 of the portfolio the horizon’s quarters do not hold.',
    );
    expect(m.yearNote).toContain(
      '€25,000 of the portfolio falls in no quarter of the horizon, so it sits in No year.',
    );
    expectYearsFoot(m);
  });
});
