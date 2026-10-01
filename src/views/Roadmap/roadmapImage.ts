// roadmapImage — the Roadmap as a deck-ready PNG, and a download.
//
// WHY THIS EXISTS. The Op SteerCo deck's delivery-roadmap slide is drawn by
// hand every month, from the same projects this app already holds. This makes
// it generated output. The canvas is sized to drop straight onto that deck's
// 1280x720 stage at its content width, so the image can be placed rather than
// rescaled.
//
// LIGHT PALETTE, HARDCODED, ON PURPOSE. Canvas takes colour strings and cannot
// read a custom property, and the sibling exporter
// (src/views/Demand/projectsSummaryImage.ts) made the same call for the same
// reason: a slide is light whatever theme its author is in. The literals below
// mirror tokens.css's `:root` block and nothing resolves them at run time —
// `fundModColorLiteral` is the one place that does, and it is used here for
// exactly the one thing it is right for, the funding rail.
//
// BARS ARE PACKED INTO LANES, so a row is not a project and there is no label
// gutter to put a name in — the label rides on the bar, exactly as it does on
// screen and on the slide this is modelled on.
//
// A WINDOW, NOT ALWAYS THE WHOLE AXIS. `months` is passed in, so the page can
// export its full horizon while a deck export is trimmed to the twelve columns
// the slide has room for.

import {
  canvasFont,
  clipText,
  downloadCanvas,
  fontsReady,
  prepareCanvas,
  roundRect,
} from '@/lib/canvasImage';
import { fundingColorLiteral } from '@/domain/funding';
import { monthLabel } from '@/engine';
import { labelTone } from './roadmapModel';
import type { MonthKey } from '@/domain/types';
import type { Band, Continuation, RoadmapRow, SegmentKind, TodayMarker } from './roadmapModel';

// Mirrors the `:root` block of src/styles/tokens.css. See the header.
const INK = '#0D253D';
const MUTED = '#273951';
const FAINT = '#616F88';
const CARD = '#FFFFFF';
const CANVAS_BG = '#F6F9FC';
const BORDER = '#E3E8EE';
const BORDER_STRONG = '#6B8FB5';
const ACCENT = '#533AFD';
const ACCENT_WEAK = '#EAE7FF';
const PIPELINE = '#273951';
const NEUTRAL = '#4D5A70';
const NEUTRAL_WEAK = '#EAEBEE';
const DEFICIT = '#A8113F';
/** --c-accent-text: the ink that goes on a saturated fill. */
const ON_FILL = '#FFFFFF';

// Deck geometry: slide 8 of the Op SteerCo deck places its chart at x≈88 on a
// 1280-wide stage, so 1104 is the width it has to fill.
const W = 1104;
const PAD = 24;
const ROW_H = 26;
const BAR_H = 20;
/**
 * Below this many PIXELS a bar carries colour only.
 *
 * It used to be a column count mirroring a constant in RoadmapRow.tsx, which
 * measured the wrong thing: three columns is ~168px on a twenty-month axis and
 * ~900px on a three-month one. Here the column width is already known, so the
 * question can be asked in the units it is actually about. The screen asks it
 * with a container query; there is nothing left to keep in sync.
 */
const MIN_LABEL_PX = 64;
const HEAD_FY = 20;
const HEAD_Q = 22;
const HEAD_M = 24;
const TITLE_BLOCK = 58;
const LEGEND_H = 26;

/**
 * `gap` HAS NO FILL, and the type is what forced this file to say so.
 *
 * `Record<SegmentKind, string>` stopped compiling the moment `gap` joined
 * SegmentKind, which is the arrangement that keeps this canvas from drifting
 * away from the DOM in silence. A pause inside a merged bar is drawn as a dashed
 * run instead — see `dashedRun` — so the value here is only ever painted as the
 * background a dash sits on.
 */
const SEGMENT_FILL: Record<SegmentKind, string> = {
  contracted: ACCENT,
  pipeline: PIPELINE,
  unpriced: CARD,
  gap: CARD,
};

