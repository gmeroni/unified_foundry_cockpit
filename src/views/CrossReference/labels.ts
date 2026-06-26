const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** 'YYYY-MM' -> 'MMM YY' (e.g. '2026-02' -> 'Feb 26'). */
export function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  const yy = String(((y % 100) + 100) % 100).padStart(2, '0');
  return `${MONTH_ABBR[m - 1]} ${yy}`;
}
