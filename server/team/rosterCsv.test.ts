// The roster CSV's format (server/team/rosterCsv.ts): what a double-click in a
// European Excel needs, the cell guards, and the blank Email column.

import { describe, expect, it } from 'vitest';
import { rosterCsv, rosterFilename } from './rosterCsv.ts';

const BOM = '\uFEFF';
const rows = [
  { id: 'r1', name: 'Zoë Ćirić', role: 'Engineer' },
  { id: 'r2', name: 'Rossi; Ana', role: 'Analyst "Senior"' },
  { id: 'r3', name: '=HYPERLINK("x")', role: '+Lead' },
];

describe('rosterCsv', () => {
  const out = rosterCsv(rows, { r1: 'zoe@example.test', r3: 'x@example.test' });

  it('starts with a BOM and the exact header, CRLF-terminated', () => {
    expect(out.startsWith(`${BOM}Name;Email;Role\r\n`)).toBe(true);
    expect(out.endsWith('\r\n')).toBe(true);
    expect(out.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('writes one row per person, accents intact, emails by id', () => {
    const lines = out.slice(BOM.length).split('\r\n');
    expect(lines[1]).toBe('Zoë Ćirić;zoe@example.test;Engineer');
    expect(lines).toHaveLength(rows.length + 2); // header + rows + trailing ''
  });

  it('quotes a cell holding ; or "', () => {
    expect(out).toContain('"Rossi; Ana";;"Analyst ""Senior"""');
  });

  it('defuses a cell that starts as a formula', () => {
    expect(out).toContain(`"'=HYPERLINK(""x"")";x@example.test;'+Lead`);
  });

  it('leaves the Email column blank when emails is null', () => {
    const lines = rosterCsv(rows, null).slice(BOM.length).split('\r\n');
    expect(lines[0]).toBe('Name;Email;Role');
    expect(lines[1]).toBe('Zoë Ćirić;;Engineer');
  });

  it('gives a header-only file for an empty roster', () => {
    expect(rosterCsv([], null)).toBe(`${BOM}Name;Email;Role\r\n`);
  });
});

describe('rosterFilename', () => {
  it('names the quarter and the day in plain ASCII', () => {
    expect(rosterFilename('Q3.26', '2026-12-22')).toBe('team-roster-Q3.26-2026-12-22.csv');
    expect(rosterFilename('Q"1/27 é', '2026-12-22')).toBe('team-roster-Q-1-27-e-2026-12-22.csv');
  });
});