export interface RoadmapImageParams {
  /** The axis to draw. Pass a slice to trim the export to a deck's width. */
  months: readonly MonthKey[];
  fyBands: readonly Band[];
  quarterBands: readonly Band[];
  rows: readonly RoadmapRow[];
  /** Lanes the rows were packed into; the image is this many bars tall. */
  laneCount: number;
  continuations: readonly Continuation[];
  today: TodayMarker;
  /** The line under the title, e.g. 'Contracted through Q4.26. …'. */
  caption: string;
}

// THE FAMILY IS READ, NOT WRITTEN, and it has to be a `let` because of where
// it is read from. `next/font` hashes the family name, so the only place the
// real one exists is the live `--font-sans` -- see src/lib/canvasImage.ts. The
// module-scope call returns the literal fallback when there is no `document`
// (these modules evaluate on the server too); `exportRoadmapImage` re-reads it
// for real once the fonts are ready, which is before any of the draw helpers
// below interpolate it.
let CANVAS_FONT = canvasFont();

/** Build and download the roadmap PNG. */
export async function exportRoadmapImage(params: RoadmapImageParams): Promise<void> {
  const { months, fyBands, quarterBands, rows, laneCount, continuations, today, caption } = params;
  if (months.length === 0 || rows.length === 0) return;

  await fontsReady();
  CANVAS_FONT = canvasFont();

  const headH = HEAD_FY + HEAD_Q + HEAD_M;
  const bodyH = laneCount * ROW_H;
  const h = Math.round(PAD * 2 + TITLE_BLOCK + LEGEND_H + headH + bodyH + PAD);

  const { canvas, ctx } = prepareCanvas(W, h);

  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, W, h);
  ctx.fillStyle = CARD;
  roundRect(ctx, 8, 8, W - 16, h - 16, 14);
  ctx.fill();
  ctx.fillStyle = ACCENT;
  roundRect(ctx, 8, 8, 4, h - 16, 2);
  ctx.fill();

  // ---- Title + caption ----------------------------------------------------
  let y = PAD + 22;
  ctx.fillStyle = INK;
  ctx.font = `600 22px ${CANVAS_FONT}`;
  ctx.fillText('Roadmap', PAD, y);
  y += 20;
  ctx.fillStyle = MUTED;
  ctx.font = `13px ${CANVAS_FONT}`;
  ctx.fillText(clipText(ctx, caption, W - PAD * 2), PAD, y);

  // ---- Legend, right-aligned on the title line ----------------------------
  const legendY = PAD + 18;
  const keys: [string, string][] = [
    ['Contracted', ACCENT],
    ['Pipeline', PIPELINE],
    ['No effort priced', CARD],
    ['Descoped', NEUTRAL_WEAK],
  ];
  ctx.font = `11px ${CANVAS_FONT}`;
  let lx = W - PAD;
  for (const [label, fill] of [...keys].reverse()) {
    const tw = ctx.measureText(label).width;
    lx -= tw;
    ctx.fillStyle = MUTED;
    ctx.fillText(label, lx, legendY);
    lx -= 16;
    ctx.fillStyle = fill;
    roundRect(ctx, lx, legendY - 9, 10, 10, 2);
    ctx.fill();
    if (fill === CARD || fill === NEUTRAL_WEAK) {
      ctx.strokeStyle = BORDER_STRONG;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    lx -= 14;
  }

  // ---- The axis -----------------------------------------------------------
  const axisX = PAD;
  const axisW = W - PAD - axisX;
  const colW = axisW / months.length;
  const headTop = PAD + TITLE_BLOCK + LEGEND_H;
  const bodyTop = headTop + headH;
  const column = (index: number) => axisX + index * colW;

  ctx.font = `600 10px ${CANVAS_FONT}`;
  ctx.fillStyle = FAINT;
  for (const band of fyBands) {
    ctx.fillText(band.label.toUpperCase(), column(band.startIndex) + 6, headTop + 14);
  }
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  line(ctx, axisX, headTop + HEAD_FY + 0.5, W - PAD, headTop + HEAD_FY + 0.5);

  ctx.font = `600 11px ${CANVAS_FONT}`;
  for (const band of quarterBands) {
    const x = column(band.startIndex);
    ctx.fillStyle = ACCENT_WEAK;
    ctx.fillRect(x, headTop + HEAD_FY, band.span * colW - 1, HEAD_Q - 2);
    ctx.fillStyle = INK;
    ctx.fillText(band.label, x + 6, headTop + HEAD_FY + 15);
  }

  ctx.font = `10px ${CANVAS_FONT}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'center';
  months.forEach((month, i) => {
    ctx.fillText(monthLabel(month), column(i) + colW / 2, headTop + HEAD_FY + HEAD_Q + 15);
  });
  ctx.textAlign = 'left';

  ctx.strokeStyle = BORDER_STRONG;
  line(ctx, axisX, bodyTop - 0.5, W - PAD, bodyTop - 0.5);

  // Column rules, behind every bar.
  ctx.strokeStyle = BORDER;
  months.forEach((_, i) => {
    const x = Math.round(column(i)) + 0.5;
    line(ctx, x, headTop, x, bodyTop + bodyH);
  });

  // ---- Continuation runs, under the bars ----------------------------------
  for (const run of continuations) {
    const y = Math.round(bodyTop + run.lane * ROW_H + ROW_H / 2) + 0.5;
    dashedRun(ctx, column(run.startIndex) + 3, column(run.startIndex + run.span) - 3, y);
  }

  // ---- Bars ---------------------------------------------------------------
  for (const row of rows) {
    const top = bodyTop + row.lane * ROW_H;
    const mid = top + ROW_H / 2;
    const muted = row.state !== 'live';

    const barX = column(row.startIndex);
    const barW = row.span * colW - 2;
    const barY = mid - BAR_H / 2;

    ctx.save();
    roundRect(ctx, barX, barY, barW, BAR_H, 3);
    ctx.clip();
    for (const segment of row.segments) {
      // From the segment's own column rather than an accumulated float, now
      // that it carries one. Same arithmetic, no drift down a long bar.
      const sx = column(segment.startIndex);
      const sw = (segment.span / row.span) * barW;
      if (segment.kind === 'gap') {
        // Nothing of this initiative exists here. The page draws the same dotted
        // rule; drawing a fill would claim a project that is not there.
        dashedRun(ctx, sx + 2, sx + sw - 2, Math.round(mid) + 0.5);
        continue;
      }
      ctx.fillStyle = muted ? NEUTRAL_WEAK : SEGMENT_FILL[segment.kind];
      ctx.fillRect(sx, barY, sw, BAR_H);
      if (!muted && segment.kind === 'unpriced') hatch(ctx, sx, barY, sw, BAR_H);
      // No divider at the mouth of a pause: the pause already separates them.
      const previous = row.segments[row.segments.indexOf(segment) - 1];
      if (sx > barX && previous && previous.kind !== 'gap') {
        ctx.strokeStyle = CARD;
        line(ctx, Math.round(sx) + 0.5, barY, Math.round(sx) + 0.5, barY + BAR_H);
      }
    }
    // The funding cap on the leading edge, where the gutter's rail used to be.
    // Skipped on a mixed initiative: a funding colour is a commercial claim, and
    // the anchor's would be asserted of members funded elsewhere.
    if (!row.mixedFunding) {
      ctx.fillStyle = fundingColorLiteral(row.fundingSource);
      ctx.fillRect(barX, barY, 3, BAR_H);
    }
    ctx.restore();

    // THE OUTLINE IS STROKED PER RUN, not once around the whole bar. A single
    // rounded rect would draw a continuous border straight through a pause and
    // undo the gap entirely — the one thing the merged bar has to show.
    if (muted || row.segments.some((seg) => seg.kind === 'unpriced')) {
      ctx.strokeStyle = muted ? NEUTRAL : BORDER_STRONG;
      for (const [from, to] of solidRuns(row, column, barX, barW)) {
        roundRect(ctx, from + 0.5, barY + 0.5, to - from - 1, BAR_H - 1, 3);
        ctx.stroke();
      }
    }

    if (barW >= MIN_LABEL_PX) {
      ctx.font = `600 10px ${CANVAS_FONT}`;
      const label = clipText(ctx, row.name, barW - 14);
      // A halo in the OPPOSITE tone, because the label starts on the first
      // segment's fill and may run past it onto another. Same rule as the
      // screen; `labelTone` is where it is decided, once.
      const light = labelTone(row) === 'light';
      // These two were `rgba(253, 253, 254, .9)` and `rgba(15, 16, 22, .6)` —
      // the PREVIOUS palette's --c-surface and --c-bg, as alpha'd literals.
      // Neither hex exists in tokens.css any more, and nothing in the suite
      // pins them, so they would have survived the port unnoticed as the only
      // two off-palette colours in either exporter. They mirror roadmap.css's
      // `--rm-halo` at its LIGHT-theme values, which is what an export owes:
      // --c-surface at 90% under the dark ink, --c-text at 70% under the pale
      // one. ON_FILL is --c-accent-text, light.
      ctx.strokeStyle = light ? 'rgba(255, 255, 255, 0.9)' : 'rgba(13, 37, 61, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, barX + 9, mid + 3.5);
      ctx.lineWidth = 1;
      ctx.fillStyle = light ? INK : ON_FILL;
      ctx.fillText(label, barX + 9, mid + 3.5);
    }

    // DELIBERATELY NO "3 projects" COUNT. The screen carries one; a slide is a
    // deck artefact rather than a pixel twin of the page (see this file's
    // header), and 10px of secondary text on a 20px bar is noise at projector
    // distance. The bar's name is the claim; the count is a UI affordance.
  }

  // ---- Today --------------------------------------------------------------
  if (today.index !== null) {
    const x = column(today.index) + today.fraction * colW;
    ctx.strokeStyle = DEFICIT;
    ctx.lineWidth = 2;
    line(ctx, x, headTop, x, bodyTop + bodyH);
    ctx.lineWidth = 1;
    ctx.fillStyle = DEFICIT;
    ctx.font = `600 9px ${CANVAS_FONT}`;
    ctx.fillText('TODAY', x + 4, headTop + 9);
  }

  downloadCanvas(canvas, `roadmap-${months[0]}-to-${months[months.length - 1]}.png`);
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * The dotted rule that means "same initiative, nothing here".
 *
 * ONE IMPLEMENTATION FOR TWO PLACES — between two bars on a lane, and inside a
 * merged bar where no member covers those months. Spelled twice, the two dotted
 * runs would drift apart, and they are supposed to read as the same statement.
 * Saves and restores the dash pattern rather than leaving it set, which is how
 * the continuation loop used to leak `[2, 3]` into whatever drew next.
 */
function dashedRun(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number): void {
  if (x2 <= x1) return;
  ctx.save();
  ctx.strokeStyle = BORDER_STRONG;
  ctx.setLineDash([2, 3]);
  line(ctx, x1, y, x2, y);
  ctx.restore();
}

/**
 * The contiguous non-gap stretches of a bar, in pixels: `[from, to]` pairs.
 *
 * So the outline can be stroked around each part of a merged bar instead of
 * once around the union, which would run a border through the pause.
 */
function solidRuns(
  row: RoadmapRow,
  column: (i: number) => number,
  barX: number,
  barW: number,
): [number, number][] {
  const runs: [number, number][] = [];
  let start: number | null = null;
  for (const segment of row.segments) {
    const sx = column(segment.startIndex);
    if (segment.kind === 'gap') {
      if (start !== null) runs.push([start, sx]);
      start = null;
      continue;
    }
    if (start === null) start = sx;
  }
  if (start !== null) runs.push([start, barX + barW]);
  return runs;
}

/** The 45-degree fill that means "in the horizon, carrying no effort". */
function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = BORDER_STRONG;
  ctx.lineWidth = 1;
  for (let i = -h; i < w; i += 5) line(ctx, x + i, y + h, x + i + h, y);
  ctx.restore();
}
