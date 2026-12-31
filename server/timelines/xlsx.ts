// A dependency-free .xlsx writer: SpreadsheetML parts in a STORED (uncompressed)
// zip. It covers what the board's weekly-Gantt export needs and no more: one
// worksheet, text and number cells, a bold header, a shaded cell style, column
// widths and a frozen header/left block. Strings are inline (t="inlineStr"), so
// there is no shared-string table to keep in step.
//
// WHY NOT A LIBRARY. gate 5 of the exports work: no new dependency without
// approval, and a stored zip is ~40 lines. WHY STORED. The sheet is a few
// hundred KB at most and the zip is built per request; deflate would add CPU
// for bytes nobody counts.
//
// xlsx.test.ts reads the file back (zip directory, CRCs, sheet cells), which is
// the proof it is a valid container; the XML is the minimal part set Excel,
// LibreOffice and openpyxl all accept (content types, rels, workbook, styles,
// one sheet).

export type XlsxStyle = 'bold' | 'fill' | 'fillDone' | 'plain';

export interface XlsxCell {
  /** A string, a number, or null for an empty (but styleable) cell. */
  v: string | number | null;
  s?: XlsxStyle;
}

export interface XlsxSheet {
  name: string;
  rows: ReadonlyArray<ReadonlyArray<XlsxCell | string | number | null>>;
  /** Column widths in characters, by column index. */
  widths?: ReadonlyArray<number>;
  /** Freeze this many rows and columns. */
  freeze?: { rows: number; cols: number };
}

const STYLE_ID: Record<XlsxStyle, number> = { plain: 0, bold: 1, fill: 2, fillDone: 3 };

/** A1-style column letters, 0-based: 0 -> A, 26 -> AA. */
export function columnName(index: number): string {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** XML text: the five entities, and control characters XML 1.0 forbids dropped. */
export function xmlEscape(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- the point is to drop them
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  );
}

/** Excel refuses names over 31 characters or holding : \ / ? * [ ]. */
export function sheetName(raw: string): string {
  const clean = raw.replace(/[:\\/?*[\]]/g, ' ').trim();
  return (clean === '' ? 'Sheet1' : clean).slice(0, 31);
}

/**
 * A text cell that begins with = + - @ would still be TEXT here (inline strings
 * are never parsed as formulas), so unlike the CSV nothing is defused: the
 * workbook shows exactly what the row says.
 */
function cellXml(ref: string, cell: XlsxCell | string | number | null): string {
  const c: XlsxCell = cell !== null && typeof cell === 'object' ? cell : { v: cell };
  const style = c.s !== undefined && c.s !== 'plain' ? ` s="${STYLE_ID[c.s]}"` : '';
  if (c.v === null) return style === '' ? '' : `<c r="${ref}"${style}/>`;
  if (typeof c.v === 'number') {
    return Number.isFinite(c.v) ? `<c r="${ref}"${style}><v>${c.v}</v></c>` : '';
  }
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(c.v)}</t></is></c>`;
}

export function sheetXml(sheet: XlsxSheet): string {
  const f = sheet.freeze;
  const pane =
    f && (f.rows > 0 || f.cols > 0)
      ? `<sheetViews><sheetView workbookViewId="0"><pane${
          f.cols > 0 ? ` xSplit="${f.cols}"` : ''
        }${f.rows > 0 ? ` ySplit="${f.rows}"` : ''} topLeftCell="${columnName(f.cols)}${
          f.rows + 1
        }" activePane="${f.rows > 0 && f.cols > 0 ? 'bottomRight' : f.rows > 0 ? 'bottomLeft' : 'topRight'}" state="frozen"/></sheetView></sheetViews>`
      : '';
  const cols = sheet.widths?.length
    ? `<cols>${sheet.widths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
        .join('')}</cols>`
    : '';
  const body = sheet.rows
    .map((row, r) => {
      const cells = row.map((cell, c) => cellXml(`${columnName(c)}${r + 1}`, cell)).join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `${pane}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}</sheetData></worksheet>`
  );
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="4"><fill><patternFill patternType="none"/></fill>` +
  `<fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FF9DB8D9"/><bgColor indexed="64"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FF3F6AA6"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="4">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>` +
  `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export function workbookParts(sheets: ReadonlyArray<XlsxSheet>): Map<string, string> {
  const parts = new Map<string, string>();
  const head = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
  parts.set(
    '[Content_Types].xml',
    `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      `</Types>`,
  );
  parts.set(
    '_rels/.rels',
    `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  parts.set(
    'xl/workbook.xml',
    `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_REL}"><sheets>` +
      sheets
        .map(
          (s, i) =>
            `<sheet name="${xmlEscape(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
        )
        .join('') +
      `</sheets></workbook>`,
  );
  parts.set(
    'xl/_rels/workbook.xml.rels',
    `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`,
  );
  parts.set('xl/styles.xml', STYLES_XML);
  sheets.forEach((s, i) => parts.set(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
  return parts;
}

// ---- the stored zip -------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A fixed DOS timestamp (2026-01-01 00:00) so the same sheet is the same bytes. */
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

export function zipStored(files: ReadonlyMap<string, string>): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(text, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

export function buildXlsx(sheets: ReadonlyArray<XlsxSheet>): Buffer {
  return zipStored(workbookParts(sheets));
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
