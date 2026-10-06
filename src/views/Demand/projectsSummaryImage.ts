// projectsSummaryImage — renders a deck-ready PNG TABLE summarising the projects
// currently in view (respecting the active filter + selected quarter) and
// triggers a download. Each row's "not yet contracted" € is signed: a live
// project is a DEBIT (positive, pipeline still to secure), a DESCOPED project is
// a CREDIT (negative, removed opportunity). A reconciliation footer splits the
// net total into the selected quarter vs amounts carried from earlier quarters.
// Drawn on an offscreen canvas so the export is theme-independent (light palette).

import { formatMoney, formatSignedMoney } from '@/lib/format';
import { fundModColorLiteral, type FundMod } from '@/domain/funding';
import {
  canvasFont,
  canvasMono,
  clipText,
  downloadCanvas,
  fontsReady,
  prepareCanvas,
  roundRect,
} from '@/lib/canvasImage';

export type { FundMod };

export interface SummaryFundingRow {
  label: string;
  /** This source's SIGNED share of the project's not-yet-contracted € (negative
   * for a descoped credit). */
  amount: number;
  color: FundMod;
}

export interface SummaryProjectRow {
  name: string;
  funding: SummaryFundingRow[];
  /** Signed € not yet contracted through the selected quarter (Σ funding shares). */
  uncontracted: number;
  /** Of `uncontracted`, the signed part carried from quarters before the selected one. */
  earlier: number;
  type: 'debit' | 'credit';
  /** Optional caption shown under the amount, e.g. 'incl. €12,000 from Q3.26'. */
  carryNote?: string;
}

/** A funding source with its aggregated signed not-yet-contracted € (the
 * "by funding source" summary view). */
export interface SummarySourceRow {
  label: string;
  amount: number;
  color: FundMod;
}

export interface ProjectsSummaryParams {
  rows: SummaryProjectRow[];
  /** Aggregated by funding source; drawn instead of `rows` when `bySource`. */
  sourceRows: SummarySourceRow[];
  /** Render the compact "funding source × amount" table instead of the per-project one. */
  bySource: boolean;
  /** Human label of the active lens, e.g. 'Pipeline (not yet contracted)' or 'WO07 — …'. */
  filterLabel: string;
  /** Amount-column header, e.g. 'Not yet contracted · Q4.26' or 'Contracted · WO07 · Q4.26'. */
  amountHeader: string;
  /** Footer total label, e.g. 'Total not yet contracted through Q4.26'. */
  totalLabel: string;
  selectedQuarter: string;
}

// The LIGHT-theme palette, and these are now the actual token values.
//
// Seven of them were near-misses of the real thing — #161629 for --c-text
// (#1b1c28), #6B7280 for --c-text-muted (#55586b), #9CA3AF for --c-text-faint
// (#8a8da0), #F4F5F8 for --c-bg (#f3f4f8), #E4E6EC for --c-border (#e1e2ea).
// Tailwind greys, left over from before this project had tokens, close enough
// that nobody spotted them and far enough that an exported slide did not match
// the app it came from. src/views/Roadmap/roadmapImage.ts already used the
// correct values; this file now agrees with it.
//
// Hardcoded on purpose — see src/lib/canvasImage.ts for why an exporter must
// not read the live stylesheet. Held in step with tokens.css by
// scripts/tokens.test.mjs.
const INK = '#0d253d'; // --c-text
const MUTED = '#273951'; // --c-text-muted
const FAINT = '#616f88'; // --c-text-faint
const CARD = '#ffffff'; // --c-surface
const CANVAS_BG = '#f6f9fc'; // --c-bg
const BORDER = '#e3e8ee'; // --c-border
const ROW_LINE = '#f6f9fc'; // --c-surface-2, the zebra/rule tone
const CREDIT = '#a8113f'; // --c-deficit

// NOT `const`, and not for want of trying. `next/font` hashes the family name,
// so unlike the colours above these two CANNOT be written down -- the only
// place the real family exists is the live `--font-sans` / `--font-mono`. See
// src/lib/canvasImage.ts for why reading those is not the exception its header
// warns about. The module-scope call yields the literal fallback on the server,
// where there is no `document`; the exporter re-reads both for real after
// `fontsReady()`, before the first `ctx.font`.
let FONT = canvasFont();
let MONO = canvasMono();

