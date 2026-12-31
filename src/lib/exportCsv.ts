// The one CSV writer for the view exports (Quotations, Capacity, Contract).
//
// MACHINE-READABLE, NOT LOCALE-FORMATTED. Numbers are written with a dot
// decimal point, no thousands separator and no currency sign, so a pivot table
// or a script reads them without cleaning. The on-screen "€12,345" is a view
// of the number, never the number. Fields are comma-separated (RFC 4180), rows
// end in CRLF, and the file opens with a UTF-8 byte-order mark: without it
// Excel reads the bytes as the local code page and mangles every accent.
//
// FORMULA INJECTION IS DEFUSED the way server/timelines/export.ts does it: a
// text cell beginning with = + - @, a tab or a CR gets a leading apostrophe.
// Numbers are never defused (a negative amount stays a number); only strings.
//
// This is the browser-side writer. The Timelines board export is built on the
// server, with a semicolon and decimal commas for a European Excel, and is a
// different contract.

export type CsvCell = string | number | null | undefined;

export const CSV_BOM = '\uFEFF';
const CRLF = '\r\n';

/** A finite number as plain text: no exponent, at most 6 decimals, no trailing zeros. */
export function csvNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  const fixed = n.toFixed(6);
  const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return csvNumber(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[,"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The whole file, BOM included. */
export function csvText(rows: ReadonlyArray<ReadonlyArray<CsvCell>>): string {
  return CSV_BOM + rows.map((r) => r.map(csvCell).join(',')).join(CRLF) + CRLF;
}

/** `UF Cockpit - <View> - <Quarter>.csv`; characters a file name cannot hold become spaces. */
export function csvFilename(view: string, quarter: string): string {
  const clean = (s: string): string => s.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return `UF Cockpit - ${clean(view)} - ${clean(quarter)}.csv`;
}

/** Hands the file to the browser, the way src/lib/canvasImage.ts saves a PNG. */
export function downloadCsv(
  filename: string,
  rows: ReadonlyArray<ReadonlyArray<CsvCell>>,
  doc: Document = document,
): void {
  const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
