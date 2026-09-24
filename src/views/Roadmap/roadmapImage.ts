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
// A WINDOW, NOT ALWAYS THE WHOLE AXIS. `months` is passed in, so the page can
// export its full horizon while a deck export is trimmed to the twelve columns
// the slide has room for.

import {
  CANVAS_FONT,
  clipText,
  downloadCanvas,
  fontsReady,
  prepareCanvas,
  roundRect,
} from '@/lib/canvasImage';
import { fundingColorLiteral } from '@/domain/funding';
import { monthLabel } from '@/engine';
import { formatMoneyK } from '@/lib/format';
import type { MonthKey } from '@/domain/types';
import type { Band, RoadmapRow, SegmentKind, TodayMarker } from './roadmapModel';

// Mirrors the `:root` block of src/styles/tokens.css. See the header.
const INK = '#1B1C28';
const MUTED = '#55586B';
const FAINT = '#8A8DA0';
const CARD = '#FDFDFE';
const CANVAS_BG = '#F3F4F8';
const BORDER = '#E1E2EA';
const BORDER_STRONG = '#C9CBD8';
const ACCENT = '#5B5BD6';
const ACCENT_WEAK = '#E7E7FA';
const PIPELINE = '#0E7490';
const NEUTRAL = '#5B5D6E';
const NEUTRAL_WEAK = '#E7E8EF';
const DEFICIT = '#C6262C';

// Deck geometry: slide 8 of the Op SteerCo deck places its chart at x≈88 on a
// 1280-wide stage, so 1104 is the width it has to fill.
const W = 1104;
const PAD = 24;
const GUTTER = 250;
const ROW_H = 30;
const BAR_H = 20;
const HEAD_FY = 20;
const HEAD_Q = 22;
const HEAD_M = 24;
const TITLE_BLOCK = 58;
const LEGEND_H = 26;

const SEGMENT_FILL: Record<SegmentKind, string> = {
  contracted: ACCENT,
  pipeline: PIPELINE,
  unpriced: CARD,
};

export interface RoadmapImageParams {
  /** The axis to draw. Pass a slice to trim the export to a deck's width. */
  months: readonly MonthKey[];
  fyBands: readonly Band[];
  quarterBands: readonly Band[];
  rows: readonly RoadmapRow[];
  today: TodayMarker;
  /** The line under the title, e.g. 'Contracted through Q4.26. …'. */
  caption: string;
}

/** Build and download the roadmap PNG. */
export async function exportRoadmapImage(params: RoadmapImageParams): Promise<void> {
  const { months, fyBands, quarterBands, rows, today, caption } = params;
  if (months.length === 0 || rows.length === 0) return;

  await fontsReady();

  const headH = HEAD_FY + HEAD_Q + HEAD_M;
  const bodyH = rows.length * ROW_H;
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
  const axisX = PAD + GUTTER;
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

  // ---- Rows ---------------------------------------------------------------
  rows.forEach((row, i) => {
    const top = bodyTop + i * ROW_H;
    const mid = top + ROW_H / 2;
    const descoped = row.state !== 'live';

    ctx.fillStyle = fundingColorLiteral(row.fundingSource);
    roundRect(ctx, PAD, top + 5, 3, ROW_H - 10, 1.5);
    ctx.fill();

    ctx.font = `600 11px ${CANVAS_FONT}`;
    ctx.fillStyle = descoped ? FAINT : INK;
    const nameW = GUTTER - 24;
    const name = clipText(ctx, row.name, nameW);
    ctx.fillText(name, PAD + 11, mid - 1);
    if (descoped) {
      const w = ctx.measureText(name).width;
      ctx.strokeStyle = FAINT;
      line(ctx, PAD + 11, mid - 4.5, PAD + 11 + w, mid - 4.5);
    }

    ctx.font = `9px ${CANVAS_FONT}`;
    ctx.fillStyle = FAINT;
    const money = row.clientEstimate === null ? '—' : formatMoneyK(row.clientEstimate);
    const wos = row.wos.length > 0 ? row.wos.join(' · ') : 'No Work Order';
    ctx.fillText(clipText(ctx, `${money} · ${wos}`, nameW), PAD + 11, mid + 10);

    // The bar: one rounded box, clipped, with a flat rect per quarter inside.
    const barX = column(row.startIndex);
    const barW = row.span * colW - 1;
    const barY = mid - BAR_H / 2;
    ctx.save();
    roundRect(ctx, barX, barY, barW, BAR_H, 3);
    ctx.clip();
    let sx = barX;
    for (const segment of row.segments) {
      const sw = (segment.span / row.span) * barW;
      ctx.fillStyle = descoped ? NEUTRAL_WEAK : SEGMENT_FILL[segment.kind];
      ctx.fillRect(sx, barY, sw, BAR_H);
      if (!descoped && segment.kind === 'unpriced') hatch(ctx, sx, barY, sw, BAR_H);
      // The hairline between quarters, so two contracted ones still read as two.
      if (sx > barX) {
        ctx.strokeStyle = CARD;
        line(ctx, Math.round(sx) + 0.5, barY, Math.round(sx) + 0.5, barY + BAR_H);
      }
      sx += sw;
    }
    ctx.restore();
    if (descoped || row.segments.some((s) => s.kind === 'unpriced')) {
      ctx.strokeStyle = descoped ? NEUTRAL : BORDER_STRONG;
      roundRect(ctx, barX + 0.5, barY + 0.5, barW - 1, BAR_H - 1, 3);
      ctx.stroke();
    }
  });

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
