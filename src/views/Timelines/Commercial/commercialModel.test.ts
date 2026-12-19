// The commercial model: headline variants, figures (dash, never 0), chips.

import { describe, expect, it } from 'vitest';
import type { TlCommercial } from '@/domain/timelines';
import {
  DASH,
  burnSeries,
  chips,
  figures,
  headline,
  panelFigures,
  quotedMd,
  woText,
} from './commercialModel';

type Burn = NonNullable<TlCommercial['burn']>;

const burn = (over: Partial<Burn> = {}): Burn => ({
  asOf: '2026-03-04',
  quotedMd: 120,
  backlogMd: 104,
  burnedMd: 58,
  inFlightMd: 4,
  headroomMd: 16,
  rateMdPerWeek: 6.5,
  rateSource: 'closed-dates',
  remainingMd: 46,
  forecastFinish: '2027-03-12',
  planEnd: '2027-02-19',
  slipWeeks: 3,
  actual: [
    { week: '2026-02-23', md: 10 },
    { week: '2026-03-02', md: 8 },
  ],
  planned: [{ week: '2026-02-23', md: 12 }],
  plannedToDateMd: 12,
  ...over,
});

const commercial = (b: Burn | null, over: Partial<TlCommercial> = {}): TlCommercial => ({
  quotations: [
    {
      id: 'q1',
      name: 'Harbour Intake',
      archived: false,
      descoped: false,
      woCurrentQuarter: 'WO06',
      quotedMd: 120,
      linkedBoardIds: ['b1'],
      quotedEur: 60000,
      woByQuarter: { 'Q1.26': 'WO06', 'Q2.26': '' },
      missing: false,
    },
  ],
  group: { nameKeys: [], otherBoardIds: [], otherProjectIds: [] },
  burn: b,
  plan: {
    plannedMd: 134,
    earnedMd: 61,
    missingEstimates: 0,
    boardPlannedMd: 120,
    leftMd: 59,
    overMd: 14,
  },
  devops: {},
  ...over,
});

describe('headline', () => {
  it('names the slip and its tone', () => {
    const h = headline(commercial(burn()), 'dMy');
    expect(h.text).toBe('Forecast finish 12 Mar 2027 · 3 weeks late vs plan');
    expect(h.slip).toBe('3 weeks late');
    expect(h.tone).toBe('late');
    const early = headline(commercial(burn({ slipWeeks: -1 })), 'dMy');
    expect(early.text).toBe('Forecast finish 12 Mar 2027 · 1 week early vs plan');
    expect(early.tone).toBe('early');
  });

  it('covers on plan and an undated board', () => {
    expect(headline(commercial(burn({ slipWeeks: 0 })), 'dMy').text).toBe(
      'Forecast finish 12 Mar 2027 · on plan',
    );
    expect(headline(commercial(burn({ slipWeeks: null, planEnd: null })), 'dMy').text).toBe(
      'Forecast finish 12 Mar 2027 · this board has no end date',
    );
  });

  it('falls back to headroom, over quote, nothing burned and no extract', () => {
    const noRate = {
      forecastFinish: null,
      slipWeeks: null,
      rateMdPerWeek: null,
      rateSource: 'none' as const,
    };
    expect(headline(commercial(burn(noRate)), 'dMy').text).toBe('Headroom 16 MD');
    expect(headline(commercial(burn({ ...noRate, headroomMd: -3.5 })), 'dMy').text).toBe(
      'Over quote by 3.5 MD',
    );
    expect(headline(commercial(burn({ ...noRate, backlogMd: 0, burnedMd: 0 })), 'dMy').text).toBe(
      'No DevOps effort matched yet · 120 MD quoted',
    );
    expect(headline(commercial(null), 'dMy').text).toBe('No DevOps extract imported yet');
  });
});

