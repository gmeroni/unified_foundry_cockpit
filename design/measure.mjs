/*
 * measure.mjs — the checks that reading the markup cannot make.
 *
 * Two families, both learned the hard way on this project:
 *
 * GEOMETRY. Carbon computes button and field block-size from clamp() over the
 * layout tokens. Nothing emits those at root by default, so every control silently
 * collapsed to ~20px with zero inline padding. That is invalid at COMPUTED-VALUE
 * time: the markup is right, the class names are right, the stylesheet is linked,
 * and it still renders wrong. Only measuring the box finds it.
 *
 * STRUCTURE. A backgrounded editor write completed nine minutes late and wrote back
 * a stale copy of a file, silently reverting three later edits. It was caught by a
 * table whose header and body cell counts stopped matching — not by looking at it.
 * Mismatched cell counts, orphan label[for] and duplicate ids are all things a
 * screenshot happily renders and a human reviewer reliably misses.
 *
 *   node design/measure.mjs [screen ...]
 */
import { chromium } from 'playwright';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321';
const ALL = [
  '01-overview',
  '02-capacity',
  '03-estimates',
  '04-roadmap',
  '05-contract',
  '06-data',
  '07-states',
  '08-system',
  // the direction that replaced the eight above. 404s harmlessly until built.
  '01-overview-stripi',
  '02-capacity-stripi',
  '03-estimates-stripi',
  '04-roadmap-stripi',
  '05-contract-stripi',
  '06-data-stripi',
  '07-states-stripi',
  '08-system-stripi',
  'index-stripi',
  // 03-estimates-cohere excluded from the sweep — see contrast.mjs for why.
];
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

const browser = await chromium.launch();
let problems = 0;

for (const screen of targets) {
  const res = await fetch(`${BASE}/${screen}`).catch(() => null);
  if (!res || !res.ok) {
    console.log(`skip ${screen} (not built)`);
    continue;
  }
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${BASE}/${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);

  const found = await page.evaluate(() => {
    const out = { geometry: [], structure: [] };

    // --- geometry: detect the BUG SIGNATURE, not a guessed size.
    // A deliberate density choice is legitimate: cds--layout--size-sm really is a
    // 32px button, and a 17-column week grid really does want a 24px cell. An
    // earlier version of this check asserted fixed minimums and flagged both as
    // defects, which would have had two correct screens "fixed" to be wrong.
    // What is never legitimate is the collapse: the clamp resolving invalid, which
    // zeroes inline padding on a button and drops any control under ~20px.
    for (const el of document.querySelectorAll('.cds--btn')) {
      const cs = getComputedStyle(el);
      if (parseFloat(cs.paddingInlineStart) === 0 && el.textContent.trim()) {
        out.geometry.push('a .cds--btn has zero inline padding — layout tokens missing');
        break;
      }
    }
    for (const sel of ['.cds--btn', '.cds--text-input', '.cds--select-input', '.cds--tag']) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width && r.height && r.height < 20) {
          out.geometry.push(`${sel} collapsed to ${Math.round(r.height)}px`);
          break;
        }
      }
    }

    // --- structure: things a render shows happily and a reviewer misses
    // ROWSPAN IS A COLUMN THIS ROW DOES NOT DECLARE. The first version of this
    // check summed colSpan alone, so a cell carrying rowspan="3" made the two
    // rows beneath it look one column short and it reported a correct table as
    // broken — on the very first screen of the new direction. A gate that cries
    // wolf on valid markup gets switched off, so this walks the section the way
    // a table layout does: cells carried down from earlier rows occupy their
    // columns whether or not this row mentions them.
    const widths = (section) => {
      const carried = []; // {cols, rowsLeft}
      const out2 = [];
      for (const row of section.rows) {
        let carry = 0;
        for (const c of carried) if (c.rowsLeft > 0) carry += c.cols;
        // Spend the carry BEFORE this row's own cells are registered, or a
        // rowspan=3 gets decremented in the row that created it and runs out
        // one row early.
        for (const c of carried) if (c.rowsLeft > 0) c.rowsLeft -= 1;
        let own = 0;
        for (const cell of row.children) {
          const cols = cell.colSpan || 1;
          own += cols;
          // rowSpan 0 means "to the end of this section" per the HTML spec.
          const rs = cell.rowSpan === 0 ? section.rows.length : cell.rowSpan || 1;
          if (rs > 1) carried.push({ cols, rowsLeft: rs - 1 });
        }
        out2.push(carry + own);
      }
      return out2;
    };

    document.querySelectorAll('table').forEach((t, i) => {
      if (!t.tHead?.rows.length) return;
      const want = Math.max(...widths(t.tHead));
      const check = (section, what) => {
        for (const w of widths(section)) {
          if (w !== want) {
            out.structure.push(
              `table ${i + 1}: a ${what} row spans ${w} cells, header spans ${want}`,
            );
            return true;
          }
        }
        return false;
      };
      for (const body of t.tBodies) if (check(body, 'body')) return;
      if (t.tFoot) check(t.tFoot, 'footer');
    });

    const ids = new Map();
    for (const el of document.querySelectorAll('[id]')) {
      ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
    }
    for (const [id, n] of ids) if (n > 1) out.structure.push(`duplicate id "${id}" x${n}`);

    for (const l of document.querySelectorAll('label[for]')) {
      if (!document.getElementById(l.htmlFor)) {
        out.structure.push(`label[for="${l.htmlFor}"] points at nothing`);
      }
    }
    return out;
  });

  const bad = found.geometry.length + found.structure.length;
  problems += bad;
  if (bad) {
    console.log(`\n${screen}`);
    for (const g of found.geometry) console.log(`  GEOMETRY  ${g}`);
    for (const s of found.structure) console.log(`  STRUCTURE ${s}`);
  } else {
    console.log(`ok   ${screen}`);
  }
  await page.close();
}

await browser.close();
console.log(`\n${problems} problem(s).`);
process.exit(problems ? 1 : 0);
