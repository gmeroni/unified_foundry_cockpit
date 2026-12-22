// Burn, forecast and delivery groups: what DevOps stories say about how much of
// a sold quote is spent and when the rest lands. src/domain/plan.ts is the
// specification of the types and of story progress; the choices it leaves open
// are made here and are the contract of this file:
//
//   * DATES are ISO strings; every calculation is UTC arithmetic on
//     Date.UTC day numbers, never local time. A "week" is its Monday.
//   * BURN is DONE stories only, with a closedDate AND an effort, bucketed by
//     the Monday of the week they closed. Empty weeks between the first and the
//     last are filled with 0, so a chart has no gaps and `cumulative` is exact.
//   * THE RATE has two bases, tried in order.
//       closed-dates   when ANY weekly point exists: the sum over the FOUR
//                      WHOLE WEEKS BEFORE the week asOf falls in (the current,
//                      part-finished week is never averaged in), divided by 4.
//                      That may be 0 -- "nothing closed lately" is a rate, and
//                      it is not the same as "no rate". from/to are the first
//                      and last day of that window.
//       import-history else, the import-history samples dated within the
//                      trailing 28 days of asOf, plus the latest sample
//                      overall; with at least two spanning at least 7 days the
//                      rate is the slope (last - first) / weeks,
//                      floored at 0: a re-estimate can lower a burned total, and
//                      a negative rate would be a nonsense forecast.
//       none           otherwise: `mdPerWeek` null.
//   * PLANNED CURVE spreads the backlog over the dated leaves in proportion to
//     calendar days (end - start + 1, inclusive). Spread uniformly per day that
//     is just backlog / total-leaf-days per leaf-day, so a leaf's share and its
//     day-by-day shape both follow; days are bucketed by Monday.
//   * FORECAST: nothing remaining finishes at asOf whatever the rate (a burned
//     backlog with nothing closed lately is done, not unforecastable); else no
//     rate or a rate <= 0 gives a null finish, never a date; else
//     asOf + ceil(remaining / rate * 7) days. groupTotals gives a group with
//     no sized story no finish at all: zero remaining there means unestimated.
//   * DELIVERY GROUPS are the connected components of projects, plans and name
//     keys. A project is tied to its name key (tranches share a name), a link
//     ties a project to a plan. Archived projects are out; a link whose project
//     is archived or unknown, or whose plan is not in `plans`, ties nothing.
//     A plan nobody linked is a group of its own; a quotation nobody linked
//     still is, because its name carries DevOps effort. The id is the sorted
//     member ids joined, stable for the same membership.
//   * QUOTE sums the quoted man-days (the client Estimate in MD,
//     src/derive/project.ts `quotedMDByProject` -- never the planned
//     `projectMD`) of non-archived, non-descoped projects. A project absent from
//     the map has no quote. Null when no live project in the group has one, so a
//     group nobody quoted has no headroom rather than minus its backlog. The
//     plan end is the latest `end` among LEAF tasks (a phase's end is a
//     roll-up, not a deliverable).
//   * ESTIMATE BURN (`burnByEstimate`) draws a group's Burned down its
//     quotations FIRST ESTIMATE FIRST, never by Closed Date.
//       order       earliest first month, then earliest last month, then input
//                   (cockpit) order; a quotation with no months goes last.
//       fill        only non-descoped quotations with quoted MD take burn, each
//                   up to its quote, in that order. What is left after the last
//                   one stays on it: `overMD`, status "over", remaining 0.
//       none        descoped and no-Estimate quotations are listed with 0 used.
//       unallocated the whole burn, when no quotation can take any.
//     used + unallocated is the burn, and the lines' quotes sum to QUOTE above,
//     to r4 rounding. With planning on a group may join several names; the
//     fill still runs across all its quotations.
//
// Numbers are rounded to 4 decimals at the edge so float noise never reaches a
// display or an equality. Pure: the clock is always the `asOf` argument.

import type {
  BurnRate,
  BurnSample,
  DeliveryGroup,
  DevopsItem,
  EstimateBurn,
  EstimateBurnSplit,
  EstimateQuotation,
  EstimateStatus,
  Forecast,
  GroupTotals,
  GroupTotalsInput,
  IsoDate,
  MatchReport,
  NameEffort,
  NamedProject,
  PlanLink,
  PlanProject,
  PlanTask,
  StoryProgress,
  WeekPoint,
} from '@/domain/plan';
import { projectNameKey } from '@/derive/projectNames';

