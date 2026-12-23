// roadmapImage — the Roadmap as a deck-ready PNG, and a download.
//
// WHY THIS EXISTS. The Op SteerCo deck's delivery-roadmap slide is drawn by
// hand every month, from the same projects this app already holds. This makes
// it generated output. The canvas is sized to drop straight onto that deck's
// 1280x720 stage at its content width, so the image can be placed rather than
// rescaled.
//
// IT FOLLOWS THE SCREEN, AND THAT IS THE CONSTRAINT THAT DECIDES EVERY
// GEOMETRY BELOW. The screen now puts a bar's label ABOVE a thin rule and
// carries a cover strip on the field's own month axis; a slide that still drew
// a fat bar with the name inside it would be a different picture of the same
// data, presented as the same picture. So: 8px rules, labels over them at the
// same 5px/18px asymmetry, a lane hairline, the cover strip, and the contract
// cut painted through all of it.
//
// LIGHT PALETTE, HARDCODED, ON PURPOSE. Canvas takes colour strings and cannot
// read a custom property, and the sibling exporter
// (src/features/demand/projectsSummaryImage.ts) made the same call for the same
// reason: a slide is light whatever theme its author is in. The literals below
// mirror tokens.css's `:root` block and nothing resolves them at run time —
// `fundingColorLiteral` is the one place that does, and it is used here for
// exactly the one thing it is right for, the funding code.
//
// BARS ARE PACKED INTO LANES, so a row is not a project and there is no label
// gutter to put a name in — the label rides over the bar, exactly as it does
// on the slide this is modelled on.
//
// THE PAGE NO LONGER DOES THIS, AND THE SLIDE STILL DOES, ON PURPOSE. The page
// gave every bar a row of its own, with its name in a sticky gutter, because a
// scrolling page can be as tall as its data needs. A 1280x720 slide cannot: 23
// bars at one row each is ~1,000px of rows before the header and the cover
// strip, so the slide keeps the packed picture (`row.lane`, `laneCount`,
// `continuations` — all still computed by the model for exactly this reason).
// The two now differ in layout, not in data: same segments, same cut, same
// cover strip, same funding codes.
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
import { FUND_MOD, fundingColorLiteral } from '@/domain/funding';
import { monthLabel } from '@/engine';
import { labelTone } from './roadmapModel';
import { FUND_CODE } from './roadmapRead';
import type { MonthKey } from '@/domain/types';
import type { Band, Continuation, RoadmapRow, SegmentKind, TodayMarker } from './roadmapModel';
import type { CoverMonth } from './roadmapRead';

// Mirrors the `:root` block of src/styles/tokens.css. See the header.
const INK = '#0D253D';
const MUTED = '#273951';
const FAINT = '#616F88';
const CARD = '#FFFFFF';
const CANVAS_BG = '#F6F9FC';
const BORDER = '#E3E8EE';
const BORDER_STRONG = '#6B8FB5';
const ACCENT = '#533AFD';
const PIPELINE = '#273951';
const NEUTRAL = '#4D5A70';
const NEUTRAL_WEAK = '#EAEBEE';
const DEFICIT = '#A8113F';

// Deck geometry: slide 8 of the Op SteerCo deck places its chart at x≈88 on a
// 1280-wide stage, so 1104 is the width it has to fill.
const W = 1104;
const PAD = 24;
/**
 * One lane: 10px above the label, the label, 5px, the rule, 11px below.
 *
 * THE ASYMMETRY IS THE LOAD-BEARING PART and it is the screen's, scaled down
 * by a third for a 1104px slide. A label floating midway between two rules
 * binds to neither; at 5 above and 11 below it binds to the rule under it,
 * which is the only reason the gutter could be deleted.
 */
const ROW_TOP = 10;
const LABEL_H = 11;
const LABEL_GAP = 5;
const BAR_H = 7;
const ROW_BOTTOM = 11;
const ROW_H = ROW_TOP + LABEL_H + LABEL_GAP + BAR_H + ROW_BOTTOM;
/**
 * Below this many PIXELS a bar carries its rule only.
 *
 * It used to be a column count mirroring a constant in RoadmapRow.tsx, which
 * measured the wrong thing: three columns is ~168px on a twenty-month axis and
 * ~900px on a three-month one. Here the column width is already known, so the
 * question can be asked in the units it is actually about. The screen asks it
 * with a container query; there is nothing left to keep in sync.
 */
