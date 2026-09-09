// The gate's only door.
//
// A SERVER COMPONENT WITH A PLAIN FORM, and no `'use client'` anywhere below it.
// The form is `method="post" action="/api/login"`, which is HTML that works
// before a single byte of JavaScript has run: sign-in does not depend on the
// framework chunks loading, on hydration succeeding, or on a fetch. That is not
// nostalgia. The one page an unauthenticated visitor can reach is the one page
// whose failure mode is "nobody can get in", so it has the fewest moving parts
// of anything in this repo.
//
// IT LIVES OUTSIDE `app/(cockpit)/`, WHICH IS THE POINT OF THAT ROUTE GROUP.
// The cockpit's layout reads the store (app/boot-gate.tsx) before it renders
// anything; this page must not, for two independent reasons. A visitor who
// cannot authenticate has no business causing a database read -- and an
// unreachable or empty store would otherwise take the login page down with it,
// which is precisely when someone needs to sign in and read the remedy.
//
// NO STYLESHEET OF ITS OWN, exactly as src/components/Boot.tsx argues: the
// Next.js migration proves the stylesheet came through unchanged with
// `npm run css:parity`, and a harness that reports "four rules gained" cannot
// tell a regression from a deliberate addition. So this composes `.card`,
// `.eyebrow`, `.data-input` and `.ui-btn--primary`, which already exist, and
// spells the handful of one-off layout values inline.
//
// WHAT IT IS ALLOWED TO SAY, in full: "that password was not right." Not whether
// a password was submitted, not whether this deployment has one configured, not
// how many attempts are left (there is no counter), not when the last one was.
// `server/auth/login.ts` answers every failure identically and this page renders
// the one bit it is handed -- `?retry=1` -- because a form that silently
// re-renders empty is indistinguishable from a broken one.

import type { Metadata } from 'next';
import { safeDestination } from '../../server/auth/login.ts';

export const metadata: Metadata = {
  title: 'Sign in — Unified Foundry Cockpit',
  // `noindex` is also an HTTP header on every response (server/auth/gate.ts) and
  // a robots.txt disallow. Three mechanisms because they fail differently: a
  // crawler that ignores robots.txt still sees the header, and a crawler reached
  // through a link that skipped the header still sees this.
  robots: { index: false, follow: false },
};

const CENTRED = {
  minHeight: '100dvh',
  display: 'grid',
  placeItems: 'center',
  padding: 'var(--sp-6)',
} as const;

const PANEL = { width: '100%', maxWidth: '24rem' } as const;

const FIELD = { display: 'grid', gap: 'var(--sp-2)', marginTop: 'var(--sp-5)' } as const;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const retried = params.retry !== undefined;

  // The same validator the endpoint applies to the submitted value, applied
  // again to the value that arrives in the URL. Not belt-and-braces: this one
  // stops a hostile `?next=` being REFLECTED into the page's markup at all,
  // where a `javascript:` or absolute URL would sit in a hidden field waiting
  // for the endpoint's check to be the only thing between it and a redirect.
  // Two checks, because the value crosses two boundaries.
  const next = safeDestination(typeof params.next === 'string' ? params.next : undefined);

  return (
    <main style={CENTRED}>
      <div className="card" style={PANEL}>
        <p className="eyebrow">Unified Foundry</p>
        <h1 style={{ fontSize: 'var(--fs-xl)', margin: 'var(--sp-3) 0 var(--sp-2)' }}>
          Resource &amp; Contract Cockpit
        </h1>
        <p style={{ color: 'var(--c-text-muted)', margin: 0, fontSize: 'var(--fs-sm)' }}>
          This deployment holds client contract values. It needs the password.
        </p>

        <form method="post" action="/api/login">
          {/* Hidden rather than a query string on the action, so the value the
              endpoint reads is the one this page validated -- and so the
              password POST does not carry a path in its URL. */}
          <input type="hidden" name="next" value={next} />

          <div style={FIELD}>
            <label htmlFor="password" className="eyebrow">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              className="data-input"
              autoComplete="current-password"
              required
              // No `minLength`. The floor lives in scripts/auth-hash.mjs, at the
              // one moment the plaintext exists; a length hint here would tell an
              // attacker how long the password is.
              aria-describedby={retried ? 'login-error' : undefined}
            />
          </div>

          {retried ? (
            <p
              id="login-error"
              role="alert"
              style={{
                color: 'var(--c-deficit)',
                fontSize: 'var(--fs-sm)',
                margin: 'var(--sp-3) 0 0',
              }}
            >
              That password was not right.
            </p>
          ) : null}

          <button
            type="submit"
            className="ui-btn ui-btn--primary"
            style={{ width: '100%', marginTop: 'var(--sp-5)' }}
          >
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}