const DAY = 86_400_000;
const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function dayNum(iso: IsoDate): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}
function isoOf(day: number): IsoDate {
  return new Date(day * DAY).toISOString().slice(0, 10);
}
function mondayNum(day: number): number {
  // 1970-01-01 was a Thursday: (day + 3) mod 7 is 0 on Mondays.
  return day - ((((day + 3) % 7) + 7) % 7);
}
export function storyProgress(state: string): StoryProgress {
  const s = state
    .trim()
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/');
  if (s === 'completed' || s === 'closed' || s === 'done') return 'done';
  if (s === 'new') return 'not-started';
  if (s === 'removed') return 'removed';
  return 'in-flight';
}

export function effortByName(items: DevopsItem[], report: MatchReport): Map<string, NameEffort> {
  const byId = new Map<string, DevopsItem>();
  for (const it of items) if (!byId.has(it.id)) byId.set(it.id, it);
  const out = new Map<string, NameEffort>();
  const slot = (nameKey: string): NameEffort => {
    let e = out.get(nameKey);
    if (!e) {
      e = {
        nameKey,
        stories: 0,
        sized: 0,
        backlogMD: 0,
        burnedMD: 0,
        inFlightMD: 0,
        notStartedMD: 0,
      };
      out.set(nameKey, e);
    }
    return e;
  };
  for (const m of report.matches) {
    if (m.nameKey === null) continue;
    const story = byId.get(m.storyId);
    if (!story) continue;
    const progress = storyProgress(story.state);
    if (progress === 'removed') continue;
    const e = slot(m.nameKey);
    e.stories += 1;
    if (story.effort === null) continue;
    e.sized += 1;
    e.backlogMD += story.effort;
    if (progress === 'done') e.burnedMD += story.effort;
    else if (progress === 'in-flight') e.inFlightMD += story.effort;
    else e.notStartedMD += story.effort;
  }
  for (const n of report.unusedNames) slot(n.key);
  for (const e of out.values()) {
    e.backlogMD = r4(e.backlogMD);
    e.burnedMD = r4(e.burnedMD);
    e.inFlightMD = r4(e.inFlightMD);
    e.notStartedMD = r4(e.notStartedMD);
  }
  return out;
}

function toWeekPoints(byWeek: Map<number, number>): WeekPoint[] {
  if (byWeek.size === 0) return [];
  const weeks = [...byWeek.keys()];
  const first = Math.min(...weeks);
  const last = Math.max(...weeks);
  const out: WeekPoint[] = [];
  let cumulative = 0;
  for (let w = first; w <= last; w += 7) {
    cumulative += byWeek.get(w) ?? 0;
    out.push({ week: isoOf(w), md: r4(byWeek.get(w) ?? 0), cumulative: r4(cumulative) });
  }
  return out;
}

export function weeklyBurn(stories: DevopsItem[]): WeekPoint[] {
  const byWeek = new Map<number, number>();
  for (const s of stories) {
    if (storyProgress(s.state) !== 'done' || s.closedDate === null || s.effort === null) continue;
    const w = mondayNum(dayNum(s.closedDate));
    byWeek.set(w, (byWeek.get(w) ?? 0) + s.effort);
  }
  return toWeekPoints(byWeek);
}

export function burnRate(weekly: WeekPoint[], asOf: IsoDate, history: BurnSample[] = []): BurnRate {
  if (weekly.length > 0) {
    const asOfWeek = mondayNum(dayNum(asOf));
    const start = asOfWeek - 28;
    let sum = 0;
    for (const p of weekly) {
      const w = dayNum(p.week);
      if (w >= start && w < asOfWeek) sum += p.md;
    }
    return {
      mdPerWeek: r4(sum / 4),
      basis: 'closed-dates',
      windowWeeks: 4,
      from: isoOf(start),
      to: isoOf(asOfWeek - 1),
    };
  }
  if (history.length > 0) {
    const now = dayNum(asOf);
    const sorted = [...history].sort((a, b) => dayNum(a.at) - dayNum(b.at));
    const latest = sorted[sorted.length - 1];
    const used = sorted.filter((s) => {
      const d = dayNum(s.at);
      return (d >= now - 28 && d <= now) || s === latest;
    });
    if (used.length >= 2) {
      const a = used[0];
      const b = used[used.length - 1];
      const span = dayNum(b.at) - dayNum(a.at);
      if (span >= 7) {
        return {
          mdPerWeek: r4(Math.max(0, (b.burnedMD - a.burnedMD) / (span / 7))),
          basis: 'import-history',
          windowWeeks: r4(span / 7),
          from: a.at,
          to: b.at,
        };
      }
    }
  }
  return { mdPerWeek: null, basis: 'none', windowWeeks: 0, from: null, to: null };
}

