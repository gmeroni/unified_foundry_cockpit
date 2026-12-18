// heroModel -- the Plans hero's claim, lede, figures and imports line, computed
// from the page's one model (plansModel.ts) so the hero cannot disagree with
// the ledger beneath it. Pure; no React.
//
// THE CLAIM IS THE WORST THING TRUE, IN ORDER: no DevOps extract (nothing can
// burn), then the worst group at risk (the model sorts worst slip first, then
// smallest headroom, so the first `atRisk` row is the worst), then no plan
// export (no finish can be forecast), then nothing matched, then the all-clear.
// An over-quote group outranks "needs a plan export": headroom does not need a
// schedule, and hiding a real overrun behind a missing import would be the
// wrong way round. "Every delivery group is on its plan" is only reachable
// when there is a DevOps extract, a plan export and at least one group read.
//
// NO EUROS. Man-days come from formatMD / formatSignedMD; the prose helpers
// below round exactly as formatMD does so a headline and a figure agree.

import type { HeroFigure } from '@/components/ui';
import { formatDate, formatMD, formatSignedMD } from '@/lib/format';
import { paceNeeded } from './burnModel';
import type { PlanGroupRow, PlansModel } from './plansModel';

/** 46 / 46.5, rounded the way formatMD rounds, without the unit. */
const num = (n: number): string => String(Number(n.toFixed(1)));

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** An ISO day as '12 Mar 2026'. Read at local noon so no timezone moves the day. */
export function formatDay(iso: string): string {
  return formatDate(`${iso.slice(0, 10)}T12:00:00`);
}

// U+2060 WORD JOINER after the hyphen: the claim wrapped as "265 man- / days".
// Not U+2011, which Geist may not carry; a joiner is never drawn.
const manDays = (n: number): string =>
  `${num(n)} ${num(n) === '1' ? 'man-\u2060day' : 'man-\u2060days'}`;

/** The first at-risk group: late against its plan, or backlog over its quote. */
export function worstGroup(model: PlansModel): PlanGroupRow | null {
  return model.groups.find((g) => g.atRisk) ?? null;
}

export function heroClaim(model: PlansModel): string {
  if (model.devopsImport === null) return 'The burn needs a DevOps extract.';
  const worst = worstGroup(model);
  if (worst) {
    const slip = worst.totals.forecast.slipWeeks ?? 0;
    if (slip > 0) return `${worst.label} will finish ${plural(slip, 'week')} after its plan.`;
    const over = -(worst.totals.headroomMD ?? 0);
    return `${worst.label} is ${manDays(over)} past its quotation.`;
  }
  if (model.planImport === null) return 'Forecasts need a plan export.';
  if (model.portfolio.groups === 0) return 'No quotation matches the DevOps work yet.';
  return 'Every delivery group is on its plan.';
}

/** At most two short sentences. Undefined when the claim says it all. */
export function heroLede(model: PlansModel): string | undefined {
  if (model.devopsImport === null) {
    return 'Quotations and plans are here, but effort comes from DevOps. Import the extract and every group gets a burn.';
  }
  const worst = worstGroup(model);
  if (worst) {
    const e = worst.totals.effort;
    const first = `${worst.label} has burned ${num(e.burnedMD)} of ${num(e.backlogMD)} sized man-days.`;
    const slip = worst.totals.forecast.slipWeeks ?? 0;
    if (slip > 0) {
      const { planEnd } = worst.totals.forecast;
      const rate = worst.totals.rate.mdPerWeek;
      // The strip's own arithmetic (whole weeks), so hero and strip agree.
      const need = paceNeeded(worst.totals.forecast.remainingMD, model.asOf, planEnd);
      if (planEnd && rate !== null && need.perWeek !== null) {
        return `${first} It closes ${num(rate)} a week; holding ${formatDay(planEnd)} needs ${num(need.perWeek)}.`;
      }
      return first;
    }
    return `${first} The quotation holds ${num(worst.totals.quotedMD ?? 0)}.`;
  }
  if (model.planImport === null) {
    return 'Effort is counted, but a finish date needs a schedule. Import the plan export to forecast.';
  }
  if (model.portfolio.groups === 0) {
    return 'Match stories to a quotation name in the report on the Links view.';
  }
  const p = model.portfolio;
  return `${num(p.burnedMD)} of ${num(p.backlogMD)} sized man-days are burned across ${plural(p.groups, 'group')}.`;
}

