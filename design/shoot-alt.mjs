/*
 * shoot-alt.mjs — render a named mockup file, full page, at one width.
 *
 * shoot.mjs knows the eight-screen deck and both themes. These candidate
 * screens are neither: they are single-theme, single-file bake-offs of a whole
 * design language, and pinning them into ALL would mean the deck's gates start
 * measuring pages that are not part of the deck.
 *
 *   node design/shoot-alt.mjs 03-estimates-stripi 03-estimates-cohere
 */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321/design/mockups';
const OUT = path.join('design', 'shots');
const WIDTH = Number(process.env.SHOT_WIDTH ?? 1920);
// The stripi screens carry no .mockbar toggle, so until they do this is the
// only way to see the dark theme at all — including for a human reviewing it.
const THEME = process.env.SHOT_THEME ?? 'light';

const screens = process.argv.slice(2);
const browser = await chromium.launch();
await mkdir(OUT, { recursive: true });

for (const screen of screens) {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: 1080 } });
  const res = await page.goto(`${BASE}/${screen}.html`, { waitUntil: 'networkidle' });
  if (!res || !res.ok()) {
    console.log(`skip ${screen} — ${res ? res.status() : 'no response'}`);
    await page.close();
    continue;
  }
  await page.evaluate(() => document.fonts.ready);
  if (THEME !== 'light') {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, THEME);
    // 300ms, for the same reason contrast.mjs waits: reading in the same tick
    // as a theme flip returns interpolated mid-transition colours.
    await page.waitForTimeout(300);
  }
  // The toggle is a mockup affordance, not part of the design. shoot.mjs hides
  // it for the other deck and this one has to as well, or every screenshot
  // ships with a control that will not exist in the app.
  await page.addStyleTag({ content: '.mockbar { display: none !important; }' });
  const suffix = THEME === 'light' ? '' : `-${THEME}`;
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.screenshot({ path: path.join(OUT, `${screen}-${WIDTH}${suffix}-full.png`), fullPage: true });
  await page.screenshot({ path: path.join(OUT, `${screen}-${WIDTH}${suffix}-viewport.png`) });
  console.log(`${screen} ${WIDTH}w ${THEME} ${h}px tall`);
  await page.close();
}

await browser.close();
