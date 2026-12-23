// Pure model of the commercial strip and panel: the headline sentence, the
// supporting figures with their sources, the quotation chips and the burn-up's
// series. No React, no fetch.
//
// UNPRICED IS AN EM DASH, NEVER 0. A quotation with no price, a missing rate and
// a board with no DevOps extract all print "—" with an accessible reason
// ("not priced yet", "no rate yet"). A zero would read as a measurement.
//
// THE FOUR MAN-DAY QUANTITIES ARE NEVER MERGED. Quoted (commercial), Planned
// (sum of board estimates), Earned (plan % done x estimates) and Burned (DevOps
// stories done) come from different places and every figure names its source.
//
// THE BURN-UP IS CUMULATIVE. The payload's weekly points carry `md` (that
// week's man-days); the server's runtime objects also carry `cumulative`, which
// the declared type omits. The series here sums `md` itself and so does not
// depend on it.

import type { TlCommercial } from '@/domain/timelines';
import { formatDate, toDay } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';
import { formatMD, formatSignedMD } from '@/lib/format';

export const DASH = '—';

export type Burn = NonNullable<TlCommercial['burn']>;

const num = (n: number): string => n.toFixed(1).replace(/\.0$/, '');

export const mdText = (n: number | null): string => (n === null ? DASH : formatMD(n));

export type SlipTone = 'late' | 'early' | null;

export interface Headline {
  /** The whole sentence. */
  text: string;
  /** The phrase that takes the deficit or surplus colour, or null. */
  slip: string | null;
  tone: SlipTone;
}

const weeks = (n: number): string => `${n} ${n === 1 ? 'week' : 'weeks'}`;

/** The one headline, by the variants of design §11.9. */
export function headline(c: TlCommercial, fmt: DateFormat): Headline {
  const b = c.burn;
  const plain = (text: string): Headline => ({ text, slip: null, tone: null });
  if (b === null) return plain('No DevOps extract imported yet');

  if (b.forecastFinish !== null) {
    const lead = `Forecast finish ${formatDate(b.forecastFinish, fmt)}`;
    if (b.slipWeeks === null) return plain(`${lead} · this board has no end date`);
    if (b.slipWeeks === 0) return plain(`${lead} · on plan`);
    const late = b.slipWeeks > 0;
    const slip = `${weeks(Math.abs(b.slipWeeks))} ${late ? 'late' : 'early'}`;
    return { text: `${lead} · ${slip} vs plan`, slip, tone: late ? 'late' : 'early' };
  }

  if (b.backlogMd === 0 && b.burnedMd === 0) {
    return plain(
      b.quotedMd === null
        ? 'No DevOps effort matched yet'
        : `No DevOps effort matched yet · ${formatMD(b.quotedMd)} quoted`,
    );
  }
  if (b.headroomMd !== null) {
    return b.headroomMd < 0
      ? plain(`Over quote by ${formatMD(Math.abs(b.headroomMd))}`)
      : plain(`Headroom ${formatMD(b.headroomMd)}`);
  }
  return plain(`No burn rate yet · ${formatMD(b.remainingMd)} remaining`);
}

export interface Figure {
  key: 'quoted' | 'planned' | 'earned' | 'burned' | 'rate';
  label: string;
  value: string;
  /** Where the number comes from (title and accessible description). */
  source: string;
  /** Spoken in place of the dash. */
  reason: string | null;
}

export function rateSourceText(src: Burn['rateSource']): string {
  if (src === 'closed-dates') return 'last 4 weeks of closed dates';
  if (src === 'import-history') return 'import history slope';
  return 'no rate yet';
}

export const linkedCount = (c: TlCommercial): number =>
  c.quotations.filter((q) => !q.missing).length;

/**
 * Quoted man-days. QUOTED DOES NOT DEPEND ON DEVOPS: the burn block carries the
 * delivery group's total, but with no extract imported there is no burn block, and
 * the linked quotations still have their own priced figure. Null only when none
 * of them is priced.
 */
export function quotedMd(c: TlCommercial): number | null {
  if (c.burn) return c.burn.quotedMd;
  const priced = c.quotations.filter((q) => !q.missing && q.quotedMd !== null);
  return priced.length === 0 ? null : priced.reduce((s, q) => s + (q.quotedMd ?? 0), 0);
}

/** The five supporting figures of the strip. */
export function figures(c: TlCommercial): Figure[] {
  const b = c.burn;
  const n = linkedCount(c);
  const rate = b?.rateMdPerWeek ?? null;
  return [
    {
      key: 'quoted',
      label: 'Quoted',
      value: mdText(quotedMd(c)),
      source: `from ${n} linked ${n === 1 ? 'quotation' : 'quotations'}`,
      reason: 'not priced yet',
    },
    {
      key: 'planned',
      label: 'Planned',
      value: formatMD(c.plan.plannedMd),
      source: 'sum of board estimates',
      reason: null,
    },
    {
      key: 'earned',
      label: 'Earned',
      value: formatMD(c.plan.earnedMd),
      source: 'plan % done × estimates',
      reason: null,
    },
    {
      key: 'burned',
      label: 'Burned',
      value: mdText(b?.burnedMd ?? null),
      source: 'DevOps stories done',
      reason: 'no DevOps extract yet',
    },
    {
      key: 'rate',
      label: 'Burn rate',
      value: rate === null ? DASH : `${num(rate)} MD/week`,
      source: b ? rateSourceText(b.rateSource) : 'no rate yet',
      reason: 'no rate yet',
    },
  ];
}