export function plannedCurve(backlogMD: number, leaves: PlanTask[]): WeekPoint[] {
  const dated: { s: number; e: number }[] = [];
  for (const t of leaves) {
    if (t.start === null || t.end === null) continue;
    const s = dayNum(t.start);
    const e = dayNum(t.end);
    if (e >= s) dated.push({ s, e });
  }
  const totalDays = dated.reduce((n, l) => n + (l.e - l.s + 1), 0);
  if (totalDays === 0) return [];
  const perDay = backlogMD / totalDays;
  const byWeek = new Map<number, number>();
  for (const l of dated) {
    for (let d = l.s; d <= l.e; d += 1) {
      const w = mondayNum(d);
      byWeek.set(w, (byWeek.get(w) ?? 0) + perDay);
    }
  }
  return toWeekPoints(byWeek);
}

/**
 * The planned cumulative MD on `asOf`, inclusive, by the same spreading rule
 * as plannedCurve but to the DAY: interpolating a weekly point instead puts
 * MD on days of a week the leaves do not cover (a plan starting on Thursday
 * would be "behind" on the Monday before it began). Null with no dated leaf.
 */
export function plannedTo(backlogMD: number, leaves: PlanTask[], asOf: IsoDate): number | null {
  const t = dayNum(asOf);
  let totalDays = 0;
  let doneDays = 0;
  for (const l of leaves) {
    if (l.start === null || l.end === null) continue;
    const s = dayNum(l.start);
    const e = dayNum(l.end);
    if (e < s) continue;
    totalDays += e - s + 1;
    doneDays += Math.max(0, Math.min(e, t) - s + 1);
  }
  if (totalDays === 0) return null;
  return r4((backlogMD / totalDays) * doneDays);
}

export function forecast(
  remainingMD: number,
  rate: BurnRate,
  asOf: IsoDate,
  planEnd: IsoDate | null,
): Forecast {
  // Nothing left is finished, whatever the rate: a fully burned backlog with no
  // story closed in the last four weeks is done, not "no forecast".
  let finish: IsoDate | null = null;
  if (remainingMD <= 0) finish = asOf;
  else if (rate.mdPerWeek !== null && rate.mdPerWeek > 0) {
    finish = isoOf(dayNum(asOf) + Math.ceil((remainingMD / rate.mdPerWeek) * 7 - 1e-9));
  }
  let slipWeeks: number | null = null;
  if (finish !== null && planEnd !== null) {
    slipWeeks = Math.round((dayNum(finish) - dayNum(planEnd)) / 7) + 0;
  }
  return { remainingMD: r4(remainingMD), finish, planEnd, slipWeeks };
}

