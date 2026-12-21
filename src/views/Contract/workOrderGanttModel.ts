// The Work Order Gantt's derivation, with no React in it.
//
// WHAT IT DRAWS. One bar per Work Order, on a calendar axis, and under each bar
// (when the row is opened) one strip per project on that order showing, quarter
// by quarter, which order the project is on. The strip is what makes the
// hand-off between two orders visible: a project's quarters on THIS order are
// solid, its quarters on ANOTHER order are an outline (and name that order), and
// its quarters on none are the pipeline hatch.
//
// THE TERM IS AN ANNOTATION (domain/types.ts `Sow.startDate/endDate`): the cost
// engine ignores it. So this model is a picture of what somebody typed, and it
// says so by what it refuses to do — a Work Order with no start date is not
// guessed at, it is listed as "No term set". A Work Order with a start and no
// end is OPEN-ENDED: its bar runs to the edge of the axis and says so (a faded
// end, a dashed cap) rather than inventing an end.
//
// POSITIONS ARE DAYS, NOT MONTHS. A term runs "14 Mar to 30 Nov"; snapping it to
// month columns would put the bar's edge a fortnight from where the contract
// says. Every left/width here is a percentage of the horizon's DAY count, and the
// header's own month and quarter cells are placed the same way, so a rule and a
// bar edge on the same date are the same pixel whatever the month lengths are.
//
// THE HORIZON runs from the first day of the quarter holding the earliest start
// to the last day of the quarter holding the later of (latest end, today + 3
// months). Whole quarters, because the header has a quarter row and a half
// quarter is a row that stops mid-cell. Open-ended orders do not push it: they
// have no end to push it with.
//
// MONEY IS NOT HERE EXCEPT AS `effective`, which the tooltip prints and the bar
// never does (DESIGN.md rule 13).

import type { Project } from '@/domain/types';
import { projectQuarters, woFor } from '@/derive/project';
import { formatTerm } from '@/derive/workOrderTerm';
import { isIsoDate } from '@/domain/sowFields';
import type { SowLine } from './contractModel';

const DAY_MS = 86_400_000;
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** 'YYYY-MM-DD' -> whole days since the epoch, in UTC so a DST change adds no day. */
export function dayOf(iso: string): number {
  return Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);
}

function dayOfYmd(year: number, month0: number, day: number): number {
  return Math.round(Date.UTC(year, month0, day) / DAY_MS);
}

/** Percent, four decimals: enough for a pixel on a 3440 axis, short enough to read in a snapshot. */
function pct(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export interface GanttCell {
  key: string;
  label: string;
  /** % of the horizon, from its left edge. */
  left: number;
  width: number;
}

export type SegKind = 'this' | 'other' | 'pipeline';

export interface GanttSeg {
  quarter: string;
  kind: SegKind;
  /** The Work Order the quarter is on: this row's for 'this', the other one's for 'other', null for pipeline. */
  code: string | null;
  left: number;
  width: number;
}

export interface GanttProject {
  id: string;
  name: string;
  segs: GanttSeg[];
}

export interface GanttBar {
  code: string;
  label: string | null;
  owner: string | null;
  /** "Jan 2026 – Mar 2027", or "from Jan 2026" for an open-ended one. */
  term: string;
  /** Whole months, at least 1. Null when open-ended. */
  months: number | null;
  left: number;
  width: number;
  openEnded: boolean;
  /** Where the code is printed: after the bar's end, before its start when the end is at the edge, or nowhere. */
  codeSide: 'right' | 'left' | 'none';
  closed: boolean;
  projectCount: number;
  /** Override where one is set; the tooltip's only money. */
  effective: number;
  projects: GanttProject[];
}

export interface Undated {
  code: string;
  label: string | null;
}

export interface WoGantt {
  /** No Work Order has a start date: there is no axis to draw. */
  empty: boolean;
  startIso: string;
  /** Inclusive last day of the axis. */
  endIso: string;
  days: number;
  monthCount: number;
  years: GanttCell[];
  quarters: GanttCell[];
  monthCells: GanttCell[];
  /** Open Work Orders (end date not yet passed, or none), in ledger order. */
  open: GanttBar[];
  /** Closed Work Orders, in ledger order. */
  closed: GanttBar[];
  undated: Undated[];
  /** Null when today is not on the axis. `flip` = the tag goes left of its line. */
  today: { left: number; flip: boolean } | null;
}

export interface WoGanttInput {
  sows: ReadonlyArray<SowLine>;
  projects: ReadonlyArray<Project>;
  /** 'YYYY-MM-DD'. */
  today: string;
}

/** The printed code needs ~10% of the axis beside the bar: right of the end if it fits, else left of the start. */
export function codeSideOf(startPct: number, endPct: number): 'right' | 'left' | 'none' {
  if (endPct <= 90) return 'right';
  if (startPct >= 10) return 'left';
  return 'none';
}

/** 'Q3.26' -> { year: 2026, q: 3 }. Null for anything else. */
export function parseQuarterKey(key: string): { year: number; q: number } | null {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  return m ? { q: Number(m[1]), year: 2000 + Number(m[2]) } : null;
}

/** Past this fraction of the axis, the Today tag hangs left of its line so it cannot be clipped. */
export const TODAY_FLIP_AT = 0.82;

/** Month columns are never narrower than this. The sheet reads it back as --wg-col-min. */
export const MONTH_MIN_PX = 48;

function addMonths(iso: string, n: number): string {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + n, 1));
  const lastOfTarget = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(+iso.slice(8, 10), lastOfTarget);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day)).toISOString().slice(0, 10);
}