export type ChipKind = 'normal' | 'pipeline' | 'stale';

export interface Chip {
  key: string;
  text: string;
  kind: ChipKind;
}

/** One chip per linked quotation, in link order. */
export function chips(c: TlCommercial): Chip[] {
  return c.quotations.map((q) => {
    if (q.missing) return { key: q.id, text: 'Quotation removed', kind: 'stale' };
    if (q.archived) return { key: q.id, text: `${q.name} · Archived`, kind: 'stale' };
    if (q.descoped) return { key: q.id, text: `${q.name} · Descoped`, kind: 'stale' };
    if (q.woCurrentQuarter === null)
      return { key: q.id, text: `${q.name} · Pipeline`, kind: 'pipeline' };
    return { key: q.id, text: `${q.name} · ${q.woCurrentQuarter}`, kind: 'normal' };
  });
}

/** '2026-Q1' / 'Q1.26' style keys as "Q1 26"; anything else unchanged. */
export function quarterLabel(key: string): string {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  if (m) return `Q${m[1]} ${m[2]}`;
  const y = /^(\d{4})-Q([1-4])$/.exec(key);
  if (y) return `Q${y[2]} ${y[1].slice(2)}`;
  return key;
}

/** "Q1 26 WO06 · Q2 26 Pipeline": every quarter, work order or Pipeline. */
export function woText(woByQuarter: Record<string, string>): string {
  const keys = Object.keys(woByQuarter).sort();
  if (keys.length === 0) return DASH;
  return keys
    .map((k) => `${quarterLabel(k)} ${woByQuarter[k] ? woByQuarter[k] : 'Pipeline'}`)
    .join(' · ');
}

export interface PanelFigure {
  label: string;
  value: string;
  note?: string;
  reason?: string;
}

/** The panel's figure list, in design order. */
export function panelFigures(c: TlCommercial, fmt: DateFormat): PanelFigure[] {
  const b = c.burn;
  const eur = c.quotations.some((q) => q.quotedEur !== null)
    ? c.quotations.reduce((s, q) => s + (q.quotedEur ?? 0), 0)
    : null;
  const date = (iso: string | null | undefined): string => (iso ? formatDate(iso, fmt) : DASH);
  const p = c.plan;
  return [
    { label: 'Quoted MD', value: mdText(quotedMd(c)), reason: 'not priced yet' },
    {
      label: 'Quoted €',
      value: eur === null ? DASH : `€${Math.round(eur).toLocaleString('en-GB')}`,
      note: 'information only',
      reason: 'not priced yet',
    },
    {
      label: 'Planned MD',
      value: formatMD(p.plannedMd),
      note: p.missingEstimates > 0 ? missingText(p.missingEstimates) : undefined,
    },
    { label: 'Earned MD', value: formatMD(p.earnedMd) },
    { label: 'Burned MD', value: mdText(b?.burnedMd ?? null), reason: 'no DevOps extract yet' },
    {
      label: 'In flight MD',
      value: mdText(b?.inFlightMd ?? null),
      reason: 'no DevOps extract yet',
    },
    { label: 'Backlog MD', value: mdText(b?.backlogMd ?? null), reason: 'no DevOps extract yet' },
    {
      label: 'Remaining MD',
      value: mdText(b?.remainingMd ?? null),
      reason: 'no DevOps extract yet',
    },
    {
      label: 'Burn rate',
      value: b?.rateMdPerWeek == null ? DASH : `${num(b.rateMdPerWeek)} MD/week`,
      note: b ? rateSourceText(b.rateSource) : 'no rate yet',
      reason: 'no rate yet',
    },
    { label: 'Plan end', value: date(b?.planEnd) },
    { label: 'Forecast finish', value: date(b?.forecastFinish) },
    { label: 'Board planned MD', value: mdText(p.boardPlannedMd), reason: 'not set' },
    {
      label: 'Left',
      value: mdText(p.leftMd),
      note: 'board planned MD minus earned',
      reason: 'not set',
    },
    {
      label: 'Over',
      value: p.overMd === null ? DASH : formatSignedMD(p.overMd),
      note: p.overMd === null ? undefined : 'planned MD minus board planned MD',
      reason: 'not set',
    },
  ];
}

export function missingText(n: number): string {
  return `${n} ${n === 1 ? 'item has' : 'items have'} no estimate, so Planned and Earned undercount.`;
}

