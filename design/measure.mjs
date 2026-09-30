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
    document.querySelectorAll('table').forEach((t, i) => {
      const span = (row) =>
        [...row.children].reduce((n, c) => n + (c.colSpan || 1), 0);
      const head = t.tHead?.rows[0];
      if (!head) return;
      const want = span(head);
      for (const body of t.tBodies) {
        for (const row of body.rows) {
          if (span(row) !== want) {
            out.structure.push(
              `table ${i + 1}: a body row spans ${span(row)} cells, header spans ${want}`,
            );
            return;
          }
        }
      }
      for (const foot of t.tFoot ? [t.tFoot] : []) {
        for (const row of foot.rows) {
          if (span(row) !== want) {
            out.structure.push(
              `table ${i + 1}: a footer row spans ${span(row)} cells, header spans ${want}`,
            );
          }
        }
      }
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
