// heroModel -- the Plans hero's claim, lede, figures and imports line, computed
// from the page's one model (plansModel.ts) so the hero cannot disagree with
// the ledger beneath it. Pure; no React.
//
// THE CLAIM IS THE WORST THING TRUE, IN ORDER: no DevOps extract (nothing can
// burn), then the worst over-quote row (the model sorts least headroom first, so
// the first `overQuote` row is the worst), then nothing matched, then the
// all-clear. There is no forecast and no plan claim: planning is off
// (plansFeatures.ts) and "over quote" needs no schedule. The all-clear is only
// reachable with a DevOps extract and at least one row read.
//
// ARCHIVED ROWS ARE NOT HERE: `model.groups` is live rows only, and the
// portfolio counts those.
//
// NO EUROS. Man-days come from formatMD; the prose helpers below round exactly as
// formatMD does so a headline and a figure agree.

import type { HeroFigure } from '@/components/ui';
import { formatDate, formatMD } from '@/lib/format';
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

/** The first live row whose DevOps backlog is bigger than its quote. */
export function worstGroup(model: PlansModel): PlanGroupRow | null {
  return model.groups.find((g) => g.overQuote) ?? null;
}

export function heroClaim(model: PlansModel): string {
  if (model.devopsImport === null) return 'The burn needs a DevOps extract.';
  const worst = worstGroup(model);
  if (worst) {
    const over = -(worst.totals.headroomMD ?? 0);
    return `${worst.label}'s DevOps backlog is ${manDays(over)} past its quotation.`;
  }
  if (model.portfolio.groups === 0) return 'No quotation matches the DevOps work yet.';
  return "Every project's DevOps backlog fits its quotation.";
}

/** At most two short sentences. Undefined when the claim says it all. */
export function heroLede(model: PlansModel): string | undefined {
  if (model.devopsImport === null) {
    return model.planning
      ? 'Quotations and plans are here, but effort comes from DevOps. Import the extract and every project gets a burn.'
      : 'Quotations are here, but effort comes from DevOps. Import the extract and every project gets a burn.';
  }
  const worst = worstGroup(model);
  if (worst) {
    const e = worst.totals.effort;
    return `${worst.label} has burned ${num(e.burnedMD)} of ${num(e.backlogMD)} sized man-days. The quotation holds ${num(worst.totals.quotedMD ?? 0)}.`;
  }
  if (model.portfolio.groups === 0) {
    return 'Tag stories with a project name, or map a tag to one, in the Mapping view.';
  }
  const p = model.portfolio;
  return `${num(p.burnedMD)} of ${num(p.backlogMD)} sized man-days are burned across ${plural(p.groups, 'project')}.`;
}

export function heroEyebrow(model: PlansModel): string {
  const parts = [plural(model.portfolio.groups, 'project')];
  if (model.planning) parts.push(plural(model.plans.length, 'plan'));
  if (model.devopsImport) parts.push(`DevOps ${formatDay(model.asOf)}`);
  return parts.join(' · ');
}

/** The rows with a backlog still to burn. */
function withBacklog(model: PlansModel): number {
  return model.groups.filter(
    (g) => g.quoted && !g.quiet && g.totals.effort.backlogMD - g.totals.effort.burnedMD > 0,
  ).length;
}

export function heroFigures(model: PlansModel): HeroFigure[] {
  const p = model.portfolio;
  const hasDevops = model.devopsImport !== null;
  const pct = p.backlogMD > 0 ? Math.round((p.burnedMD / p.backlogMD) * 100) : 0;
  const overRows = model.groups.filter((g) => g.quoted && !g.quiet && g.overQuote);
  const worst = overRows
    .slice(0, 2)
    .map((g) => `${g.label} ${formatMD(-(g.totals.headroomMD ?? 0))} over`);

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
            ? `across ${plural(withBacklog(model), 'project')} with a backlog`
            : 'needs a DevOps extract',
        },
      ],
    },
    {
      id: 'over-quote',
      label: 'Over quote',
      value: hasDevops && p.groups > 0 ? `${p.overQuote} of ${p.groups}` : '—',
      negative: p.overQuote > 0,
      notes: [
        {
          text:
            !hasDevops || p.groups === 0
              ? 'nothing to read yet'
              : worst.length > 0
                ? worst.join(', ')
                : 'every backlog fits its quote',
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

/** The imports the page offers: DevOps, and the plan export only with planning on. */
export function importLines(model: PlansModel): ImportLine[] {
  const devops: ImportLine = {
    key: 'devops',
    label: 'DevOps',
    date: model.devopsImport ? formatDate(model.devopsImport.importedAt) : null,
    source: model.devopsImport?.sourceLabel ?? null,
  };
  if (!model.planning) return [devops];
  return [
    {
      key: 'plan',
      label: 'Plans',
      date: model.planImport ? formatDate(model.planImport.importedAt) : null,
      source: model.planImport?.sourceLabel ?? null,
    },
    devops,
  ];
}
