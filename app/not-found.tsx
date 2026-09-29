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

import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="card" style={{ maxWidth: '38rem', margin: 'var(--sp-6) auto' }}>
      <p className="eyebrow">404</p>
      <h1 style={{ fontSize: 'var(--fs-xl)', margin: 'var(--sp-3) 0 var(--sp-4)' }}>
        No such view
      </h1>
      <p style={{ color: 'var(--c-text-muted)', margin: 0 }}>
        The cockpit has six: the overview, Team Capacity, Project Estimates, Roadmap, Contract &amp;
        SOW, and Data &amp; Settings.
      </p>
      <p style={{ marginBottom: 0, marginTop: 'var(--sp-5)' }}>
        <Link href="/">Back to the cockpit</Link>
      </p>
    </section>
  );
}