const MIN_LABEL_PX = 56;
const HEAD_FY = 18;
const HEAD_Q = 20;
const HEAD_M = 20;
const MARKER_H = 18;
const TITLE_BLOCK = 58;
const LEGEND_H = 24;
const COVER_CAP = 18;
const COVER_H = 34;
const COVER_NUM = 14;

/**
 * `gap` AND `unpriced` HAVE NO FILL, and the type is what forced this file to
 * say so.
 *
 * `Record<SegmentKind, string>` stopped compiling the moment `gap` joined
 * SegmentKind, which is the arrangement that keeps this canvas from drifting
 * away from the DOM in silence. Both are drawn as a broken run — see
 * `dashedRun` — so the values here are only ever the background a dash sits
 * on. The screen makes the same collapse and roadmap.css argues it: the bar's
 * SPAN carries the claim on the horizon, so the run only has to say whether
 * anything is in it.
 */
const SEGMENT_FILL: Record<SegmentKind, string> = {
  contracted: ACCENT,
  pipeline: CARD,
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
  /** Per month, how many projects have signed cover. See roadmapRead.ts. */
  cover: readonly CoverMonth[];
  coverPeak: number;
  coverCaption: string;
  /** 'None after Dec 26'. Empty when cover reaches the end of the axis. */
  coverCut: string;
  /** Axis column the contract rule sits on, or null. */
  cutIndex: number | null;
  cutTag: string;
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
  const { cover, coverPeak, coverCaption, coverCut, cutIndex, cutTag } = params;
  if (months.length === 0 || rows.length === 0) return;

  await fontsReady();
  CANVAS_FONT = canvasFont();
  // The 500 and 600 cuts are drawn only on this canvas, so no element requests them.
  await fontsReady([`500 11px ${CANVAS_FONT}`, `600 11px ${CANVAS_FONT}`]);

  const headH = HEAD_FY + HEAD_Q + HEAD_M + MARKER_H;
  const bodyH = laneCount * ROW_H;
  const coverH = cover.length > 0 ? COVER_CAP + COVER_H + COVER_NUM : 0;
  const h = Math.round(PAD * 2 + TITLE_BLOCK + LEGEND_H + headH + bodyH + coverH + PAD);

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
  // THE SWATCHES ARE THE MARKS. Four shapes and one ink: a filled rule, a
  // hatched one, a broken run and a struck outline. The screen's legend reuses
  // its own segment classes for the same reason — a legend whose swatch is a
  // different object from the thing it explains is one meaning drawn twice.
  const legendY = PAD + 18;
  const keys: [string, SegmentKind | 'descoped'][] = [
    ['Contracted', 'contracted'],
    ['Pipeline', 'pipeline'],
    ['No effort priced', 'unpriced'],
    ['Descoped', 'descoped'],
  ];
  ctx.font = `11px ${CANVAS_FONT}`;
  let lx = W - PAD;
  for (const [label, kind] of [...keys].reverse()) {
    const tw = ctx.measureText(label).width;
    lx -= tw;
    ctx.fillStyle = MUTED;
    ctx.fillText(label, lx, legendY);
    lx -= 18;
    swatch(ctx, kind, lx, legendY - 7, 14);
    lx -= 14;
  }

  // ---- The axis -----------------------------------------------------------
  const axisX = PAD;
  const axisW = W - PAD - axisX;
  const colW = axisW / months.length;
  const headTop = PAD + TITLE_BLOCK + LEGEND_H;
  const markerTop = headTop + HEAD_FY + HEAD_Q + HEAD_M;
  const bodyTop = markerTop + MARKER_H;
  const bodyBottom = bodyTop + bodyH;
  const column = (index: number) => axisX + index * colW;

  ctx.font = `600 10px ${CANVAS_FONT}`;
  ctx.fillStyle = FAINT;
  for (const band of fyBands) {
    ctx.fillText(band.label.toUpperCase(), column(band.startIndex) + 6, headTop + 13);
  }

  // THE QUARTER BAND IS TEXT AND A KEYLINE, NOT A TINT, and deleting the tint
  // was the single biggest improvement of the mockup's last round: a banded
  // quarter immediately right of the red rule reads as "the highlighted
  // region" rather than as the next step in an alternation, on the one
  // boundary this whole picture is about.
  ctx.font = `600 11px ${CANVAS_FONT}`;
  for (const band of quarterBands) {
    ctx.fillStyle = INK;
    ctx.fillText(band.label, column(band.startIndex) + 6, headTop + HEAD_FY + 14);
  }

  // THE YEAR WHERE IT CHANGES AND NOWHERE ELSE, as on the screen: 'Jul 26 Aug
  // Sep … Jan 27' says strictly more than 'Jul 26 Aug 26 Sep 26', because the
  // repetition was carrying nothing and the turn of the year now has a mark.
  ctx.font = `10px ${CANVAS_FONT}`;
  ctx.fillStyle = MUTED;
  months.forEach((month, i) => {
    const label =
      i === 0 || month.endsWith('-01') ? monthLabel(month) : monthLabel(month).split(' ')[0];
    ctx.fillText(label, column(i) + 6, headTop + HEAD_FY + HEAD_Q + 13);
  });

  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  line(ctx, axisX, markerTop - 0.5, W - PAD, markerTop - 0.5);

  // Quarter keylines only, past the first column, behind everything.
  for (const band of quarterBands) {
    if (band.startIndex === 0) continue;
    const x = Math.round(column(band.startIndex)) + 0.5;
    line(ctx, x, headTop, x, bodyBottom + coverH);
  }

  // Lane hairlines: one on top of every lane after the first. With the label
  // above the rule this is what makes "this label owns the rule under it"
  // unambiguous.
  for (let lane = 1; lane < laneCount; lane += 1) {
    const ly = Math.round(bodyTop + lane * ROW_H) + 0.5;
    line(ctx, axisX, ly, W - PAD, ly);
  }

  // ---- Continuation runs, on the rule's own line --------------------------
  for (const run of continuations) {
    const y = ruleTop(bodyTop, run.lane) + BAR_H / 2;
    dashedRun(ctx, column(run.startIndex) + 3, column(run.startIndex + run.span) - 3, y);
  }

  // ---- Bars: label over rule ----------------------------------------------
  for (const row of rows) {
    const top = bodyTop + row.lane * ROW_H;
    const barY = ruleTop(bodyTop, row.lane);
    const barX = column(row.startIndex);
    const barW = row.span * colW - 2;
    const muted = row.state !== 'live';

    // The label, above the rule. No halo and no tone-on-fill: the label sits
    // on the card, not on a segment, so there is one ink and `labelTone` picks
    // which register — body ink for a bar whose head is priced and signed,
    // muted for one whose head is bare, descoped or archived. Same split the
    // screen makes, same reason. The screen's halo exists because two rules
    // cross its label row; nothing crosses this one but the cut, which is
    // drawn over everything at the end and is 2px of red on 10px of text.
    if (barW >= MIN_LABEL_PX) {
      let tx = barX;
      if (!row.mixedFunding) {
        ctx.font = `600 9px ${CANVAS_FONT}`;
        ctx.fillStyle = fundingColorLiteral(row.fundingSource);
        const code = FUND_CODE[FUND_MOD[row.fundingSource]];
        ctx.fillText(code, tx, top + ROW_TOP + LABEL_H - 1);
        tx += ctx.measureText(code).width + 6;
      }
      ctx.font = `500 11px ${CANVAS_FONT}`;
      ctx.fillStyle = muted || labelTone(row) === 'light' ? MUTED : INK;
      const label = clipText(ctx, row.name, barX + barW - tx - 4);
      ctx.fillText(label, tx, top + ROW_TOP + LABEL_H - 1);
      if (muted) {
        // The strike is the second channel and it is the same mark on the name
        // as on the rule.
        const sw = ctx.measureText(label).width;
        ctx.strokeStyle = MUTED;
        line(ctx, tx, top + ROW_TOP + 6.5, tx + sw, top + ROW_TOP + 6.5);
      }
    }

    // The rule.
    for (const segment of row.segments) {
      const sx = column(segment.startIndex);
      const sw = (segment.span / row.span) * barW;
      if (segment.kind === 'gap' || segment.kind === 'unpriced') {
        dashedRun(ctx, sx + 2, sx + sw - 2, Math.round(barY + BAR_H / 2) + 0.5);
        continue;
      }
      if (muted) {
        strikeRun(ctx, sx, barY, sw);
        continue;
      }
      ctx.fillStyle = SEGMENT_FILL[segment.kind];
      ctx.fillRect(sx, barY, sw, BAR_H);
      if (segment.kind === 'pipeline') {
        hatch(ctx, sx, barY, sw, BAR_H);
        ctx.strokeStyle = BORDER_STRONG;
        ctx.strokeRect(Math.round(sx) + 0.5, barY + 0.5, Math.round(sw) - 1, BAR_H - 1);
      }
      // A hairline between two adjacent contracted quarters, so they read as
      // two. Never at the mouth of a break — the break already separates them.
      const previous = row.segments[row.segments.indexOf(segment) - 1];
      if (sx > barX && previous && previous.kind !== 'gap' && previous.kind !== 'unpriced') {
        ctx.strokeStyle = CARD;
        line(ctx, Math.round(sx) + 0.5, barY, Math.round(sx) + 0.5, barY + BAR_H);
      }
    }
  }

  // ---- The cover strip, on the field's own axis ---------------------------
  // THE SECOND STRUCTURAL BET. The predecessor drew this as a separate stacked
  // bar chart above the gantt, which meant the reader had to carry a shape
  // from one picture to another. On the shared axis the step to zero and the
  // red rule are the same vertical line.
  if (cover.length > 0) {
    const capY = bodyBottom + 12;
    ctx.strokeStyle = BORDER;
    line(ctx, axisX, bodyBottom + 0.5, W - PAD, bodyBottom + 0.5);
    ctx.font = `10px ${CANVAS_FONT}`;
    ctx.fillStyle = FAINT;
    ctx.fillText(coverCaption, axisX, capY);
    if (coverCut && cutIndex !== null) {
      ctx.fillStyle = DEFICIT;
      ctx.fillText(coverCut, column(cutIndex) + 5, capY);
    }

    const peak = Math.max(1, coverPeak);
    const stripTop = bodyBottom + COVER_CAP;
    const base = stripTop + COVER_H;
    // A COLUMN, NOT A BAND, AND THE SCREEN MADE THE SAME FIX. Filling the
    // month cell draws one unbroken slab wherever consecutive months carry the
    // same count — which is most of the axis, because cover changes at a
    // QUARTER boundary and not at a month one. The step down is the whole
    // claim of putting this strip on the field's axis, and a step is only
    // visible between two columns that are separated. `min(72%, 88px)` is
    // roadmap.css's rule, in pixels.
    const barW = Math.max(2, Math.min(colW * 0.72, 88));
    cover.forEach((month, i) => {
      const x = column(i) + (colW - barW) / 2;
      const w = barW;
      let bottom = base;
      if (month.signed > 0) {
        const hh = (month.signed / peak) * COVER_H;
        ctx.fillStyle = ACCENT;
        ctx.fillRect(x, bottom - hh, w, hh);
        bottom -= hh;
      }
      if (month.priced > 0) {
        const hh = (month.priced / peak) * COVER_H;
        ctx.fillStyle = CARD;
        ctx.fillRect(x, bottom - hh, w, hh);
        hatch(ctx, x, bottom - hh, w, hh);
        ctx.strokeStyle = BORDER_STRONG;
        ctx.strokeRect(
          Math.round(x) + 0.5,
          Math.round(bottom - hh) + 0.5,
          Math.round(w) - 1,
          Math.round(hh) - 1,
        );
      }
    });

    ctx.font = `10px ${CANVAS_FONT}`;
    ctx.textAlign = 'center';
    cover.forEach((month, i) => {
      ctx.fillStyle = month.signed === 0 ? DEFICIT : MUTED;
      ctx.fillText(String(month.signed), column(i) + colW / 2, base + 12);
    });
    ctx.textAlign = 'left';
  }

  // ---- Today, and the cut -------------------------------------------------
  // TWO FULL-HEIGHT RULES CANNOT BOTH BE RED. Today is a dashed neutral and
  // stops at the bars; the cut is solid red and runs through the cover strip,
  // because "cover steps to zero HERE" is the sentence this picture makes.
  const cutX = cutIndex === null ? null : Math.round(column(cutIndex)) + 1;

  if (today.index !== null) {
    const x = Math.round(column(today.index) + today.fraction * colW) + 0.5;
    ctx.save();
    ctx.strokeStyle = MUTED;
    ctx.setLineDash([3, 3]);
    line(ctx, x, markerTop, x, bodyBottom);
    ctx.restore();
    ctx.fillStyle = MUTED;
    ctx.font = `600 9px ${CANVAS_FONT}`;
    const label = `TODAY · ${monthLabel(today.monthKey).toUpperCase()}`;
    // THE TWO TAGS CAN LAND ON ONE COLUMN, and on the live shape they usually
    // do: a contract runs to the end of a quarter and "now" is inside the
    // quarter after it. Drawn naively they overprint — the first export of
    // this picture read "TODCAOVYE RE NODCST 2S6EP 26" — so when they collide
    // the today label hangs LEFT of its own rule. The rule does not move. The
    // screen makes the same flip, in roadmap.css.
    const w = ctx.measureText(label).width;
    const collides = cutX !== null && Math.abs(cutX - x) < w + 16;
    ctx.fillText(label, collides ? x - w - 5 : x + 4, markerTop + 12);
  }

  if (cutX !== null) {
    ctx.strokeStyle = DEFICIT;
    ctx.lineWidth = 2;
    line(ctx, cutX, headTop, cutX, bodyBottom + coverH);
    ctx.lineWidth = 1;
    ctx.fillStyle = DEFICIT;
    ctx.font = `600 9px ${CANVAS_FONT}`;
    ctx.fillText(cutTag.toUpperCase(), cutX + 5, markerTop + 12);
  }

  downloadCanvas(canvas, `roadmap-${months[0]}-to-${months[months.length - 1]}.png`);
}

