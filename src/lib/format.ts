// format.ts — pure formatting helpers for the Q3.26 cockpit.
// No React, no side effects. Consumers pair these with the `.num` CSS
// utility (mono tabular numerals) for numeric display contexts.

/**
 * Formats an FTE quantity with up to 2 decimals, trimming trailing zeros.
 * Examples: 1 -> '1', 0.75 -> '0.75', 0.5 -> '0.5', 0.20 -> '0.2'.
 */
export function formatFte(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, '') || '0';
}

/**
 * Formats a monetary amount using Intl, whole-currency-unit precision.
 * Example: formatMoney(381700) -> '€381,700'.
 */
export function formatMoney(n: number, currency = 'EUR'): string {
  return new Intl.NumberFormat('en-IE', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(n);
}

/**
 * Compact thousands notation for money, e.g. 381700 -> '€381.7k', 596000 -> '€596k'.
 * Values under 1,000 fall back to the full formatted amount.
 */
export function formatMoneyK(n: number): string {
  const abs = Math.abs(n);
  if (abs < 1000) {
    return formatMoney(n);
  }
  const sign = n < 0 ? '-' : '';
  const k = abs / 1000;
  const kStr = (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')).toString();
  return `${sign}€${kStr}k`;
}

/**
 * Formats a man-day quantity, e.g. 821.9 -> '821.9 MD'.
 * Rounded to 1 decimal; trailing '.0' is trimmed.
 */
export function formatMD(n: number): string {
  const rounded = n.toFixed(1).replace(/\.0$/, '');
  return `${rounded} MD`;
}

/**
 * Formats an ISO date string as a short, locale-stable date, e.g.
 * '2026-04-08T…' -> '8 Apr 2026'. Invalid input returns '—'.
 */
export function formatDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(t));
}

/**
 * Formats a ratio (0..1 or already a percent value depending on caller
 * convention) as a percentage string with no decimals, e.g. 0.873 -> '87%'.
 * If the input already looks like a percent (magnitude > 1), it is treated
 * as already-scaled and only rounded, e.g. 87.3 -> '87%'.
 */
export function formatPct(n: number): string {
  const pct = Math.abs(n) <= 1 ? n * 100 : n;
  return `${Math.round(pct)}%`;
}