export function deliveryGroups(
  links: PlanLink[],
  plans: PlanProject[],
  projects: NamedProject[],
): DeliveryGroup[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    let cur = x;
    while (cur !== root) {
      const next = parent.get(cur) as string;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const add = (x: string) => {
    if (!parent.has(x)) parent.set(x, x);
  };
  const union = (a: string, b: string) => {
    add(a);
    add(b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const live = projects.filter((p) => !p.archived);
  const liveIds = new Set(live.map((p) => p.id));
  const planIds = new Set(plans.map((p) => p.id));
  for (const p of live) union(`p:${p.id}`, `n:${projectNameKey(p.name)}`);
  for (const p of plans) add(`l:${p.id}`);
  for (const l of links) {
    if (liveIds.has(l.projectId) && planIds.has(l.planId))
      union(`p:${l.projectId}`, `l:${l.planId}`);
  }

  const buckets = new Map<string, DeliveryGroup>();
  const bucket = (node: string): DeliveryGroup => {
    const root = find(node);
    let g = buckets.get(root);
    if (!g) {
      g = { id: '', nameKeys: [], projectIds: [], planIds: [] };
      buckets.set(root, g);
    }
    return g;
  };
  for (const p of live) {
    const g = bucket(`p:${p.id}`);
    g.projectIds.push(p.id);
    const key = projectNameKey(p.name);
    if (!g.nameKeys.includes(key)) g.nameKeys.push(key);
  }
  for (const p of plans) bucket(`l:${p.id}`).planIds.push(p.id);

  const groups = [...buckets.values()];
  for (const g of groups) {
    g.nameKeys.sort();
    g.id = `g:${[...g.projectIds].sort().join('+')}|${[...g.planIds].sort().join('+')}`;
  }
  const withNames = groups.filter((g) => g.nameKeys.length > 0);
  const plansOnly = groups.filter((g) => g.nameKeys.length === 0);
  withNames.sort((a, b) =>
    a.nameKeys[0] < b.nameKeys[0] ? -1 : a.nameKeys[0] > b.nameKeys[0] ? 1 : a.id < b.id ? -1 : 1,
  );
  return [...withNames, ...plansOnly];
}

export function groupTotals(input: GroupTotalsInput): GroupTotals {
  const { group, efforts, projectMD, projects, plans, stories, asOf, history } = input;

  const live = new Set(projects.filter((p) => !p.archived && !p.descoped).map((p) => p.id));
  const quotes = group.projectIds
    .filter((id) => live.has(id))
    .map((id) => projectMD.get(id))
    .filter((md): md is number => md !== undefined);
  const quotedMD = quotes.length === 0 ? null : r4(quotes.reduce((n, md) => n + md, 0));

  const effort = {
    stories: 0,
    sized: 0,
    backlogMD: 0,
    burnedMD: 0,
    inFlightMD: 0,
    notStartedMD: 0,
  };
  for (const key of group.nameKeys) {
    const e = efforts.get(key);
    if (!e) continue;
    effort.stories += e.stories;
    effort.sized += e.sized;
    effort.backlogMD += e.backlogMD;
    effort.burnedMD += e.burnedMD;
    effort.inFlightMD += e.inFlightMD;
    effort.notStartedMD += e.notStartedMD;
  }
  effort.backlogMD = r4(effort.backlogMD);
  effort.burnedMD = r4(effort.burnedMD);
  effort.inFlightMD = r4(effort.inFlightMD);
  effort.notStartedMD = r4(effort.notStartedMD);

  const mine = new Set(group.planIds);
  const leaves = plans.filter((p) => mine.has(p.id)).flatMap((p) => p.tasks.filter((t) => t.leaf));
  let planEnd: IsoDate | null = null;
  for (const t of leaves)
    if (t.end !== null && (planEnd === null || t.end > planEnd)) planEnd = t.end;

  const actual = weeklyBurn(stories);
  const rate = burnRate(actual, asOf, history);
  return {
    groupId: group.id,
    quotedMD,
    effort,
    headroomMD: quotedMD === null ? null : r4(quotedMD - effort.backlogMD),
    rate,
    // No sized story is no estimate, not a finished backlog: forecast() would
    // call 0 remaining done today, so an unestimated group gets no finish.
    forecast:
      effort.sized === 0
        ? { remainingMD: 0, finish: null, planEnd, slipWeeks: null }
        : forecast(effort.backlogMD - effort.burnedMD, rate, asOf, planEnd),
    actual,
    planned: plannedCurve(effort.backlogMD, leaves),
    plannedToDateMD: plannedTo(effort.backlogMD, leaves, asOf),
  };
}

const MONTH_RE = /^\d{4}-\d{2}$/;

export function burnByEstimate(
  quotations: EstimateQuotation[],
  burnedMD: number,
): EstimateBurnSplit {
  const rows = quotations.map((q, index) => ({
    q,
    index,
    months: [...new Set(q.estimateMonths.filter((m) => MONTH_RE.test(m)))].sort(),
  }));
  rows.sort((a, b) => {
    const [fa, fb] = [a.months[0], b.months[0]];
    if (fa === undefined || fb === undefined) {
      if (fa !== fb) return fa === undefined ? 1 : -1;
      return a.index - b.index;
    }
    if (fa !== fb) return fa < fb ? -1 : 1;
    const [la, lb] = [a.months[a.months.length - 1], b.months[b.months.length - 1]];
    if (la !== lb) return la < lb ? -1 : 1;
    return a.index - b.index;
  });
  const takes = (q: EstimateQuotation) => !q.descoped && q.quotedMD !== null;
  const lastFill = rows.map((r) => takes(r.q)).lastIndexOf(true);

  let left = Math.max(0, burnedMD);
  const estimates: EstimateBurn[] = rows.map(({ q, months }, i) => {
    const quotedMD = takes(q) ? r4(q.quotedMD as number) : null;
    let used = 0;
    if (quotedMD !== null) {
      used = i === lastFill ? left : Math.min(left, quotedMD);
      left -= used;
    }
    const usedMD = r4(used);
    const overMD = quotedMD === null ? 0 : r4(Math.max(0, usedMD - quotedMD));
    const status: EstimateStatus = q.descoped
      ? 'descoped'
      : quotedMD === null
        ? 'no Estimate'
        : overMD > 0
          ? 'over'
          : usedMD === 0
            ? 'not started'
            : usedMD >= quotedMD
              ? 'used up'
              : 'in use';
    return {
      projectId: q.id,
      months,
      descoped: q.descoped,
      quotedMD,
      usedMD,
      remainingMD: quotedMD === null ? null : r4(Math.max(0, quotedMD - usedMD)),
      overMD,
      pct: quotedMD === null || quotedMD === 0 ? null : r4((usedMD / quotedMD) * 100),
      status,
    };
  });
  return { estimates, unallocatedMD: lastFill < 0 ? r4(Math.max(0, burnedMD)) : 0 };
}
