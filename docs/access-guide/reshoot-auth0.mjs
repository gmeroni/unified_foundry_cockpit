// Re-shoots the production screens WITHOUT creating an account.
//
// Sign-up shots stop at the passkey offer (Auth0 creates the user only when a
// passkey or password is actually set). The "Awaiting approval" shot signs in
// as the test account capture-auth0.mjs created, using the passkey it saved.
//   node docs/access-guide/reshoot-auth0.mjs .access-guide-auth/test-passkey.json
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { annotate, clearAnnotations, clipAround } from './overlay.mjs';

const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const APP = 'https://unified-foundry-cockpit.vercel.app';
const SIGNUP_EMAIL = 'name.lastname@example.com'; // typed, never submitted past the passkey offer
const saved = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const OUT = fileURLToPath(new URL('./screenshots/', import.meta.url));
mkdirSync(OUT, { recursive: true });

async function shot(page, file, marks, clipSel) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
  await annotate(page, marks);
  const clip = await clipAround(page, clipSel, clipSel === 'auth0-card' ? 14 : 32);
  await page.screenshot({ path: `${OUT}/${file}`, clip });
  await clearAnnotations(page);
  console.log(`saved ${file}`);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  locale: 'en-US',
  colorScheme: 'light',
});
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('WebAuthn.enable');
const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
  options: {
    protocol: 'ctap2',
    transport: 'internal',
    hasResidentKey: true,
    hasUserVerification: true,
    isUserVerified: true,
    automaticPresenceSimulation: false, // nothing answers until we say so
  },
});

try {
  await page.goto(`${APP}/`);
  await page.getByRole('button', { name: 'Continue with a passkey' }).waitFor();
  await shot(
    page,
    '01-login-signup-link.png',
    [{ loc: page.getByRole('link', { name: 'Sign up' }), n: 1, side: 'right' }],
    'auth0-card',
  );
  await shot(
    page,
    '06-login-with-passkey.png',
    [{ loc: page.getByRole('button', { name: 'Continue with a passkey' }), n: 1 }],
    'auth0-card',
  );

  await page.getByRole('link', { name: 'Sign up' }).click();
  await page.locator('#email').fill(SIGNUP_EMAIL);
  await shot(
    page,
    '02-signup-email.png',
    [
      { loc: page.locator('#email'), n: 1, pad: 14 },
      { loc: page.getByRole('button', { name: 'Continue', exact: true }).last(), n: 2 },
    ],
    'auth0-card',
  );

  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  await page.waitForURL(/signup\/passkeys/);
  await shot(
    page,
    '03-create-passkey.png',
    [
      { loc: page.getByRole('button', { name: 'Create a passkey' }), n: 1 },
      { loc: page.getByRole('button', { name: 'Continue without passkeys' }), n: '✕', bad: true },
    ],
    'auth0-card',
  );

  // Leave the sign-up unfinished and sign in as the saved test account.
  for (const c of saved.credentials) {
    await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: c });
  }
  await context.clearCookies();
  await page.goto(`${APP}/`);
  await page.getByRole('button', { name: 'Continue with a passkey' }).waitFor();
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: true });
  await page
    .getByRole('button', { name: 'Continue with a passkey' })
    .click()
    .catch(() => {});
  await page.waitForURL((u) => u.origin === APP, { timeout: 60_000 });
  console.log(`landed on ${new URL(page.url()).pathname}`);
  await page.getByRole('heading', { name: 'You are signed in, and not yet let in' }).waitFor();
  await shot(
    page,
    '05-awaiting-approval.png',
    [{ loc: page.locator('.state-ident'), n: 1 }],
    '.state-panel',
  );
  await page.screenshot({ path: `${OUT}/05b-awaiting-approval-full.png` });
} finally {
  await browser.close();
}
