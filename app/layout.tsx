// The document. Just the document.
//
// WHAT THIS REPLACES. src/main.tsx used to `await bootstrapPersistence()` -- a
// GET /api/state with a 4s timeout -- BEFORE calling createRoot().render(). No
// spinner, no skeleton: a slow store was a blank white page for up to four
// seconds, and a store that answered anything unexpected silently switched the
// tab to per-browser localStorage and said nothing at all. On a shared
// deployment that is two people editing divergent copies for an afternoon.
//
// The snapshot is now read on the server, in the request, and handed to the
// client as props -- but NOT HERE ANY MORE. That read moved down one level, to
// app/(cockpit)/layout.tsx, when Phase 3 added a login page, and the reason
// outlived the page: `/login` is gone (Phase 6 moved sign-in to Auth0 Universal
// Login on another origin), but this layout still wraps EVERY route, including
// the ones that must render when the database does not answer -- `/denied`,
// `/no-access` and `/admin`. A refusal page that cannot render until the
// database answers is unreachable on precisely the deployment where you need to
// read it. The route group is that boundary; its layout carries the argument in
// full.
//
// WHAT IS LEFT HERE is the three things every route shares: the document, the
// one stylesheet, and the pre-paint theme script.
//
// `force-dynamic` because `headers()` below is a request-time read and every
// response carries a fresh CSP nonce. A cached document would serve one
// request's nonce to another's browser, which blocks every script on the page --
// the failure is loud, and this is what stops it happening at all.

import { headers } from 'next/headers';
import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { ThemeScript } from './theme-script';
import { fontVariables } from './fonts';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  // One title per view. Every route used to share this string, so a tab strip,
  // the history menu and a screen reader's page-change announcement all read
  // the same words for six different pages. A route exports `metadata.title`
  // as just its own name and the template adds the app; `default` is what a
  // route that sets none still gets.
  title: {
    template: '%s · Unified Foundry',
    default: 'Unified Foundry — Resource & Contract Cockpit',
  },
  description:
    'Reconcile team capacity, project demand, and Work-Order contract value for the Unified Foundry engagement — quarter by quarter.',
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%235B5BD6'/%3E%3Ccircle cx='21' cy='11' r='6' fill='%2312A594'/%3E%3C/svg%3E",
  },
  // The header half of this is on every response (server/auth/gate.ts) and there
  // is a robots.txt disallow beside it. Three mechanisms, because they fail
  // differently -- and because this deployment holds client contract values, so
  // the cost of one of them not being read is not "poor SEO".
  robots: { index: false, follow: false },
};

// colorScheme emits <meta name="color-scheme" content="light dark">, which lets
// the browser paint the canvas, scrollbars and form controls in the right scheme
// before any stylesheet arrives. The two theme colours are tokens.css's
// --c-accent (#533afd) and the dark --c-bg (#0b0c23).
export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#533afd' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0c23' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // THE CSP NONCE, and the reason this layout is async.
  //
  // server/auth/gate.ts mints one nonce per request, puts it in the
  // `Content-Security-Policy` it sets on the RESPONSE, and repeats it on the
  // REQUEST as `x-nonce`. Next reads the request's CSP header itself and
  // attaches the nonce to the framework's own scripts
  // (`getScriptNonceFromHeader`); `x-nonce` is how the one inline script THIS
  // repo wrote gets it too.
  //
  // `?? undefined` rather than a fallback nonce, deliberately. If the header is
  // missing, the theme script renders WITHOUT a nonce and the CSP blocks it --
  // at which point tokens.css's `prefers-color-scheme` block is what sets the
  // palette, correctly (it had drifted; fixed in 95125f1). So the failure
  // degrades to "the OS preference wins and the saved preference is applied a
  // frame later" rather than to an unstyled page. Inventing a nonce here would
  // be worse: it would not match the policy, so the script would be blocked
  // anyway, and the mismatch would be invisible.
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  // suppressHydrationWarning: ThemeScript writes data-theme onto <html> before
  // React sees the document, which is the entire point of it running pre-paint.
  //
  // data-scroll-behavior: app.css sets `html { scroll-behavior: smooth }`, which
  // was free advice under the HashRouter because nothing ever navigated. These
  // are real navigations, and Next 16 stopped overriding that by default — so
  // without this attribute every route change ANIMATES its scroll to the top,
  // which on a 2,500-line Demand view is a long, disorienting glide. The
  // attribute asks Next to do what it used to: swap to `auto` for the
  // transition, jump, and put smooth back for in-page anchors.
  //
  // className: ON <html> AND NOT <body>, because app/fonts.ts's two
  // `next/font` loaders define `--font-plex-sans` and `--font-plex-mono` on
  // whatever element carries this class, and src/styles/tokens.css reads them
  // from `:root`. `:root` is <html>. On <body> the tokens would resolve to
  // their literal fallback and the whole swap would be silently inert.
  return (
    <html
      lang="en"
      className={fontVariables}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body>
        <ThemeScript nonce={nonce} />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
