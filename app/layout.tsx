// The document, and the boot sequence.
//
// WHAT THIS REPLACES. src/main.tsx used to `await bootstrapPersistence()` -- a
// GET /api/state with a 4s timeout -- BEFORE calling createRoot().render(). No
// spinner, no skeleton: a slow store was a blank white page for up to four
// seconds, and a store that answered anything unexpected silently switched the
// tab to per-browser localStorage and said nothing at all. On a shared
// deployment that is two people editing divergent copies for an afternoon.
//
// Now the snapshot is read on the server, in this request, and handed to the
// client as props. There is no boot fetch. `<Suspense>` means the document and
// the chrome flush immediately and the app arrives when the store answers, so a
// slow database is a visible "loading" rather than a white screen. And when the
// store cannot be read at all, boot-gate.tsx renders an error INSTEAD of the app
// -- there is no longer a fallback that keeps typing into a copy.
//
// `force-dynamic` because the store is the source of truth for a shared editor:
// no request's answer may be reused for another's.

import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { BootGate } from './boot-gate';
import { BootPending } from '@/components/Boot';
import { ThemeScript } from './theme-script';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Unified Foundry — Resource & Contract Cockpit',
  description:
    'Reconcile team capacity, project demand, and Work-Order contract value for the Unified Foundry engagement — quarter by quarter.',
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%235B5BD6'/%3E%3Ccircle cx='21' cy='11' r='6' fill='%2312A594'/%3E%3C/svg%3E",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#5B5BD6' },
    { media: '(prefers-color-scheme: dark)', color: '#0F1016' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <ThemeScript />
        <Suspense fallback={<BootPending />}>
          <BootGate>{children}</BootGate>
        </Suspense>
      </body>
    </html>
  );
}
