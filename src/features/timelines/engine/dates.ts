// Date text for Timelines: what a person types into a date box and what the
// table shows back. Ported from the planning tool this replaces (parseDate,
// fmtWith); the storage format is always 'YYYY-MM-DD', these are only the
// display and input formats.
//
//   * parseDateInput answers three ways: an ISO string, '' for "no date" (empty
//     or whitespace) and null for "not a date". The distinction matters: '' clears
//     the field, null refuses the edit.
//   * ACCEPTED: yyyy-mm-dd (also / and . as separators); d/m/y with a 2- or
//     4-digit year, month first ONLY when the format is 'mdy'; '12 May 2026'
//     and '12 Mag 26' with Italian or English month names, matched on their
//     first three letters, case-insensitive. A 2-digit year is 20yy.
//   * IMPOSSIBLE DATES (31/02) are caught by a round trip through Date.UTC and
//     read back: JavaScript would otherwise roll 31 February into March.
//   * The named formats print English month names ('12 May 2026'); the input
//     side still accepts the Italian ones, since the boards it replaces were
//     typed in Italian.

import type { IsoDate } from '@/domain/timelines';

export type DateFormat = 'dmy2' | 'dmy' | 'dMy' | 'dMy2' | 'mdy' | 'iso';

const MONTHS_EN = [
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
const MONTHS_IT = [
  'Gen',
  'Feb',
  'Mar',
  'Apr',
  'Mag',
  'Giu',
  'Lug',
  'Ago',
  'Set',
  'Ott',
  'Nov',
  'Dic',
];

const MONTH_INDEX: ReadonlyMap<string, number> = new Map(
  [...MONTHS_IT, ...MONTHS_EN].map((name, k) => [name.toLowerCase(), k % 12] as const),
);

const pad2 = (n: number): string => String(n).padStart(2, '0');

function build(y: number, m: number, d: number): IsoDate | null {
  const t = new Date(Date.UTC(y, m, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m || t.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${pad2(m + 1)}-${pad2(d)}`;
}

/** Text typed by a person to an ISO date; '' for empty, null for invalid. */
export function parseDateInput(text: string, format: DateFormat): IsoDate | '' | null {
  const str = String(text ?? '').trim();
  if (str === '') return '';
  let y: number;
  let m: number;
  let d: number;
  let x: RegExpExecArray | null;
  if ((x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(str))) {
    y = Number(x[1]);
    m = Number(x[2]) - 1;
    d = Number(x[3]);
  } else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(str))) {
    const a = Number(x[1]);
    const b = Number(x[2]);
    if (format === 'mdy') {
      m = a - 1;
      d = b;
    } else {
      d = a;
      m = b - 1;
    }
    y = Number(x[3]);
  } else if ((x = /^(\d{1,2})\s+([A-Za-z\u00C0-\u00FF]+)\.?\s+(\d{2}|\d{4})$/.exec(str))) {
    d = Number(x[1]);
    const idx = MONTH_INDEX.get(x[2].slice(0, 3).toLowerCase());
    if (idx === undefined) return null;
    m = idx;
    y = Number(x[3]);
  } else {
    return null;
  }
  if (y < 100) y += 2000;
  return build(y, m, d);
}

/** An ISO date as the table shows it; '' for no date. */
export function formatDate(iso: IsoDate | null, format: DateFormat): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const mon = MONTHS_EN[m - 1];
  switch (format) {
    case 'dmy':
      return `${pad2(d)}/${pad2(m)}/${y}`;
    case 'dMy':
      return `${d} ${mon} ${y}`;
    case 'dMy2':
      return `${d} ${mon} ${String(y).slice(-2)}`;
    case 'mdy':
      return `${pad2(m)}/${pad2(d)}/${y}`;
    case 'iso':
      return `${y}-${pad2(m)}-${pad2(d)}`;
    case 'dmy2':
      return `${pad2(d)}/${pad2(m)}/${String(y).slice(-2)}`;
  }
}
