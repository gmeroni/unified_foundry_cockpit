// `<Route path="*" element={<Navigate to="/" replace />} />`, in App Router form.
//
// Not a redirect, though. The HashRouter had no way to answer 404 — every URL
// was the same document — so bouncing to the cockpit was the only option it had.
// A real path can say what happened, and silently swapping someone's mistyped or
// stale URL for a different page is how a broken bookmark stays broken.
//
// Rendered inside the ROOT layout only, so it arrives with the document, the
// stylesheet and the theme — and without the app chrome.
//
// It used to have the chrome, and losing it is a consequence of the
// `app/(cockpit)/` route group rather than a design change: an unmatched URL
// does not match a segment inside the group, so the group's layout — the one
// that reads the store — never runs. That is the better outcome. A mistyped URL
// is not a reason to open a database, and this page has nothing to say that
// needs one.

// NO SEMANTIC RULE ON THIS ONE, and that is the decision worth stating. A 404
// is the `default` register of design/mockups/07-states-stripi.html's four:
// something is true and you should know it. Nothing failed, nothing was
// refused, nothing was lost -- a URL does not name a page here. Giving it the
// critical rule would spend the one mark this direction reserves for "the
// thing you asked for did not happen" on a mistyped address, and a reader who
// has seen the red bar on a typo reads it as furniture the next time it means
// something.
//
// IT LISTS THE PAGES BY NAME rather than apologising, for the same reason the
// mockup's empty states name the filter: a page that only says "not found"
// turns a stale bookmark into a bug report. The list IS the answer to "then
// where is it". It names them as the nav does, workspace by workspace
// (src/components/topnav/workspaces.ts); each workspace has its own Settings,
// which is why that word appears twice.

import Link from 'next/link';
import { StatePage } from './state-page';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound({ landmark = true }: { landmark?: boolean } = {}) {
  return (
    <StatePage landmark={landmark}>
      <section className="card state-panel">
        <p className="eyebrow state-panel__kind">404</p>
        <h1 className="state-panel__h">No such view</h1>
        <p className="state-panel__p">
          There are two workspaces. Financials has Team, Project Estimates, Roadmap, Contract &amp;
          WOs and Settings; Planning has Delivery Monitor, Project Planning and Settings.
        </p>
        <div className="state-panel__cta">
          <Link className="ui-btn ui-btn--sm ui-btn--primary" href="/">
            Back to the cockpit
          </Link>
        </div>
      </section>
    </StatePage>
  );
}