export function groupNote(otherBoards: number): string {
  return `This board shares a delivery group with ${otherBoards} other ${otherBoards === 1 ? 'board' : 'boards'}, so burn is counted once for all of them.`;
}

// ---------------------------------------------------------------------------
// Burn-up series
// ---------------------------------------------------------------------------

export interface XY {
  x: number;
  y: number;
}

export interface BurnSeries {
  empty: boolean;
  planned: XY[];
  actual: XY[];
  actualEnd: XY | null;
  backlog: number;
  quoted: number | null;
  today: number;
  planEnd: number | null;
  forecast: number | null;
  x0: number;
  x1: number;
  y1: number;
  table: { week: string; planned: number | null; actual: number | null }[];
}

interface Weekly {
  week: string;
  md: number;
  cumulative?: number;
}

function cumulate(points: readonly Weekly[]): { week: string; cum: number }[] {
  let sum = 0;
  return points.map((p) => {
    sum += p.md;
    return { week: p.week, cum: Math.round(sum * 1e4) / 1e4 };
  });
}

export function burnSeries(b: Burn, today: string): BurnSeries {
  const t = toDay(today);
  const plannedCum = cumulate(b.planned);
  const actualCum = cumulate(b.actual);

  const planned: XY[] = [];
  if (plannedCum.length > 0) {
    planned.push({ x: toDay(plannedCum[0].week), y: 0 });
    for (const p of plannedCum) planned.push({ x: toDay(p.week) + 7, y: p.cum });
  }
  const actual: XY[] = [];
  let actualEnd: XY | null = null;
  if (actualCum.length > 0) {
    let prev = 0;
    actual.push({ x: toDay(actualCum[0].week), y: 0 });
    for (const p of actualCum) {
      const wk = toDay(p.week);
      const x = Math.min(wk + 7, Math.max(t, wk));
      actual.push({ x, y: prev }, { x, y: p.cum });
      prev = p.cum;
    }
    if (actual[actual.length - 1].x < t) actual.push({ x: t, y: prev });
    actualEnd = actual[actual.length - 1];
  }

  const planEnd = b.planEnd === null ? null : toDay(b.planEnd);
  const forecast = b.forecastFinish === null ? null : toDay(b.forecastFinish);
  const xs = [
    t,
    ...planned.map((p) => p.x),
    ...actual.map((p) => p.x),
    ...(planEnd === null ? [] : [planEnd]),
    ...(forecast === null ? [] : [forecast]),
  ];
  const ys = [b.backlogMd, b.quotedMd ?? 0, ...planned.map((p) => p.y), ...actual.map((p) => p.y)];

  const weeksMap = new Map<string, { planned: number | null; actual: number | null }>();
  for (const p of plannedCum) weeksMap.set(p.week, { planned: p.cum, actual: null });
  for (const p of actualCum) {
    const cur = weeksMap.get(p.week);
    if (cur) cur.actual = p.cum;
    else weeksMap.set(p.week, { planned: null, actual: p.cum });
  }
  const table = [...weeksMap.entries()]
    .sort(([a], [c]) => a.localeCompare(c))
    .map(([week, v]) => ({ week, ...v }));

  return {
    empty: planned.length === 0 && actual.length === 0 && b.backlogMd === 0,
    planned,
    actual,
    actualEnd,
    backlog: b.backlogMd,
    quoted: b.quotedMd,
    today: t,
    planEnd,
    forecast,
    x0: Math.min(...xs),
    x1: Math.max(...xs),
    y1: Math.max(...ys, 1),
    table,
  };
}

export function chartSummary(b: Burn, fmt: DateFormat): string {
  const base = `${formatMD(b.burnedMd)} burned of ${formatMD(b.backlogMd)} backlog`;
  const rate = b.rateMdPerWeek === null ? '' : ` at ${num(b.rateMdPerWeek)} MD a week`;
  if (b.forecastFinish === null) return `${base}${rate}.`;
  const slip =
    b.slipWeeks === null || b.slipWeeks === 0
      ? '.'
      : `, ${weeks(Math.abs(b.slipWeeks))} ${b.slipWeeks > 0 ? 'after' : 'before'} the plan end.`;
  return `${base}${rate}; forecast finish ${formatDate(b.forecastFinish, fmt)}${slip}`;
}

export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** First-of-month ticks inside [x0, x1] (day numbers), thinned so labels never touch. */
export function monthTicks(x0: number, x1: number): { x: number; label: string }[] {
  const start = new Date(x0 * 86_400_000);
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  const all: { x: number; m: number; y: number }[] = [];
  for (;;) {
    const x = Date.UTC(y, m, 1) / 86_400_000;
    if (x > x1) break;
    if (x >= x0) all.push({ x, m, y });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  const stride = all.length <= 9 ? 1 : all.length <= 18 ? 2 : 3;
  return all
    .filter((_, i) => i % stride === 0)
    .map((t, i) => ({
      x: t.x,
      label: i === 0 || t.m === 0 ? `${MONTHS[t.m]} ${String(t.y).slice(2)}` : MONTHS[t.m],
    }));
}
