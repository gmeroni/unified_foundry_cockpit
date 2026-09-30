/*
 * measure.mjs — assert the Carbon controls actually have the size Carbon says.
 *
 * Carbon computes button and field block-size from clamp() over the layout tokens.
 * Nothing emits those at root by default, so every control silently collapsed to
 * ~20px with zero inline padding — invalid at computed-value time, which no amount
 * of reading the markup reveals. This is the check that would have caught it.
 *
 *   node design/measure.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(`${BASE}/01-overview`, { waitUntil: 'networkidle' });

const probes = [
  ['.cds--btn--primary', { minHeight: 48 }],
  ['.cds--content-switcher-btn', { minHeight: 32 }],
  ['.cds--tag', { minHeight: 18 }],
];

let bad = 0;
for (const [sel, want] of probes) {
  const box = await page.locator(sel).first().boundingBox().catch(() => null);
  if (!box) {
    console.log(`  MISSING ${sel}`);
    bad++;
    continue;
  }
  const pad = await page
    .locator(sel)
    .first()
    .evaluate((el) => getComputedStyle(el).paddingInlineStart);
  const ok = box.height >= want.minHeight - 1;
  if (!ok) bad++;
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'} ${sel.padEnd(28)} ${Math.round(box.width)}x${Math.round(box.height)}  padding-inline-start ${pad}  (want height >= ${want.minHeight})`,
  );
}
await browser.close();
console.log(`\n${bad} problem(s).`);
process.exit(bad ? 1 : 0);
