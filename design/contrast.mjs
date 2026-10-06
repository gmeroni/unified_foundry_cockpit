/*
 * contrast.mjs — read the colours the browser painted. Do not model them.
 *
 * THIS SCRIPT WAS WRONG THREE TIMES, THE SAME WAY, AND THAT IS THE POINT.
 *
 * Round 1 measured every hue against the SURFACE and reported zero failures. But a
 * gap cell paints hue on TINT, a pair nothing had measured.
 * Round 2 measured hue-on-tint — by re-implementing the color-mix() in JavaScript.
 * Round 3 (the system board, which reads the DOM) found that hand-written model was
 * mixing over the wrong ground: app.css mixes over var(--cds-layer) = #f4f4f4, this
 * script mixed over #ffffff. Deficit-on-tint really measures 4.15, not the 4.56 it
 * was reporting. Three rounds, three claims of zero failures, three times wrong.
 *
 * The common cause was never arithmetic. It was writing a MODEL of a derived value
 * instead of taking a READING of the rendered one. A token file can be read wrong,
 * a color-mix can be mixed over the wrong ground, an rgba can be measured as if it
 * were opaque. A painted pixel cannot lie about what it is.
 *
 * So this walks the real screens, finds every element that actually renders text,
 * resolves its effective background by climbing until something is opaque, and
 * measures that — compositing alpha rather than ignoring it.
 *
 * DO NOT CHAIN THE SELF-TEST WITH `&&`. This script exits non-zero when it
 * finds failures, and `_selftest` is a fixture that is SUPPOSED to fail — five
 * planted pairs per theme. So `contrast.mjs _selftest && contrast.mjs`
 * short-circuits after the first command and the sweep never runs, while the
 * shell reports something that looks like success. Run them as two commands.
 *
 *   node design/contrast.mjs [screen ...]
 *
 * THE READING ITSELF NOW LIVES IN design/contrast-probe.mjs, and this file is
 * the MOCKUP half: which screens, how a mockup is themed, and the one page that
 * publishes its own measurements. e2e/contrast.spec.ts is the other half and
 * points the same probe at the running application. Eight recorded bugs is too
 * many to have a second copy of; every comment that explains one moved into the
 * probe with the code that carries it.
 */
import { chromium } from 'playwright';
import { CARBON_EXEMPT, formatFail, measure, settle } from './contrast-probe.mjs';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321';

// TWO DECKS LIVE HERE AT ONCE, on purpose. The first eight are the drenched
// Carbon direction; the *-stripi screens are the direction that replaced it.
// Both are checked until one is deleted, because an unchecked deck in the repo
// is a deck somebody will copy from. Each entry 404s harmlessly until built.
const ALL = [
  '01-overview',
  '02-capacity',
  '03-estimates',
  '04-roadmap',
  '05-contract',
  '06-data',
  '07-states',
  '08-system',
  'index', // was missing, so the index had never been checked at all
  '01-overview-stripi',
  '02-capacity-stripi',
  '03-estimates-stripi',
  '04-roadmap-stripi',
  '05-contract-stripi',
  '06-data-stripi',
  '07-states-stripi',
  '08-system-stripi',
  'index-stripi',
];
// 03-estimates-cohere is NOT in the sweep, and that is a decision rather than
// an oversight. It is the losing candidate from the bake-off, kept as dated
// evidence of why the other one won, and it fails six pairs drawn straight
// from Cohere's own published tokens — coral at 2.21, muted at 2.57, slate at
// 3.81. Those failures are the evidence. Leaving it in ALL would mean a bare
// run of this gate is permanently red, and a gate that is always red is a gate
// nobody reads. Check it deliberately: `node design/contrast.mjs 03-estimates-cohere`.
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

const browser = await chromium.launch();
let total = 0;

for (const screen of targets) {
  const res = await fetch(`${BASE}/${screen}`).catch(() => null);
  if (!res || !res.ok) {
    console.log(`skip ${screen}`);
    continue;
  }
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`${BASE}/${screen}`, { waitUntil: 'networkidle' });
    // A mockup is a static document with no theme state of its own, so the
    // attribute IS the theme. The application cannot be themed this way —
    // see e2e/contrast.spec.ts, which sets the preference React reads instead.
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await settle(page);
    // ONE SOURCE OF TRUTH, NOT TWO. The system board measures its own pairs at
    // paint time and publishes them. It is also a CATALOGUE: it renders disabled
    // controls, forced states and deliberately-failing Carbon tokens as exhibits,
    // so a generic DOM sweep reads its documentation as defects. Where a page
    // publishes its own measurements, believe them instead of forming a second
    // opinion — the measuring belongs next to the pixels.
    const board = await page.evaluate(() => window.__board ?? null);
    if (board) {
      await page.close();
      console.log(
        `note ${screen} · ${theme} — ${board.pairs} pairs measured on the page, ` +
          `${board.fails} documented below threshold`,
      );
      for (const f of (board.failed ?? []).slice(0, 4)) console.log(`       ${f}`);
      // Not counted: these are Carbon's own token pairs, catalogued on purpose.
      continue;
    }

    const { fails } = await measure(page, { exempt: CARBON_EXEMPT });
    await page.close();
    total += fails.length;
    if (fails.length) {
      console.log(`\n${screen} · ${theme} — ${fails.length} failing pair(s)`);
      for (const f of fails.slice(0, 10)) console.log(`  ${formatFail(f)}`);
      if (fails.length > 10) console.log(`  … and ${fails.length - 10} more`);
    } else {
      console.log(`ok   ${screen} · ${theme}`);
    }
  }
}
await browser.close();
console.log(`\n${total} failing pair(s).`);
process.exit(total ? 1 : 0);
