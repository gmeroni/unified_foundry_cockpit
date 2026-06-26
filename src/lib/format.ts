const eur = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

/** Whole-euro display (compute at full precision, round only here). */
export function formatMoney(n: number): string {
  return eur.format(Math.round(n));
}

/** FTE to 2 decimal places. */
export function formatFte(n: number): string {
  return n.toFixed(2);
}

/** Integer percent. */
export function formatPct(n: number): string {
  return `${Math.round(n)}%`;
}
