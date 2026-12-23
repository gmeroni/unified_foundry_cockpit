// The rules for a Work Order's owner and term, written ONCE.
//
// Four gates refuse the same things and must agree, or a value one accepts is a
// 400 at the next: the registry input (src/features/data/SowRegistryPanel.tsx), the
// store's `updateSow`, the import gate (src/state/validation.ts) and the write
// gate (db/wire.ts). The database's `date` type and `sow_term_runs_forward`
// CHECK are the fifth, and the backstop.
//
// NO IMPORTS, deliberately: db/wire.ts imports this, and everything under db/
// must run under bare `node file.ts` (db/portability.test.ts), where the `@/`
// alias does not resolve.

/**
 * The longest owner the gates accept. A person's name, or two; long enough for
 * "Ava Lindqvist / Marco Bellini (interim)", short enough that the registry row
 * and every export stay readable. Not a database constraint: an over-long owner
 * is refused at the edge, with a path, rather than by a CHECK.
 */
export const SOW_OWNER_MAX_LENGTH = 120;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A real calendar date written 'YYYY-MM-DD' -- not merely the shape: '2026-02-30'
 * and '2026-13-01' are refused, and 2028-02-29 is accepted. Four-digit years
 * only, which is what Postgres's ISO output gives for every year this app will
 * see and what makes a plain string comparison chronological.
 *
 * Built on the parts, never on `new Date(text)`, whose parsing of a date-only
 * string is UTC and whose getters are local.
 */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/**
 * True when a term runs forwards or is only half stated. String comparison is
 * chronological for two values `isIsoDate` accepts. Equal is a one-day term.
 */
export function isTermOrdered(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
): boolean {
  if (!startDate || !endDate) return true;
  return endDate >= startDate;
}

/** An owner the gates accept: a string no longer than SOW_OWNER_MAX_LENGTH. */
export function isValidOwner(value: unknown): value is string {
  return typeof value === 'string' && value.length <= SOW_OWNER_MAX_LENGTH;
}
