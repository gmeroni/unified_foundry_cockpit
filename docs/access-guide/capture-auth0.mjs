// Captures the production sign-up + sign-in screens for the access guide.
//
// Creates ONE real account in the production Auth0 tenant (and a `pending`
// row in the app) with a CDP virtual passkey. Rerun it if the Auth0 branding
// changes; pass a fresh example.com address each time, e.g.
//   node docs/access-guide/capture-auth0.mjs firstname.lastname@example.com
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { annotate, clearAnnotations, clipAround } from './overlay.mjs';

const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const APP = 'https://unified-foundry-cockpit.vercel.app';
const EMAIL = process.argv[2] ?? 'firstname.lastname@example.com';
const OUT = fileURLToPath(new URL('./screenshots/', import.meta.url));
const LOG = fileURLToPath(new URL('./log/', import.meta.url));
mkdirSync(OUT, { recursive: true });
mkdirSync(LOG, { recursive: true });
// Outside the deliverable folder and gitignored: a rerun signs in as this
// account instead of creating another one.
const CRED_DIR = fileURLToPath(new URL('../../.access-guide-auth/', import.meta.url));
mkdirSync(CRED_DIR, { recursive: true });
const CRED_FILE = `${CRED_DIR}/test-passkey.json`;

const PLATFORM_PASSKEY = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
};

let n = 0;
async function trace(page, tag) {
  await page.waitForLoadState('networkidle').catch(() => {});
  const url = new URL(page.url());
  const head = await page
    .locator('h1')
    .first()
    .innerText()
    .catch(() => '(no h1)');
  console.log(`[${++n}] ${tag}: ${url.host}${url.pathname} — "${head.replace(/\s+/g, ' ')}"`);
  await page.screenshot({ path: `${LOG}/${String(n).padStart(2, '0')}-${tag}.png` });
}

async function shot(page, file, marks, clipSel) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
  await annotate(page, marks);
  const clip = await clipAround(page, clipSel, clipSel === 'auth0-card' ? 14 : 32);
  await page.screenshot({ path: `${OUT}/${file}`, clip });
  await clearAnnotations(page);
  console.log(`   saved ${file}`);
}

const AUTH0_CARD = 'auth0-card';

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
  options: PLATFORM_PASSKEY,
});