const W = 960;
const PAD = 40;

// Column geometry (logical px).
const COL_NAME_X = PAD;
const COL_AMOUNT_RIGHT = W - PAD;
const COL_AMOUNT_W = 170;
const COL_FUND_X = PAD + 400;
const COL_FUND_W = COL_AMOUNT_RIGHT - COL_AMOUNT_W - 24 - COL_FUND_X;
const COL_NAME_W = COL_FUND_X - COL_NAME_X - 20;

/** `clip` and `roundRect` moved to @/lib/canvasImage when the Roadmap exporter
 * became the second caller; the local name stays so the drawing code below is
 * untouched. */
const clip = clipText;

function rowHeight(row: SummaryProjectRow): number {
  return (row.funding.length > 1 ? 56 : 42) + (row.carryNote ? 16 : 0);
}

const SRC_ROW_H = 44; // row height in the by-funding-source view

/** Build and download the projects-summary table PNG. */
export async function exportProjectsSummaryImage(params: ProjectsSummaryParams): Promise<void> {
  const { rows, sourceRows, bySource, filterLabel, amountHeader, totalLabel, selectedQuarter } =
    params;

  await fontsReady();
  FONT = canvasFont();
  MONO = canvasMono();

  const net = rows.reduce((s, r) => s + r.uncontracted, 0);
  const earlier = rows.reduce((s, r) => s + r.earlier, 0);
  const current = net - earlier;
  const hasCredit = rows.some((r) => r.type === 'credit');

  const headerH = 34;
  const footerH = 78;
  const topBlock = 74; // title + subtitle + gap
  const bodyH = bySource
    ? sourceRows.length * SRC_ROW_H
    : rows.reduce((sum, r) => sum + rowHeight(r), 0);
  const h = Math.round(PAD * 2 + topBlock + headerH + bodyH + footerH);

  const { canvas, ctx } = prepareCanvas(W, h);

  // Backdrop + card + accent stripe.
  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, W, h);
  ctx.fillStyle = CARD;
  roundRect(ctx, 12, 12, W - 24, h - 24, 18);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = BORDER;
  roundRect(ctx, 12, 12, W - 24, h - 24, 18);
  ctx.stroke();
  ctx.save();
  roundRect(ctx, 12, 12, W - 24, h - 24, 18);
  ctx.clip();
  ctx.fillStyle = fundModColorLiteral('core');
  ctx.fillRect(12, 12, W - 24, 5);
  ctx.restore();

  let y = PAD;

  // Title.
  y += 22;
  ctx.textAlign = 'left';
  ctx.font = `600 22px ${FONT}`;
  ctx.fillStyle = INK;
  ctx.fillText('Project Estimates — summary', COL_NAME_X, y);

  // Subtitle.
  y += 24;
  ctx.font = `500 13px ${FONT}`;
  ctx.fillStyle = MUTED;
  const count = `${rows.length} project${rows.length === 1 ? '' : 's'}`;
  ctx.fillText(
    `${filterLabel} · ${selectedQuarter} · ${count}${bySource ? ' · by funding source' : ''}`,
    COL_NAME_X,
    y,
  );

  // Column header.
  y += 28;
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = FAINT;
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = '1px';
  ctx.textAlign = 'left';
  ctx.fillText(bySource ? 'FUNDING SOURCE' : 'PROJECT', COL_NAME_X, y);
  if (!bySource) ctx.fillText('FUNDING', COL_FUND_X, y);
  ctx.textAlign = 'right';
  ctx.fillText(amountHeader.toUpperCase(), COL_AMOUNT_RIGHT, y);
  ctx.textAlign = 'left';
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px';
  y += 10;
  ctx.strokeStyle = BORDER;
  ctx.beginPath();
  ctx.moveTo(PAD, y + 0.5);
  ctx.lineTo(W - PAD, y + 0.5);
  ctx.stroke();

  if (bySource) {
    // Body: one row per funding source (dot + label · aggregated signed amount).
    for (const src of sourceRows) {
      const mid = y + SRC_ROW_H / 2;
      ctx.fillStyle = fundModColorLiteral(src.color);
      ctx.beginPath();
      ctx.arc(COL_NAME_X + 5, mid + 1, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `500 16px ${FONT}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.fillText(
        clip(ctx, src.label, COL_AMOUNT_RIGHT - COL_AMOUNT_W - (COL_NAME_X + 18)),
        COL_NAME_X + 18,
        mid + 5,
      );
      ctx.font = `600 16px ${MONO}`;
      ctx.fillStyle = src.amount < 0 ? CREDIT : INK;
      ctx.textAlign = 'right';
      ctx.fillText(formatMoney(src.amount), COL_AMOUNT_RIGHT, mid + 5);

      y += SRC_ROW_H;
      ctx.strokeStyle = ROW_LINE;
      ctx.beginPath();
      ctx.moveTo(PAD, y + 0.5);
      ctx.lineTo(W - PAD, y + 0.5);
      ctx.stroke();
    }
  } else {
    // Body: one row per project.
    for (const row of rows) {
      const mainH = row.funding.length > 1 ? 56 : 42;
      const rh = mainH + (row.carryNote ? 16 : 0);
      const mid = y + mainH / 2;
      const amtColor = row.type === 'credit' ? CREDIT : INK;

      // Project name.
      ctx.font = `500 16px ${FONT}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.fillText(clip(ctx, row.name, COL_NAME_W), COL_NAME_X, mid + 5);

      // Funding source(s) + each source's signed share, stacked in lockstep.
      const lineGap = row.funding.length > 1 ? 20 : 0;
      let fy = mid + 5 - ((row.funding.length - 1) * lineGap) / 2;
      for (const f of row.funding) {
        ctx.fillStyle = fundModColorLiteral(f.color);
        ctx.beginPath();
        ctx.arc(COL_FUND_X + 4, fy - 4, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `500 13px ${FONT}`;
        ctx.fillStyle = INK;
        ctx.textAlign = 'left';
        ctx.fillText(clip(ctx, f.label, COL_FUND_W - 16), COL_FUND_X + 16, fy);

        ctx.font = `600 15px ${MONO}`;
        ctx.fillStyle = f.amount === 0 ? FAINT : amtColor;
        ctx.textAlign = 'right';
        ctx.fillText(formatMoney(f.amount), COL_AMOUNT_RIGHT, fy);
        fy += lineGap;
      }

      // Carry-over caption under the amount.
      if (row.carryNote) {
        ctx.font = `500 11px ${FONT}`;
        ctx.fillStyle = MUTED;
        ctx.textAlign = 'right';
        ctx.fillText(row.carryNote, COL_AMOUNT_RIGHT, y + mainH + 10);
      }

      y += rh;
      ctx.strokeStyle = ROW_LINE;
      ctx.beginPath();
      ctx.moveTo(PAD, y + 0.5);
      ctx.lineTo(W - PAD, y + 0.5);
      ctx.stroke();
    }
  }

  // Footer: net total + reconciliation (selected quarter vs carried-forward).
  y += 6;
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y + 0.5);
  ctx.lineTo(W - PAD, y + 0.5);
  ctx.stroke();
  ctx.lineWidth = 1;

  ctx.font = `600 15px ${FONT}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.fillText(totalLabel, COL_NAME_X, y + 26);

  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = MUTED;
  const recon =
    `In ${selectedQuarter}: ${formatMoney(current)}` +
    `   ·   carried from earlier quarters: ${formatSignedMoney(earlier)}` +
    (hasCredit ? '   ·   net of descoped credits' : '');
  ctx.fillText(recon, COL_NAME_X, y + 48);

  ctx.font = `700 24px ${MONO}`;
  ctx.fillStyle = net < 0 ? CREDIT : fundModColorLiteral('core');
  ctx.textAlign = 'right';
  ctx.fillText(formatMoney(net), COL_AMOUNT_RIGHT, y + 32);
  ctx.textAlign = 'left';

  const slug = `${filterLabel} ${selectedQuarter}${bySource ? ' by-source' : ''}`
    .replace(/[^\w\d]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  downloadCanvas(canvas, `projects-summary-${slug || 'all'}.png`);
}