export function heroEyebrow(model: PlansModel): string {
  const parts = [
    plural(model.portfolio.groups, 'delivery group'),
    plural(model.plans.length, 'plan'),
  ];
  if (model.devopsImport) parts.push(`DevOps ${formatDay(model.asOf)}`);
  return parts.join(' · ');
}

/** The groups with a backlog still to burn. */
function withBacklog(model: PlansModel): number {
  return model.groups.filter(
    (g) => g.quoted && !g.quiet && g.totals.effort.backlogMD - g.totals.effort.burnedMD > 0,
  ).length;
}

export function heroFigures(model: PlansModel): HeroFigure[] {
  const p = model.portfolio;
  const hasDevops = model.devopsImport !== null;
  const pct = p.backlogMD > 0 ? Math.round((p.burnedMD / p.backlogMD) * 100) : 0;
  const atRiskRows = model.groups.filter((g) => g.quoted && !g.quiet && g.atRisk);

  const slips = atRiskRows.slice(0, 2).map((g) => {
    const slip = g.totals.forecast.slipWeeks ?? 0;
    return slip > 0
      ? `${g.label} +${slip} wk`
      : `${g.label} ${formatSignedMD(-(g.totals.headroomMD ?? 0))}`;
  });

  return [
    {
      id: 'burned',
      lead: true,
      label: 'Burned MD',
      value: hasDevops ? formatMD(p.burnedMD) : '—',
      notes: [
        {
          text: hasDevops
            ? `of ${formatMD(p.backlogMD)} sized · ${pct}%`
            : 'needs a DevOps extract',
          numeric: hasDevops,
        },
      ],
      ...(hasDevops ? { meter: { pct, tone: 'brand' as const } } : {}),
    },
    {
      id: 'remaining',
      label: 'Remaining MD',
      value: hasDevops ? formatMD(p.remainingMD) : '—',
      notes: [
        {
          text: hasDevops
            ? `across ${plural(withBacklog(model), 'group')} with a backlog`
            : 'needs a DevOps extract',
        },
      ],
    },
    {
      id: 'at-risk',
      label: 'Groups at risk',
      value: hasDevops && p.groups > 0 ? `${p.atRisk} of ${p.groups}` : '—',
      negative: p.atRisk > 0,
      notes: [
        {
          text:
            !hasDevops || p.groups === 0
              ? 'nothing to read yet'
              : slips.length > 0
                ? slips.join(', ')
                : 'none behind plan or over quote',
        },
      ],
    },
    // COVERAGE IS THE CAVEAT ON EVERY FIGURE BESIDE IT: burned and remaining
    // count only the stories DevOps has sized, so the share left unsized says
    // how far to trust them. It is also what fills the grid's fourth cell.
    {
      id: 'sized',
      label: 'Stories sized',
      value: hasDevops && p.stories > 0 ? `${p.sized} of ${p.stories}` : '—',
      notes: [
        {
          text:
            hasDevops && p.stories > 0
              ? `${Math.round((p.sized / p.stories) * 100)}% carry an effort; the rest count as zero`
              : 'nothing to read yet',
        },
      ],
    },
  ];
}

export interface ImportLine {
  key: 'plan' | 'devops';
  label: string;
  /** Formatted import date, or null when never imported. */
  date: string | null;
  /** The uploaded file's name. */
  source: string | null;
}

export function importLines(model: PlansModel): ImportLine[] {
  return [
    {
      key: 'plan',
      label: 'Plans',
      date: model.planImport ? formatDate(model.planImport.importedAt) : null,
      source: model.planImport?.sourceLabel ?? null,
    },
    {
      key: 'devops',
      label: 'DevOps',
      date: model.devopsImport ? formatDate(model.devopsImport.importedAt) : null,
      source: model.devopsImport?.sourceLabel ?? null,
    },
  ];
}
