// projectsSummaryImage — renders a deck-ready PNG TABLE summarising the projects
// currently in view (respecting the active filter + selected quarter) and
// triggers a download. Each row's "not yet contracted" € is signed: a live
// project is a DEBIT (positive, pipeline still to secure), a DESCOPED project is
// a CREDIT (negative, removed opportunity). A reconciliation footer splits the
// net total into the selected quarter vs amounts carried from earlier quarters.
// Drawn on an offscreen canvas so the export is theme-independent (light palette).

import { formatMoney } from '../../lib/format';

export type FundMod = 'core' | 'growth' | 'value' | 'da';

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

// Light-theme funding palette (mirrors --c-fund-* in styles/tokens.css).
const FUND_COLOR: Record<FundMod, string> = {
  core: '#3B5BDB',
  growth: '#0D7D6F',
  value: '#9A5B00',
  da: '#7A4FB5',
};

const INK = '#161629';
const MUTED = '#6B7280';
const FAINT = '#9CA3AF';
const CARD = '#FFFFFF';
const CANVAS_BG = '#F4F5F8';
const BORDER = '#E4E6EC';
const ROW_LINE = '#EEF0F4';
const CREDIT = '#C0392B';

const FONT = "'Geist Variable', 'Segoe UI', system-ui, -apple-system, Arial, sans-serif";
const MONO = "'Geist Mono Variable', 'Geist Variable', ui-monospace, 'Segoe UI', monospace";

const SCALE = 2;
const W = 960;
const PAD = 40;

// Column geometry (logical px).
const COL_NAME_X = PAD;
const COL_AMOUNT_RIGHT = W - PAD;
const COL_AMOUNT_W = 170;
const COL_FUND_X = PAD + 400;
const COL_FUND_W = COL_AMOUNT_RIGHT - COL_AMOUNT_W - 24 - COL_FUND_X;
const COL_NAME_W = COL_FUND_X - COL_NAME_X - 20;

function signedMoney(n: number): string {
  // formatMoney already prefixes '-' for negatives; add '+' for positives.
  return (n >= 0 ? '+' : '') + formatMoney(n);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Ellipsise `text` to fit `maxWidth`. `ctx.font` must already be set. */
function clip(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function download(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

function rowHeight(row: SummaryProjectRow): number {
  return (row.funding.length > 1 ? 56 : 42) + (row.carryNote ? 16 : 0);
}

const SRC_ROW_H = 44; // row height in the by-funding-source view

/** Build and download the projects-summary table PNG. */
export async function exportProjectsSummaryImage(params: ProjectsSummaryParams): Promise<void> {
  const { rows, sourceRows, bySource, filterLabel, amountHeader, totalLabel, selectedQuarter } =
    params;

  try {
    await (document.fonts?.ready ?? Promise.resolve());
  } catch {
    /* ignore */
  }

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

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = h * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2D context unavailable');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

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
  ctx.fillStyle = FUND_COLOR.core;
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
      ctx.fillStyle = FUND_COLOR[src.color];
      ctx.beginPath();
      ctx.arc(COL_NAME_X + 5, mid + 1, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `500 16px ${FONT}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.fillText(clip(ctx, src.label, COL_AMOUNT_RIGHT - COL_AMOUNT_W - (COL_NAME_X + 18)), COL_NAME_X + 18, mid + 5);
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
        ctx.fillStyle = FUND_COLOR[f.color];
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
    `   ·   carried from earlier quarters: ${signedMoney(earlier)}` +
    (hasCredit ? '   ·   net of descoped credits' : '');
  ctx.fillText(recon, COL_NAME_X, y + 48);

  ctx.font = `700 24px ${MONO}`;
  ctx.fillStyle = net < 0 ? CREDIT : FUND_COLOR.core;
  ctx.textAlign = 'right';
  ctx.fillText(formatMoney(net), COL_AMOUNT_RIGHT, y + 32);
  ctx.textAlign = 'left';

  const slug = `${filterLabel} ${selectedQuarter}${bySource ? ' by-source' : ''}`
    .replace(/[^\w\d]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  download(canvas, `projects-summary-${slug || 'all'}.png`);
}
