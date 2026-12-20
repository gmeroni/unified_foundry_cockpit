// Every sentence this screen prints is a claim about the store, and a claim is
// the one kind of output that is worthless if it is wrong — it looks correct
// in every screenshot ever taken of it. So the claims are tested, including
// the branches nobody looks at: a card with no skills, a card whose premium
// rate is below its simple one, a horizon with nothing overridden.
//
// THE FIRST CASE IS db/seed.sql, FIGURE FOR FIGURE, and that is deliberate.
// design/mockups/06-data-stripi.html asserts four things about this data that
// are false of it — Demand Analyst is the only REMOVABLE profile rather than
// the only locked one, the card saves, the threshold is a quarterly pool, and
// the horizon is three months rather than fifteen. Pinning the seed is what
// makes "eight profiles cannot be removed" a thing this code DERIVES instead
// of a thing a mockup asserted and an app copied.

import { describe, expect, it } from 'vitest';
import type {
  BusinessDayOverride,
  EstimateRow,
  Project,
  RateConfig,
  Resource,
  SkillProfile,
  Sow,
} from '@/domain/types';
import { PANELS, buildDataModel, currencySymbol, listPhrase } from './dataModel';
import { countWord } from '@/lib/words';

const RATES: RateConfig = {
  currency: 'EUR',
  baselineThresholdMD: 400,
  baselineRate: 800,
  flexSimpleRate: 500,
  flexPremiumRate: 1100,
  newFlexSimpleRate: 380,
  newFlexPremiumRate: 900,
};

// db/seed.sql's nine profiles, in its order, with its premium flags.
const SEED_SKILLS: Array<[string, boolean]> = [
  ['Solution Architect', false],
  ['Senior Engineer', false],
  ['Engineer', true],
  ['Junior Engineer', true],
  ['Data Engineer', false],
  ['Platform Engineer', false],
  ['Test Engineer', false],
  ['Squad Coordinator', false],
  ['Demand Analyst', true],
];

const skills = (): SkillProfile[] =>
  SEED_SKILLS.map(([name, premiumFlex], i) => ({
    id: `sk-0${i + 1}`,
    name,
    premiumFlex,
    order: i,
  }));

/** The seed's people-per-skill: 1,1,1,1,2,3,2,1,0 — twelve in all. */
const SEED_PEOPLE = [1, 1, 1, 1, 2, 3, 2, 1, 0];
/** The seed's estimate rows per skill: 7,1,1,1,6,6,6,1,0 — twenty-nine. */
const SEED_ROWS = [7, 1, 1, 1, 6, 6, 6, 1, 0];

function spread(counts: number[], make: (skillId: string, n: number) => void): void {
  counts.forEach((n, i) => {
    for (let k = 0; k < n; k++) make(`sk-0${i + 1}`, k);
  });
}

const resources = (counts = SEED_PEOPLE): Resource[] => {
  const out: Resource[] = [];
  spread(counts, (skillProfileId, k) =>
    out.push({
      id: `${skillProfileId}-p${k}`,
      name: `Person ${out.length}`,
      area: 'Governance',
      skillProfileId,
      order: out.length,
    }),
  );
  return out;
};

const estimateRows = (counts = SEED_ROWS): EstimateRow[] => {
  const out: EstimateRow[] = [];
  spread(counts, (skillProfileId, k) =>
    out.push({
      id: `${skillProfileId}-r${k}`,
      projectId: 'prj-01',
      roleLabel: 'Role',
      skillProfileId,
      order: out.length,
      rateOverride: null,
    }),
  );
  return out;
};

const project = (id: string, wo: Record<string, string>, over: Partial<Project> = {}): Project => ({
  id,
  name: id,
  description: '',
  order: 0,
  createdAt: '2026-03-02T09:00:00.000Z',
  fundingSource: 'EOS Core',
  fundingSplit: null,
  estimateMonths: ['2026-07', '2026-08', '2026-09'],
  woByQuarter: wo,
  descoped: false,
  clientEstimate: null,
  creditWo: null,
  archived: false,
  manualRank: null,
  ...over,
});

/** The seed: five on SOW-B2, one on SOW-A1, two contracted to nothing. */
const SEED_PROJECTS: Project[] = [
  project('prj-01', { 'Q3.26': 'SOW-B2' }),
  project('prj-02', { 'Q3.26': 'SOW-B2' }),
  project('prj-03', { 'Q3.26': 'SOW-B2' }),
  project('prj-04', { 'Q3.26': 'SOW-B2' }),
  project('prj-05', { 'Q3.26': 'SOW-B2' }),
  project('prj-06', {}),
  project('prj-07', {}),
  project('prj-08', { 'Q3.26': 'SOW-A1' }),
];