try {
  // 1. Open the link -> Auth0 log-in page.
  await page.goto(`${APP}/`);
  await trace(page, 'login');
  await shot(
    page,
    '01-login-signup-link.png',
    [{ loc: page.getByRole('link', { name: 'Sign up' }), n: 1, side: 'right' }],
    AUTH0_CARD,
  );

  // 2. Sign-up page, email typed.
  await page.getByRole('link', { name: 'Sign up' }).click();
  await trace(page, 'signup');
  await page.locator('#email').fill(EMAIL);
  await shot(
    page,
    '02-signup-email.png',
    [
      { loc: page.locator('#email'), n: 1, pad: 14 },
      { loc: page.getByRole('button', { name: 'Continue', exact: true }).last(), n: 2 },
    ],
    AUTH0_CARD,
  );

  // 3. Passkey offer.
  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  await page.waitForURL(/signup\/passkeys/);
  await trace(page, 'passkey-offer');
  await shot(
    page,
    '03-create-passkey.png',
    [
      { loc: page.getByRole('button', { name: 'Create a passkey' }), n: 1 },
      { loc: page.getByRole('button', { name: 'Continue without passkeys' }), n: '✕', bad: true },
    ],
    AUTH0_CARD,
  );

  // 4. Create it (the virtual authenticator answers instead of Windows Hello).
  await page.getByRole('button', { name: 'Create a passkey' }).click();
  // Record every screen between here and the app.
  for (let i = 0; i < 6; i++) {
    await page.waitForLoadState('networkidle').catch(() => {});
    const url = new URL(page.url());
    if (url.origin === APP) break;
    await trace(page, `after-create-${i}`);
    await page.waitForTimeout(2500);
  }
  await page.waitForURL((u) => u.origin === APP, { timeout: 60_000 });
  await trace(page, 'app-landing');

  const creds = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  console.log(`   virtual authenticator holds ${creds.credentials.length} credential(s)`);
  // Keep the test passkey OUTSIDE the deliverable folder so a rerun can sign in
  // as this account instead of creating another one.
  writeFileSync(CRED_FILE, JSON.stringify({ email: EMAIL, credentials: creds.credentials }));

  // 4b. Production refuses the FIRST session after a passkey sign-up (seen
  // 2026-12-16). Record it, sign out, and sign in with the passkey.
  if (new URL(page.url()).pathname === '/denied') {
    await shot(
      page,
      '04-denied-after-signup.png',
      [{ loc: page.getByRole('link', { name: 'Sign out' }), n: 1 }],
      '.state-panel',
    );
    // Auth0's log-in page asks for a passkey in the background (autofill), and
    // the virtual authenticator would answer before the page can be captured.
    await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: false });
    await page.getByRole('link', { name: 'Sign out' }).click();
    await page.waitForURL(/\/u\/login/, { timeout: 60_000 });
    await page.getByRole('button', { name: 'Continue with a passkey' }).waitFor();
    await trace(page, 'login-after-denied');
    await shot(
      page,
      '06-login-with-passkey.png',
      [{ loc: page.getByRole('button', { name: 'Continue with a passkey' }), n: 1 }],
      AUTH0_CARD,
    );
    await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: true });
    if (new URL(page.url()).origin !== APP) {
      await page
        .getByRole('button', { name: 'Continue with a passkey' })
        .click()
        .catch(() => {});
    }
    for (let i = 0; i < 6; i++) {
      await page.waitForLoadState('networkidle').catch(() => {});
      if (new URL(page.url()).origin === APP) break;
      await trace(page, `passkey-login-${i}`);
      await page.waitForTimeout(2500);
    }
    await page.waitForURL((u) => u.origin === APP, { timeout: 60_000 });
    await trace(page, 'after-passkey-login');
    if (new URL(page.url()).pathname === '/denied') {
      throw new Error('a passkey LOG-IN is refused too, not only the first session after sign-up');
    }
  }

  // 5. Awaiting approval.
  await page.getByRole('heading', { name: 'You are signed in, and not yet let in' }).waitFor();
  await shot(
    page,
    '05-awaiting-approval.png',
    [{ loc: page.locator('.state-ident'), n: 1 }],
    '.state-panel',
  );
  await page.screenshot({ path: `${OUT}/05b-awaiting-approval-full.png` });
  const sub = await page.locator('.state-ident').innerText();
  console.log(`   identifier shown: ${sub}`);

  if (process.argv[3] !== 'full') {
    console.log(
      '   stopping after the approval page (pass "full" to record the email log-in route)',
    );
    process.exitCode = 0;
    throw Object.assign(new Error('done'), { done: true });
  }

  // 6. Sign out, then sign back in with the passkey.
  await page.getByRole('link', { name: 'Sign out' }).click();
  await page.waitForLoadState('networkidle').catch(() => {});
  await trace(page, 'after-signout');
  if (new URL(page.url()).origin === APP) await page.goto(`${APP}/`);
  await page.waitForURL(/\/u\/login/);
  await trace(page, 'login-again');
  await shot(
    page,
    '06-login-with-passkey.png',
    [{ loc: page.getByRole('button', { name: 'Continue with a passkey' }), n: 1 }],
    AUTH0_CARD,
  );

  // Also record the email route, then use the passkey button.
  await page.locator('#username').fill(EMAIL);
  await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
  await page.waitForTimeout(2500);
  await trace(page, 'login-email-route');
  await shot(page, '06b-login-email-route.png', [], AUTH0_CARD);
  for (let i = 0; i < 6; i++) {
    await page.waitForLoadState('networkidle').catch(() => {});
    if (new URL(page.url()).origin === APP) break;
    await trace(page, `login-step-${i}`);
    const btn = page.getByRole('button', { name: /passkey|continue/i }).first();
    if (await btn.count()) await btn.click().catch(() => {});
    await page.waitForTimeout(2500);
  }
  await trace(page, 'signed-in-again');
} catch (e) {
  if (!e.done) {
    await trace(page, 'FAILED').catch(() => {});
    throw e;
  }
} finally {
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId }).catch(() => {});
  await browser.close();
}
