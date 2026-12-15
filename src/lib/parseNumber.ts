// parseNumber — read a number a person typed, in the locale they type it in.
//
// WHY THIS EXISTS. Two inputs parsed with `Number.parseFloat` and a
// strip-everything-but-digits regex. "0,5" committed 0; "1500,50" committed
// 150050; "1.500,50" committed 1.5005. Each saved without complaint. A comma
// decimal is how every euro-zone reader writes a fraction, and this is a euro
// app, so the parser has to read it rather than guess.
//
// THE RULES, in order:
//   1. Spaces (incl. NBSP / narrow NBSP) and currency symbols are dropped.
//      Anything else that is not a digit, '.', ',' or a leading sign is
//      unparseable: letters, "1e3", "12abc" return null.
//   2. Both '.' and ',' present: the LAST one is the decimal separator, the
//      other is grouping. A second decimal separator ("1.5,0.3") is null.
//   3. One kind only, more than once: it is grouping, and must group in
//      threes ("1.500.000"). "1.2.3" is null.
//   4. One kind, once: it is the decimal separator, UNLESS it equals the
//      locale's group separator AND is followed by exactly three digits, in
//      which case it is grouping ("1.500" is 1500 in it/de, 1.5 in en; "1,500"
//      the reverse). A leading "0" integer part is always a decimal ("0.500").
//
// Locale separators come from Intl.NumberFormat(locale).formatToParts(1234567.5),
// so the browser's own language decides rule 4. `toDraftText` is the inverse:
// it writes a number with the locale's decimal mark, so a value that is
// re-edited and re-parsed round-trips (0.125 shows "0,125" in it, never
// "0.125", which it would read as 125).

interface Separators {
  decimal: string;
  group: string;
}

const cache = new Map<string, Separators>();

function separators(locale?: string): Separators {
  const key = locale ?? '';
  const hit = cache.get(key);
  if (hit) return hit;
  let decimal = '.';
  let group = ',';
  try {
    const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
    decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.';
    group = parts.find((p) => p.type === 'group')?.value ?? ',';
  } catch {
    // Unknown locale tag: fall back to en conventions.
  }
  const out = { decimal, group };
  cache.set(key, out);
  return out;
}

/** Parse typed text to a finite number, or null when it cannot be read. */
export function parseNumber(text: string, locale?: string): number | null {
  const stripped = text.replace(/[\s\u00a0\u202f]+/g, '').replace(/\p{Sc}/gu, '');
  const m = /^([+\-\u2212]?)([0-9.,]+)$/u.exec(stripped);
  if (!m) return null;
  const negative = m[1] === '-' || m[1] === '\u2212';
  const body = m[2];
  if (!/[0-9]/.test(body)) return null;

  const dots = body.split('.').length - 1;
  const commas = body.split(',').length - 1;
  let normalised: string;

  const groupedInThrees = (s: string, sep: string) =>
    new RegExp(`^[0-9]{1,3}(\\${sep}[0-9]{3})+$`).test(s);

  if (dots > 0 && commas > 0) {
    const decimalSep = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ',';
    const groupSep = decimalSep === '.' ? ',' : '.';
    const decimalCount = decimalSep === '.' ? dots : commas;
    if (decimalCount !== 1) return null;
    const [intPart, frac] = body.split(decimalSep);
    if (!groupedInThrees(intPart, groupSep)) return null;
    normalised = `${intPart.split(groupSep).join('')}.${frac}`;
  } else if (dots > 1 || commas > 1) {
    const sep = dots > 1 ? '.' : ',';
    if (!groupedInThrees(body, sep)) return null;
    normalised = body.split(sep).join('');
  } else if (dots === 1 || commas === 1) {
    const sep = dots === 1 ? '.' : ',';
    const [intPart, frac] = body.split(sep);
    const asGroup = sep === separators(locale).group && /^[0-9]{3}$/.test(frac) && intPart !== '0';
    normalised = asGroup ? intPart + frac : `${intPart || '0'}.${frac}`;
  } else {
    normalised = body;
  }

  const n = Number(normalised);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** Write `n` as editable text using the locale's decimal mark, no grouping. */
export function toDraftText(n: number, locale?: string): string {
  const s = String(n);
  return /e/i.test(s) ? s : s.replace('.', separators(locale).decimal);
}