const quarterIndexOf = (iso: string) =>
  +iso.slice(0, 4) * 4 + Math.floor((+iso.slice(5, 7) - 1) / 3);

export function buildWoGantt({ sows, projects, today }: WoGanttInput): WoGantt {
  const dated = sows.filter((s) => s.startDate !== null);
  const undated: Undated[] = sows
    .filter((s) => s.startDate === null)
    .map((s) => ({ code: s.code, label: s.label ?? null }));

  if (dated.length === 0) {
    return {
      empty: true,
      startIso: today,
      endIso: today,
      days: 1,
      monthCount: 0,
      years: [],
      quarters: [],
      monthCells: [],
      open: [],
      closed: [],
      undated,
      today: null,
    };
  }

  // ---- the horizon, in whole quarters ---------------------------------------
  let earliest = dated[0]!.startDate!;
  let latest = addMonths(isIsoDate(today) ? today : earliest, 3);
  for (const s of dated) {
    if (s.startDate! < earliest) earliest = s.startDate!;
    if (s.endDate !== null && s.endDate > latest) latest = s.endDate;
  }
  // A start after every end would make the axis end before it begins; the bar
  // for it is clamped below, and the axis at least covers every start.
  for (const s of dated) if (s.startDate! > latest) latest = s.startDate!;

  const firstQ = quarterIndexOf(earliest);
  const lastQ = quarterIndexOf(latest);
  const startDay = dayOfYmd(Math.floor(firstQ / 4), (firstQ % 4) * 3, 1);
  const endExclusive = dayOfYmd(Math.floor((lastQ + 1) / 4), ((lastQ + 1) % 4) * 3, 1);
  const days = endExclusive - startDay;
  const at = (day: number) => pct(((day - startDay) / days) * 100);
  const span = (fromDay: number, toDayExclusive: number) =>
    pct(((toDayExclusive - fromDay) / days) * 100);

  const quarterCount = lastQ - firstQ + 1;
  const monthCount = quarterCount * 3;
  const quarters: GanttCell[] = [];
  const monthCells: GanttCell[] = [];
  const yearSpans = new Map<number, { from: number; to: number }>();
  for (let qi = firstQ; qi <= lastQ; qi++) {
    const year = Math.floor(qi / 4);
    const q = (qi % 4) + 1;
    const from = dayOfYmd(year, (q - 1) * 3, 1);
    const to = dayOfYmd(year, q * 3, 1);
    quarters.push({
      key: `Q${q}.${String(year).slice(2)}`,
      label: `Q${q}`,
      left: at(from),
      width: span(from, to),
    });
    for (let m = 0; m < 3; m++) {
      const mFrom = dayOfYmd(year, (q - 1) * 3 + m, 1);
      const mTo = dayOfYmd(year, (q - 1) * 3 + m + 1, 1);
      monthCells.push({
        key: `${year}-${String((q - 1) * 3 + m + 1).padStart(2, '0')}`,
        label: MONTH_NAMES[(q - 1) * 3 + m]!,
        left: at(mFrom),
        width: span(mFrom, mTo),
      });
    }
    const y = yearSpans.get(year);
    yearSpans.set(year, { from: y?.from ?? from, to });
  }
  const years: GanttCell[] = [...yearSpans].map(([year, { from, to }]) => ({
    key: String(year),
    label: String(year),
    left: at(from),
    width: span(from, to),
  }));

  // ---- which projects sit on which order ------------------------------------
  const live = projects.filter((p) => !p.archived && !p.descoped);
  const onWo = new Map<string, Project[]>();
  for (const p of live) {
    const codes = new Set<string>();
    for (const q of projectQuarters(p)) {
      const code = woFor(p, q);
      if (code !== null) codes.add(code);
    }
    for (const code of codes) onWo.set(code, [...(onWo.get(code) ?? []), p]);
  }

  const segsFor = (p: Project, code: string): GanttSeg[] => {
    const out: GanttSeg[] = [];
    for (const key of projectQuarters(p)) {
      const parsed = parseQuarterKey(key);
      if (!parsed) continue;
      const from = Math.max(dayOfYmd(parsed.year, (parsed.q - 1) * 3, 1), startDay);
      const to = Math.min(dayOfYmd(parsed.year, parsed.q * 3, 1), endExclusive);
      if (to <= from) continue; // outside the axis
      const wo = woFor(p, key);
      out.push({
        quarter: key,
        kind: wo === null ? 'pipeline' : wo === code ? 'this' : 'other',
        code: wo,
        left: at(from),
        width: span(from, to),
      });
    }
    return out;
  };

  // ---- bars -------------------------------------------------------------------
  const barOf = (s: SowLine): GanttBar => {
    const sDay = dayOf(s.startDate!);
    const openEnded = s.endDate === null;
    const eExclusive = openEnded ? endExclusive : Math.max(dayOf(s.endDate!) + 1, sDay + 1);
    const projectsOn = (onWo.get(s.code) ?? [])
      .map((p) => ({ id: p.id, name: p.name, segs: segsFor(p, s.code) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      code: s.code,
      label: s.label ?? null,
      owner: s.owner,
      term: s.term ?? formatTerm({ startDate: s.startDate, endDate: s.endDate }) ?? '',
      months: openEnded ? null : Math.max(1, Math.round((eExclusive - sDay) / 30.4375)),
      left: at(sDay),
      width: span(sDay, Math.min(eExclusive, endExclusive)),
      openEnded,
      codeSide: codeSideOf(at(sDay), at(Math.min(eExclusive, endExclusive))),
      closed: s.closed,
      projectCount: projectsOn.length,
      effective: s.effective,
      projects: projectsOn,
    };
  };
  const bars = dated.map(barOf);

  // ---- today ------------------------------------------------------------------
  let todayMark: WoGantt['today'] = null;
  if (isIsoDate(today)) {
    const d = dayOf(today);
    if (d >= startDay && d < endExclusive) {
      const left = at(d);
      todayMark = { left, flip: left / 100 > TODAY_FLIP_AT };
    }
  }

  return {
    empty: false,
    startIso: new Date(startDay * DAY_MS).toISOString().slice(0, 10),
    endIso: new Date((endExclusive - 1) * DAY_MS).toISOString().slice(0, 10),
    days,
    monthCount,
    years,
    quarters,
    monthCells,
    open: bars.filter((b) => !b.closed),
    closed: bars.filter((b) => b.closed),
    undated,
    today: todayMark,
  };
}

/** The sentence a bar carries as its accessible name and its tooltip, money aside. */
export function barFacts(b: GanttBar): string {
  const length =
    b.months === null ? 'open-ended' : `${b.months} ${b.months === 1 ? 'month' : 'months'}`;
  const projects = `${b.projectCount} ${b.projectCount === 1 ? 'project' : 'projects'}`;
  return `${b.code}${b.label ? `, ${b.label}` : ''}. ${b.term}, ${length}. ${projects}.${b.closed ? ' Closed.' : ''}`;
}
