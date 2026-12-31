import { describe, expect, it } from 'vitest';
import { buildXlsx, columnName, sheetName, xmlEscape } from './xlsx.ts';
import { readZip } from './zipTestkit.ts';

describe('xlsx writer', () => {
  const buf = buildXlsx([
    {
      name: 'Weekly: Gantt/1',
      rows: [
        [{ v: 'Name', s: 'bold' }, 'Effort'],
        ['a & <b> "q"', 1.5],
        [{ v: null, s: 'fill' }, null],
      ],
      widths: [20, 8],
      freeze: { rows: 1, cols: 1 },
    },
  ]);
  const zip = readZip(buf);

  it('is a zip with the part set a spreadsheet needs, every CRC right', () => {
    expect([...zip.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(buf.subarray(0, 2).toString()).toBe('PK');
  });
  it('writes cells with escaped text, numbers and styles', () => {
    const sheet = zip.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain(
      '<c r="A2" t="inlineStr"><is><t xml:space="preserve">a &amp; &lt;b&gt; &quot;q&quot;</t></is></c>',
    );
    expect(sheet).toContain('<c r="B2"><v>1.5</v></c>');
    expect(sheet).toContain('<c r="A3" s="2"/>');
    expect(sheet).toContain('state="frozen"');
  });
  it('names the sheet legally', () => {
    expect(zip.get('xl/workbook.xml')).toContain('name="Weekly  Gantt 1"');
    expect(sheetName('x'.repeat(40))).toHaveLength(31);
  });
  it('helpers', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(xmlEscape('a\u0001b')).toBe('ab');
  });
});
