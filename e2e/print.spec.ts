// The print sheet (src/styles/print.css): Contract and the Capacity gap view each
// print as ONE clean page, with no nav and no controls.
//
// Chromium's own PDF engine is the judge: `page.pdf()` with `preferCSSPageSize`
// honours the stylesheet's `@page`, so the page count here is the page count a
// person gets from Print > Save as PDF. Set PRINT_EVIDENCE_DIR to keep the PDFs.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, gotoRoute, readState, test, writeState } from './fixtures';

const pageCount = (pdf: Buffer): number =>
  (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

const VIEWS = [
  { name: 'Contract', route: 'contract' },
  { name: 'Capacity gap', route: 'cockpit' },
] as const;

for (const view of VIEWS) {
  test(`${view.name} prints as one page without nav or controls`, async ({ page, request }) => {
    // Price the projects so the Contract ledgers carry figures, not a row of zeros.
    const { data, revision } = await readState(request);
    data.projects = data.projects.map((p, i) => ({ ...p, clientEstimate: 120_000 + i * 31_000 }));
    expect((await writeState(request, data, revision)).status()).toBe(200);

    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoRoute(page, view.route);
    await page.waitForLoadState('networkidle');
    await page.emulateMedia({ media: 'print' });

    await expect(page.locator('.topnav')).toBeHidden();
    await expect(page.locator('.view-actions')).toBeHidden();
    expect(await page.locator('.shell button:visible').count()).toBe(0);

    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const dir = process.env.PRINT_EVIDENCE_DIR;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `UF Cockpit - ${view.name} - print.pdf`), pdf);
    }
    expect(pageCount(pdf)).toBe(1);
  });
}