describe('figures', () => {
  it('labels each figure and gives its source', () => {
    const f = figures(commercial(burn()));
    expect(f.map((x) => [x.label, x.value])).toEqual([
      ['Quoted', '120 MD'],
      ['Planned', '134 MD'],
      ['Earned', '61 MD'],
      ['Burned', '58 MD'],
      ['Burn rate', '6.5 MD/week'],
    ]);
    expect(f[0].source).toBe('from 1 linked quotation');
  });

  it('prints an em dash, never 0, for what is unpriced or unknown', () => {
    const f = figures(
      commercial(burn({ quotedMd: null, rateMdPerWeek: null, rateSource: 'none', burnedMd: 0 })),
    );
    expect(f[0].value).toBe(DASH);
    expect(f[0].reason).toBe('not priced yet');
    expect(f[4].value).toBe(DASH);
    expect(f[3].value).toBe('0 MD');
    expect(figures(commercial(null))[3].value).toBe(DASH);
  });

  it('shows Over as a signed figure and an unset board budget as a dash', () => {
    const p = panelFigures(commercial(burn()), 'dMy');
    expect(p.find((x) => x.label === 'Over')?.value).toBe('+14 MD');
    const unset = panelFigures(
      commercial(burn(), {
        plan: {
          plannedMd: 1,
          earnedMd: 0,
          missingEstimates: 2,
          boardPlannedMd: null,
          leftMd: null,
          overMd: null,
        },
      }),
      'dMy',
    );
    expect(unset.find((x) => x.label === 'Over')?.value).toBe(DASH);
    expect(unset.find((x) => x.label === 'Left')?.value).toBe(DASH);
    expect(unset.find((x) => x.label === 'Planned MD')?.note).toBe(
      '2 items have no estimate, so Planned and Earned undercount.',
    );
  });
});

describe('quotedMd', () => {
  it('reads the quotations themselves when no DevOps extract gives a burn block', () => {
    expect(quotedMd(commercial(null))).toBe(120);
    expect(figures(commercial(null))[0].value).toBe('120 MD');
  });

  it('is null, not 0, when no linked quotation is priced', () => {
    const c = commercial(null);
    c.quotations[0] = { ...c.quotations[0], quotedMd: null };
    expect(quotedMd(c)).toBeNull();
    expect(
      quotedMd({ ...c, quotations: [{ ...c.quotations[0], quotedMd: 50, missing: true }] }),
    ).toBeNull();
  });

  it('prefers the delivery group total when there is a burn block', () => {
    expect(quotedMd(commercial(burn({ quotedMd: 200 })))).toBe(200);
  });
});

describe('chips and work orders', () => {
  it('marks pipeline, archived, descoped and removed links', () => {
    const base = commercial(burn()).quotations[0];
    const c = commercial(burn(), {
      quotations: [
        base,
        { ...base, id: 'q2', name: 'Pier', woCurrentQuarter: null },
        { ...base, id: 'q3', name: 'Lock', archived: true },
        { ...base, id: 'q4', name: 'Weir', descoped: true },
        { ...base, id: 'q5', name: '', missing: true },
      ],
    });
    expect(chips(c).map((x) => [x.text, x.kind])).toEqual([
      ['Harbour Intake · WO06', 'normal'],
      ['Pier · Pipeline', 'pipeline'],
      ['Lock · Archived', 'stale'],
      ['Weir · Descoped', 'stale'],
      ['Quotation removed', 'stale'],
    ]);
  });

  it('writes work orders per quarter, Pipeline for an empty one', () => {
    expect(woText({ 'Q1.26': 'WO06', 'Q2.26': '' })).toBe('Q1 26 WO06 · Q2 26 Pipeline');
    expect(woText({})).toBe(DASH);
  });
});

describe('burnSeries', () => {
  it('accumulates the weekly points and steps the actual line to today', () => {
    const s = burnSeries(burn(), '2026-03-04');
    expect(s.actualEnd?.y).toBe(18);
    expect(s.planned[s.planned.length - 1].y).toBe(12);
    expect(s.table.map((r) => r.actual)).toEqual([10, 18]);
    expect(s.forecast).toBeGreaterThan(s.today);
    expect(s.empty).toBe(false);
  });

  it('is empty with nothing to burn', () => {
    expect(burnSeries(burn({ actual: [], planned: [], backlogMd: 0 }), '2026-03-04').empty).toBe(
      true,
    );
  });
});
