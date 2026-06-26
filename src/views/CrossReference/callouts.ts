import type { GapCell } from '../../engine';
import { formatFte } from '../../lib/format';
import { GAP_EPSILON, type GapTone } from './gap';

export interface Callout {
  key: string;
  tone: Extract<GapTone, 'deficit' | 'surplus'>;
  skillName: string;
  periodLabel: string;
  /** signed FTE gap of the underlying cell */
  gap: number;
  /** ready-to-render phrase */
  text: string;
}

interface NamedCell extends GapCell {
  skillName: string;
  periodLabel: string;
}

/**
 * Top-N largest deficits and surpluses across all cells.
 * Deficit (gap<0): "Need +1.50 Data Eng — FY26 Q2"
 * Surplus (gap>0): "−1.00 Functional surplus — FY26 Q3"
 */
export function topCallouts(cells: NamedCell[], n = 3): Callout[] {
  const deficits = cells
    .filter((c) => c.gap <= -GAP_EPSILON)
    .sort((a, b) => a.gap - b.gap) // most negative first
    .slice(0, n)
    .map((c): Callout => {
      const need = formatFte(Math.abs(c.gap));
      return {
        key: `def-${c.skillProfileId}-${c.periodKey}`,
        tone: 'deficit',
        skillName: c.skillName,
        periodLabel: c.periodLabel,
        gap: c.gap,
        text: `Need +${need} ${c.skillName} — ${c.periodLabel}`,
      };
    });

  const surpluses = cells
    .filter((c) => c.gap >= GAP_EPSILON)
    .sort((a, b) => b.gap - a.gap) // largest surplus first
    .slice(0, n)
    .map((c): Callout => {
      const over = formatFte(c.gap);
      return {
        key: `sur-${c.skillProfileId}-${c.periodKey}`,
        tone: 'surplus',
        skillName: c.skillName,
        periodLabel: c.periodLabel,
        gap: c.gap,
        text: `−${over} ${c.skillName} surplus — ${c.periodLabel}`,
      };
    });

  return [...deficits, ...surpluses];
}
