// The Portfolio's zoom, scale, Today and Fit (design §3.2; backlog "Portfolio zoom,
// scale, Today and Fit controls"). Pure: the view measures, this decides.
//
// FIT IS THE DEFAULT AND STAYS WHAT IT WAS. With no stored scale (`portfolioScale`
// null) px/day is `fitPpd`, the whole span over the width, exactly as before these
// controls existed. Fit writes null back. Zooming from Fit starts at the fitted scale
// and zoom, so the first press moves one step from what is on screen, not from a
// default the person never saw.
//
// ONE AXIS LANGUAGE WITH THE BOARD. The scale and zoom are the board's (gantt/axis.ts:
// SCALE_BASE × zoom, the same 0.4–8 clamp and ×1.4 step), and the header labels are
// the board's `headerRows`, built over a board-shaped axis that starts where the
// Portfolio's does. So "Week" reads the same on both screens, and a Quarter or Year
// scale gets quarter and year labels instead of month names squeezed to nothing.
//
// A ZOOM KEEPS THE DATE IN THE MIDDLE. The axis origin never moves with px/day (it is
// the Monday on or before the earliest date), so the day at a fraction of the visible
// timeline before the change is put back at the same fraction after it.

import { toDay } from '@/features/timelines/engine';
import type { IsoDate } from '@/domain/timelines';
import type { TimeScale } from '@/features/timelines/state';
import { fitScale, headerRows, LAND_FRACTION, pxPerDay, SCALE_BASE, stepZoom } from '../gantt/axis';
import type { HeaderCell } from '../gantt/axis';
import { fitPpd } from './portfolioModel';
import type { PAxis } from './portfolioModel';

export interface PortfolioScale {
  scale: TimeScale;
  zoom: number;
}

export { LAND_FRACTION };

/** The scale and zoom on screen: the stored choice, or what Fit amounts to. */
export function shownScale(
  stored: PortfolioScale | null,
  days: number,
  available: number,
): { scale: TimeScale; zoom: number; ppd: number; fitted: boolean } {
  if (stored) return { ...stored, ppd: pxPerDay(stored.scale, stored.zoom), fitted: false };
  const ppd = fitPpd(days, available);
  const { scale } = fitScale(days, available);
  return { scale, zoom: ppd / SCALE_BASE[scale], ppd, fitted: true };
}

/** One step in (1) or out (-1) from what is shown. */
export function stepScale(shown: PortfolioScale, dir: 1 | -1): PortfolioScale {
  return { scale: shown.scale, zoom: stepZoom(shown.zoom, dir) };
}

/** The board's two header rows over the Portfolio's axis. */
export function portfolioHeader(
  axis: PAxis,
  scale: TimeScale,
  today: IsoDate,
): { upper: HeaderCell[]; lower: HeaderCell[] } {
  return headerRows({
    start: axis.day0,
    end: axis.day0 + axis.days - 1,
    days: axis.days,
    dataDays: axis.days,
    ppd: axis.ppd,
    width: axis.width,
    scale,
    zoom: axis.ppd / SCALE_BASE[scale],
    today: toDay(today),
    span: null,
  });
}

/** The day (fractional) shown at `frac` of the visible timeline. */
export function dayAt(scrollLeft: number, view: number, ppd: number, frac: number): number {
  return (scrollLeft + frac * view) / ppd;
}

/** scrollLeft that puts axis x at `frac` of the visible timeline. */
export function scrollFor(x: number, view: number, frac: number): number {
  return Math.max(0, Math.round(x - frac * view));
}
