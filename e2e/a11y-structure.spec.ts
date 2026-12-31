// Structural accessibility net over every route (WCAG 1.3.1, 4.1.2, 2.5.8).
//
// WHAT IT PINS, found by docs/audits/2026-12-accessibility-audit.md: exactly one
// <main> per page, every table / grid / treegrid has an accessible name, no visible
// control is unnamed, and a few controls the audit enlarged stay at least 24x24.
// It reads the DOM, not pixels: cheap, deterministic, and it fails on the day a new
// table ships without a name.
import type { Page } from '@playwright/test';
import { STORAGE_STATE } from './auth';
import { expect, seedTlBoard, test, timelinesApi } from './fixtures';
import { routeUrl, ROUTE_NAMES, TIMELINES_PEOPLE_URL, TIMELINES_URL } from './routes';

test.use({ storageState: STORAGE_STATE.admin });

interface Structure {
  mains: number;
  unnamedTables: string[];
  unnamedControls: string[];
}

async function structure(page: Page): Promise<Structure> {
  return page.evaluate<Structure>(`(() => {
    const shown = (e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    };
    const text = (e) => (e.textContent ?? '').replace(/\\s+/g, ' ').trim();
    const named = (e) => {
      if (e.getAttribute('aria-label')?.trim()) return true;
      const by = e.getAttribute('aria-labelledby');
      if (by && by.split(/\\s+/).some((id) => text(document.getElementById(id) ?? e) !== ''))
        return true;
      return false;
    };
    const unnamedTables = Array.from(
      document.querySelectorAll('table,[role=grid],[role=treegrid],[role=table]'),
    )
      .filter(shown)
      .filter((e) => !named(e) && !e.querySelector(':scope > caption'))
      .map((e) => e.tagName.toLowerCase() + '.' + (e.getAttribute('class') || ''));
    const unnamedControls = Array.from(
      document.querySelectorAll('button,a[href],select,textarea,input:not([type=hidden])'),
    )
      .filter(shown)
      .filter((e) => {
        if (named(e)) return false;
        const labels = e.labels;
        if (labels && Array.from(labels).some((l) => text(l) !== '')) return false;
        if (text(e) !== '') return false;
        return !e.querySelector('img[alt]:not([alt=""]),svg title');
      })
      .map((e) => e.tagName.toLowerCase() + '.' + (e.getAttribute('class') || ''));
    return {
      mains: document.querySelectorAll('main,[role=main]').length,
      unnamedTables,
      unnamedControls,
    };
})()`);
}

let boardId = '';
test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await timelinesApi(playwright, baseURL!, 'admin');
  boardId = (await seedTlBoard(api, `A11y structure ${Date.now().toString(36)}`)).id;
});

const urls = (): [string, string][] => [
  ...ROUTE_NAMES.map((r): [string, string] => [r, routeUrl(r)]),
  ['timelines home', TIMELINES_URL],
  ['timelines people', TIMELINES_PEOPLE_URL],
  ['timelines board', `${TIMELINES_URL}/${boardId}`],
  ['timelines activity', `${TIMELINES_URL}/${boardId}/activity`],
];

for (const [name] of urls()) {
  test(`structure: ${name}`, async ({ page }) => {
    const url = urls().find(([n]) => n === name)![1];
    await page.goto(url);
    await expect(page.getByRole('main')).toHaveCount(1);
    await page.waitForLoadState('networkidle');
    const s = await structure(page);
    expect(s.mains, 'exactly one main landmark').toBe(1);
    expect(s.unnamedTables, 'tables and grids need a name').toEqual([]);
    expect(s.unnamedControls, 'controls need a name').toEqual([]);
  });
}

test('the roster remove buttons are at least 24x24', async ({ page }) => {
  await page.goto(routeUrl('roster'));
  const btn = page.getByRole('button', { name: /^Remove / }).first();
  await expect(btn).toBeAttached();
  const box = await btn.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(24);
  expect(box!.height).toBeGreaterThanOrEqual(24);
});

// WCAG 1.4.10 Reflow: at 320 CSS px the page itself must not scroll sideways. A wide
// table scrolls inside its own card. Loaded at 320, not resized to it: a resize
// from a wider layout leaves transient widths and reports false positives.
test.describe('reflow at 320 CSS px', () => {
  test.use({ viewport: { width: 320, height: 700 } });
  const reflowUrls = (): [string, string][] => [
    ['team gap', routeUrl('cockpit')],
    ['roster', routeUrl('roster')],
    ['demand', routeUrl('demand')],
    ['roadmap', routeUrl('roadmap')],
    ['contract', routeUrl('contract')],
    ['data', routeUrl('data')],
    ['timelines home', TIMELINES_URL],
    ['timelines people', TIMELINES_PEOPLE_URL],
    ['timelines settings', '/timelines/settings'],
  ];
  for (const [name] of reflowUrls()) {
    test(`no sideways page scroll: ${name}`, async ({ page }) => {
      await page.goto(reflowUrls().find(([n]) => n === name)![1]);
      await expect(page.getByRole('main')).toHaveCount(1);
      await page.waitForLoadState('networkidle');
      const w = await page.evaluate<string>(
        `document.documentElement.scrollWidth + '/' + document.documentElement.clientWidth`,
      );
      const [scroll, client] = w.split('/').map(Number);
      expect(scroll, `scrollWidth/clientWidth ${w}`).toBeLessThanOrEqual(client);
    });
  }
});
