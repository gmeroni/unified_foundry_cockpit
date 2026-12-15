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

// Intl formatters are ~100x more expensive to CONSTRUCT than to use, and these
// run on every cell of every grid. Build one per currency, lazily (so the first
// call still resolves the ambient locale/timezone the way a fresh construction
// would), then reuse it. `null` is cached for a code Intl refuses: the currency
// is a free string in the store, and a throw here would brick every screen that
// prints money, the Data field that could fix it included.
const moneyFormatters = new Map<string, Intl.NumberFormat | null>();

function moneyFormatter(currency: string): Intl.NumberFormat | null {
  const cached = moneyFormatters.get(currency);
  if (cached !== undefined) return cached;
  let formatter: Intl.NumberFormat | null;
  try {
    formatter = new Intl.NumberFormat('en-IE', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    });
  } catch {
    formatter = null;
  }
  moneyFormatters.set(currency, formatter);
  return formatter;
}

/**
 * Formats a monetary amount using Intl, whole-currency-unit precision.
 * Example: formatMoney(381700) -> '€381,700'. A code Intl rejects never throws:
 * it reads '<CODE> <number>', e.g. 'EURO 381,700'.
 */
export function formatMoney(n: number, currency = 'EUR'): string {
  const formatter = moneyFormatter(currency);
  if (formatter) return formatter.format(n);
  return `${currency} ${Math.round(n).toLocaleString('en-IE')}`;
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
 * Signed man-days, e.g. 15 -> '+15 MD', -3.26 -> '-3.3 MD'. Rounds BEFORE taking
 * the sign, so a variance of -0.04 reads '+0 MD' rather than '-0 MD'. Zero sits on
 * the positive side, as formatSignedMoney does.
 */
export function formatSignedMD(n: number): string {
  // toFixed, not Math.round: the same rounding formatMD prints, so the sign and
  // the digits can never disagree (Math.round sends -5.25 to -5.2, toFixed to -5.3).
  const rounded = Number(n.toFixed(1));
  return rounded >= 0 ? `+${formatMD(Math.abs(rounded))}` : formatMD(rounded);
}

/**
 * Formats an ISO date string as a short, locale-stable date, e.g.
 * '2026-04-08T…' -> '8 Apr 2026'. Invalid input returns '—'.
 */
export function formatDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  return dateFormatter().format(new Date(t));
}

// Same hoisting as formatMoney: one lazily-built instance, reused. Lazy rather
// than module-scope so the LOCAL timezone is still resolved at first format —
// formatDate renders in local time and the pinned cases depend on it.
let dateFormatterInstance: Intl.DateTimeFormat | null = null;

function dateFormatter(): Intl.DateTimeFormat {
  dateFormatterInstance ??= new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return dateFormatterInstance;
}

/**
 * Formats a RATIO (0..1) as a percentage, to at most one decimal with a trailing
 * zero trimmed: 0.873 -> '87.3%', 0.5 -> '50%'.
 *
 * The `formatPct` this replaces GUESSED its unit — `Math.abs(n) <= 1` meant a
 * ratio, anything larger meant an already-scaled percent — so 1.5 read as '2%'
 * rather than '150%'. Meanwhile Demand carried its own 0-100 helper at one
 * decimal, so the same funding split rendered '33.3%' there and '33%' in
 * Contract. One rule now, and the unit is the caller's to state.
 */
export function formatPercent(ratio: number): string {
  return `${Number((ratio * 100).toFixed(1))}%`;
}

/** The same rule for a value already expressed as 0..100. */
export function formatPercentOf100(pct: number): string {
  return formatPercent(pct / 100);
}

// --- Signed variants ---------------------------------------------------------
//
// Seven near-identical copies of these lived across Cockpit and Demand, plus
// four inline `n >= 0 ? '+' : ''` sites. They agreed on the negative (whatever
// the base formatter emits — an ASCII hyphen) but not on the boundary: the FTE
// copies used `n > 0` so a zero gap rendered bare, the money copies used
// `n >= 0` so a zero variance rendered '+€0'. Both behaviours are preserved
// below, deliberately, because they are the right call in each context: a
// balanced gap is not "+0", but a variance of zero is on the positive side of
// the ledger.

/** Signed FTE. Zero renders bare — a balanced gap is not a surplus. */
export function formatSignedFte(n: number): string {
  const formatted = formatFte(n);
  return n > 0 ? `+${formatted}` : formatted;
}

/** Signed money. Zero renders as '+', sitting on the positive side of the ledger. */
export function formatSignedMoney(n: number, currency = 'EUR'): string {
  const formatted = formatMoney(n, currency);
  return n >= 0 ? `+${formatted}` : formatted;
}