/** The y of a lane's rule: the label and its 5px sit above it. */
function ruleTop(bodyTop: number, lane: number): number {
  return bodyTop + lane * ROW_H + ROW_TOP + LABEL_H + LABEL_GAP;
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * The broken run that means "nothing is priced here".
 *
 * ONE IMPLEMENTATION FOR THREE PLACES — between two bars on a lane, inside a
 * merged bar where no member covers those months, and over a stretch of
 * somebody's horizon that carries no effort. Spelled three times they would
 * drift apart, and they are supposed to read as the same statement. Saves and
 * restores the dash pattern rather than leaving it set, which is how the
 * continuation loop used to leak `[2, 3]` into whatever drew next.
 */
function dashedRun(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number): void {
  if (x2 <= x1) return;
  ctx.save();
  ctx.strokeStyle = BORDER_STRONG;
  ctx.setLineDash([3, 4]);
  line(ctx, x1, y, x2, y);
  ctx.restore();
}

/** A descoped or archived stretch: outlined, struck, no fill. */
function strikeRun(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  if (w <= 0) return;
  ctx.strokeStyle = NEUTRAL;
  ctx.strokeRect(Math.round(x) + 0.5, y + 0.5, Math.round(w) - 1, BAR_H - 1);
  line(ctx, x, Math.round(y + BAR_H / 2) + 0.5, x + w, Math.round(y + BAR_H / 2) + 0.5);
}

/** The 45-degree fill that means "priced, on no Work Order". */
function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = PIPELINE;
  ctx.lineWidth = 1;
  for (let i = -h; i < w; i += 4) line(ctx, x + i, y + h, x + i + h, y);
  ctx.restore();
}

/** A legend swatch, drawn as the mark it names. */
function swatch(
  ctx: CanvasRenderingContext2D,
  kind: SegmentKind | 'descoped',
  x: number,
  y: number,
  w: number,
): void {
  const h = 6;
  if (kind === 'unpriced' || kind === 'gap') {
    dashedRun(ctx, x, x + w, y + h / 2 + 0.5);
    return;
  }
  if (kind === 'descoped') {
    ctx.fillStyle = NEUTRAL_WEAK;
    ctx.fillRect(x, y, w, h);
    strikeRunAt(ctx, x, y, w, h);
    return;
  }
  ctx.fillStyle = SEGMENT_FILL[kind];
  ctx.fillRect(x, y, w, h);
  if (kind === 'pipeline') {
    hatch(ctx, x, y, w, h);
    ctx.strokeStyle = BORDER_STRONG;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
}

function strikeRunAt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.strokeStyle = NEUTRAL;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  line(ctx, x, Math.round(y + h / 2) + 0.5, x + w, Math.round(y + h / 2) + 0.5);
}