const SEED_SOWS: Sow[] = [
  { code: 'SOW-A1', order: 0 },
  { code: 'SOW-B2', order: 1 },
];

const SEED_OVERRIDES: BusinessDayOverride[] = [
  { monthKey: '2026-07', businessDays: 23 },
  { monthKey: '2026-08', businessDays: 21 },
  { monthKey: '2026-09', businessDays: 22 },
];

function build(over: Partial<Parameters<typeof buildDataModel>[0]> = {}) {
  return buildDataModel({
    skills: skills(),
    resources: resources(),
    estimateRows: estimateRows(),
    projects: SEED_PROJECTS,
    sows: SEED_SOWS,
    projectNames: [],
    rateConfig: RATES,
    businessDayOverrides: SEED_OVERRIDES,
    months: ['2026-07', '2026-08', '2026-09'],
    cost: { baselineValue: 1_234_000, flexValue: 0 },
    ...over,
  });
}

describe('the counts, against db/seed.sql', () => {
  it('reads nine profiles, three of them premium flex, holding twelve people', () => {
    const m = build();
    expect(m.skillCount).toBe(9);
    expect(m.premiumFlexCount).toBe(3);
    expect(m.peopleTotal).toBe(12);
    expect(m.skills.map((s) => s.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('counts five distinct day rates, €380 to €1,100', () => {
    const m = build();
    expect(m.rateCount).toBe(5);
    expect(m.rateSpan).toEqual({ min: 380, max: 1100 });
  });

  it('counts two Work Orders carrying six of eight projects', () => {
    const m = build();
    expect(m.sowCount).toBe(2);
    expect(m.sows.map((s) => [s.code, s.projects, s.assignments])).toEqual([
      ['SOW-A1', 1, 1],
      ['SOW-B2', 5, 5],
    ]);
    expect(m.contractedProjects).toBe(6);
    expect(m.projectCount).toBe(8);
  });

  it('carries each Work Order owner and term through to its registry row', () => {
    const m = build({
      sows: [
        {
          code: 'SOW-A1',
          order: 0,
          owner: 'Ava Lindqvist',
          startDate: '2026-01-01',
          endDate: '2026-09-30',
        },
        { code: 'SOW-B2', order: 1, owner: null, endDate: null },
      ],
    });
    // null and absent are the same "not stated" on the row.
    expect(m.sows.map((s) => [s.code, s.owner, s.startDate, s.endDate])).toEqual([
      ['SOW-A1', 'Ava Lindqvist', '2026-01-01', '2026-09-30'],
      ['SOW-B2', undefined, undefined, undefined],
    ]);
  });

  it('leaves an archived project out of every project figure', () => {
    const m = build({
      projects: [...SEED_PROJECTS, project('prj-09', { 'Q3.26': 'SOW-A1' }, { archived: true })],
    });
    expect(m.projectCount).toBe(8);
    expect(m.sows.find((s) => s.code === 'SOW-A1')?.projects).toBe(1);
  });
});

describe('what the mockup got backwards', () => {
  // The board's footnote says Demand Analyst "cannot be removed and cannot
  // leave premium flex: three estimates still ask for it". On the real seed it
  // is the ONE profile nothing names.
  it('locks the eight profiles in use and frees Demand Analyst', () => {
    const m = build();
    const removable = m.skills.filter((s) => s.removable).map((s) => s.name);
    expect(removable).toEqual(['Demand Analyst']);
    expect(m.lockedSkillCount).toBe(8);
    expect(m.skillFootnote).toContain('Eight profiles cannot be removed');
    expect(m.skillFootnote).not.toContain('Demand Analyst');
  });

  it('says what holds each locked profile, in people and rows', () => {
    const m = build();
    const sa = m.skills[0];
    expect(sa.name).toBe('Solution Architect');
    expect(sa.heldBy).toBe('one person and seven estimate rows');
    expect(m.skills[8].heldBy).toBeNull();
  });

  it('does not claim the seed rate card is invalid', () => {
    expect(build().issues).toEqual([]);
  });
});

describe('rate anomalies', () => {
  it('names a premium rate that sits below its own simple rate, per era', () => {
    const m = build({ rateConfig: { ...RATES, newFlexPremiumRate: 90 } });
    expect(m.issues).toHaveLength(1);
    expect(m.issues[0].field).toBe('newFlexPremiumRate');
    expect(m.issues[0].detail).toContain('€90');
    expect(m.issues[0].detail).toContain('€380');
  });

  // THE BANNER MUST NOT SAY THE CARD WILL NOT SAVE. Nothing in
  // state/validation.ts orders the rates and autosave writes on blur, so a
  // reader told the card is held unwritten would leave it mispriced believing
  // nothing had happened.
  it('never claims the card is refused', () => {
    const m = build({ rateConfig: { ...RATES, newFlexPremiumRate: 90 } });
    expect(m.issues[0].detail).toContain('it will save');
    expect(m.headline).not.toMatch(/will not save|unwritten|blocked/i);
  });

  it('flags a zero rate separately from an inversion', () => {
    const m = build({ rateConfig: { ...RATES, baselineRate: 0 } });
    expect(m.issues.map((i) => i.kind)).toEqual(['zero']);
    expect(m.issues[0].field).toBe('baselineRate');
  });
});

describe('the rate ladder', () => {
  it('lists every distinct rate ascending, with its era', () => {
    const m = build();
    expect(m.ladder.map((r) => [r.amount, r.tier, r.legacy])).toEqual([
      ['€380', 'Flex simple', false],
      ['€500', 'Flex simple', true],
      ['€800', 'Baseline', false],
      ['€900', 'Flex premium', false],
      ['€1,100', 'Flex premium', true],
    ]);
  });

  // A FLEX RATE BELOW THE BASELINE IS NOT AN ERROR AND IS NOT WARNED ABOUT.
  // The seed has two of them, and the ladder is the only place on the screen
  // where a reader can see it — six fields in two fieldsets cannot show an
  // ordering.
  it('puts the seed two flex rungs below the baseline rung', () => {
    const m = build();
    const baseline = m.ladder.findIndex((r) => r.tier === 'Baseline');
    expect(baseline).toBe(2);
    expect(m.issues).toEqual([]);
  });

  it('collapses a pair whose halves are equal into one rung with no era', () => {
    const m = build({
      rateConfig: { ...RATES, newFlexSimpleRate: 500, newFlexPremiumRate: 1100 },
    });
    expect(m.rateCount).toBe(3);
    expect(m.ladder.every((r) => !r.legacy)).toBe(true);
  });
});

describe('business days', () => {
  it('groups the horizon by quarter and keeps the calendar count beside the override', () => {
    const m = build();
    expect(m.quarters).toHaveLength(1);
    const q = m.quarters[0];
    expect(q.quarterKey).toBe('Q3.26');
    expect(q.months.map((x) => x.label)).toEqual(['Jul 26', 'Aug 26', 'Sep 26']);
    // MEASURED, NOT ASSUMED, AND THE READING IS THE FINDING. Jul 2026 holds
    // 23 Mon–Fri days, Aug 21, Sep 22 — and db/seed.sql's three overrides are
    // 23 / 21 / 22. Every one of them is set to exactly the count it
    // replaces, so the seed has three overridden months and moves nothing.
    expect(q.months.map((x) => x.calendar)).toEqual([23, 21, 22]);
    expect(q.months.map((x) => x.effective)).toEqual([23, 21, 22]);
    expect(q.months.map((x) => x.delta)).toEqual([0, 0, 0]);
    expect(m.overriddenCount).toBe(3);
    expect(m.movedCount).toBe(0);
    expect(q.note).toBe('all three set by hand');
    expect(m.daysFootnote).toContain('the override changes nothing');
  });

  it('spans quarters when the horizon does', () => {
    const m = build({
      months: ['2026-08', '2026-09', '2026-10', '2027-01'],
      businessDayOverrides: [],
    });
    expect(m.quarters.map((q) => q.quarterKey)).toEqual(['Q3.26', 'Q4.26', 'Q1.27']);
    expect(m.quarters.map((q) => q.months.length)).toEqual([2, 1, 1]);
    expect(m.quarters.every((q) => q.note === 'on the calendar')).toBe(true);
    expect(m.overriddenCount).toBe(0);
    expect(m.calendarDays).toBe(m.effectiveDays);
    expect(m.daysFootnote).toContain('the calendar, untouched');
  });
});

describe('an override that actually moves the count', () => {
  it('names how many moved, not how many exist', () => {
    const m = build({
      businessDayOverrides: [
        { monthKey: '2026-07', businessDays: 23 },
        { monthKey: '2026-08', businessDays: 15 },
        { monthKey: '2026-09', businessDays: 22 },
      ],
    });
    expect(m.overriddenCount).toBe(3);
    expect(m.movedCount).toBe(1);
    expect(m.effectiveDays).toBe(60);
    expect(m.calendarDays).toBe(66);
    expect(m.daysFootnote).toContain('One of three overridden months moves the count');
  });
});

describe('the inert controls', () => {
  // The band's note states a NUMBER, and a number a reader can count on the
  // page has to be the number the page draws.
  it('counts the blocked removals, the ends of each reorder and the dead clears', () => {
    const m = build();
    expect(m.inert).toEqual({ removals: 8, reorderEnds: 4, clears: 0, total: 12 });
    expect(m.bandNote).toContain('Twelve controls are switched off');
    expect(m.bandNote).toContain('eight blocked removals');
  });

  it('counts a month with no override as a dead Clear', () => {
    const m = build({ businessDayOverrides: [] });
    expect(m.inert.clears).toBe(3);
    expect(m.inert.total).toBe(15);
  });

  it('says every control is live when nothing is in the way', () => {
    const m = build({
      resources: [],
      estimateRows: [],
      skills: [],
      sows: [],
      businessDayOverrides: SEED_OVERRIDES,
    });
    expect(m.inert.total).toBe(0);
    expect(m.bandNote).toContain('Every control on the page is live.');
  });
});

describe('the prose', () => {
  it('asserts the settled claim when nothing is wrong', () => {
    expect(build().headline).toBe(
      'Nine skills and five day rates price all eight projects in the plan.',
    );
  });

  it('leads with the anomaly when there is one', () => {
    const m = build({ rateConfig: { ...RATES, newFlexPremiumRate: 90 } });
    expect(m.headline).toBe('One rate on this card prices work the wrong way round.');
  });

  it('pluralises the anomaly headline', () => {
    const m = build({
      rateConfig: { ...RATES, newFlexPremiumRate: 90, flexPremiumRate: 10 },
    });
    expect(m.issues).toHaveLength(2);
    expect(m.headline).toBe('Two rates on this card price work the wrong way round.');
  });

  it('does not claim a superlative over an empty store', () => {
    const m = build({ skills: [], resources: [], estimateRows: [], projects: [], sows: [] });
    expect(m.headline).toBe(
      'Nothing is configured yet, so no screen in the cockpit has anything to group by.',
    );
    expect(m.bandClaim).toBe('Nothing here is set, and five screens are waiting on it.');
    expect(m.lede).not.toContain('undefined');
    expect(m.lede).not.toContain('NaN');
  });

  it('names the flex tier as dormant when the pool has never been crossed', () => {
    const m = build();
    expect(m.rateFootnote).toContain('No project reaches the flex tier');
    expect(m.rateFootnote).toContain('400 man-day quarterly pool');
  });

  it('switches to the measured split once flex is actually charged', () => {
    const m = build({ cost: { baselineValue: 1_000_000, flexValue: 42_000 } });
    expect(m.rateFootnote).toContain('€42,000 at a flex rate');
    expect(m.rateFootnote).not.toContain('No project reaches');
  });

  it('warns that removing a Work Order takes its value out of the contract total', () => {
    expect(build().sowFootnote).toContain('loses its value');
  });

  it('counts the uncontracted projects in the registry footnote', () => {
    expect(build().sowFootnote).toContain('Two projects are contracted to nothing at all');
    const all = build({ projects: SEED_PROJECTS.map((p) => project(p.id, { 'Q3.26': 'SOW-A1' })) });
    expect(all.sowFootnote).toContain('Every project is contracted');
  });

  // Each panel on screen has an entry in the rail's table of contents, and the
  // eyebrow counts the same array. A seventh panel cannot arrive half-registered.
  it('counts the panels from the array that renders them', () => {
    expect(build().eyebrow).toBe('Financials settings · 6 panels · shared, not per-user');
    expect(build().railNote).toMatch(/^These six panels are shared state\./);
  });

  // The DevOps conversion is Delivery Monitor's setting now (/plans/settings).
  // Numbered here, it would be a ToC entry pointing at nothing on this page.
  it('lists no DevOps conversion panel, and numbers the rest without a gap', () => {
    expect(PANELS.map((p) => p.id)).not.toContain('devops-conversion');
    expect(PANELS.map((p) => p.n)).toEqual(['01', '02', '03', '04', '05', '06']);
  });
});

describe('the small pure helpers', () => {
  it('words the counts it has words for and digits the rest', () => {
    expect(countWord(0)).toBe('no');
    expect(countWord(1)).toBe('one');
    expect(countWord(12)).toBe('twelve');
    expect(countWord(13)).toBe('13');
  });

  it('joins a list the way a sentence does', () => {
    expect(listPhrase([])).toBe('');
    expect(listPhrase(['a'])).toBe('a');
    expect(listPhrase(['a', 'b'])).toBe('a and b');
    expect(listPhrase(['a', 'b', 'c'])).toBe('a, b and c');
  });

  // `rateConfig.currency` is a free string and nothing validates it past "is a
  // string", so Intl throws on it for real. The code itself is the fallback,
  // which is what the person who typed it will recognise.
  it('falls back to the code when Intl does not know the currency', () => {
    expect(currencySymbol('EUR')).toBe('€');
    expect(currencySymbol('not a currency')).toBe('not a currency');
    expect(currencySymbol('')).toBe('');
  });
});
