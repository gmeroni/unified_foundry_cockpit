import type { NextConfig } from 'next';

// Next.js, kept deliberately small. Two entries, both about db/ being a Node
// module that reads files at runtime rather than a package that can be bundled.
//
// NOT here, and worth saying so: `experimental.cssChunking`. It defaults to
// `true`, which merges and re-orders stylesheets by inferring dependencies from
// import order — the setting that would decide this app's cascade. There is
// nothing for it to decide: app/globals.css is the only stylesheet any module
// imports, so the graph holds one CSS module and one chunk comes out of it. The
// order is stated in that file rather than configured here.
//
// NEVER add `images.remotePatterns` without a security review. On Vercel the
// image optimiser answers BEFORE the proxy gate runs, so a remote pattern would
// make it an unauthenticated fetcher of those hosts (server/auth/gate.ts).
const nextConfig: NextConfig = {
  // The e2e dev server's own build directory (playwright.config.ts sets it). The
  // default `.next/dev` is shared by every `next dev` and `next build` in this
  // checkout, and when a second one rewrites it under a running server Next
  // answers every HMR connect with `reloadPage` forever ("HMR hash mismatch"):
  // the browser reloads, reconnects, is told to reload again, and the e2e setup
  // never settles. A dedicated directory cannot be touched by anyone else.
  // Unset everywhere else, so dev, build and Vercel keep `.next`.
  ...(process.env.COCKPIT_DIST_DIR ? { distDir: process.env.COCKPIT_DIST_DIR } : {}),

  // No `X-Powered-By: Next.js` banner.
  poweredByHeader: false,

  // Next 16 blocks cross-origin requests to its own dev resources, and it counts
  // `127.0.0.1` as a different origin from `localhost`. This repo reaches the dev
  // server by both names — start-cockpit.cmd opens localhost, playwright.config.ts
  // and every scripted check use 127.0.0.1 — so without this the HMR socket is
  // refused and the browser console fills with WebSocket errors that have nothing
  // to do with the app. Dev only, and the loopback address is this machine.
  allowedDevOrigins: ['127.0.0.1'],

  // Neither driver survives bundling. PGlite ships a .wasm and resolves it
  // relative to its own package; Neon's serverless driver carries a WebSocket
  // shim that the bundler would rewrite. Both are server-only, so leaving them
  // in node_modules costs nothing and removes a whole class of failure.
  serverExternalPackages: ['@electric-sql/pglite', '@neondatabase/serverless'],

  // db/pg.ts reads schema.sql, seed.sql and migrations/*.sql from disk on the
  // first connection. File tracing follows imports, not readFileSync, so the SQL
  // has to be named or a deployment ships the code without the schema it needs.
  //
  // `/**` and not the docs' `/*`: the keys are picomatch globs over the route
  // path, and a single `*` does not cross a `/`, so `/*` would cover the five
  // pages and miss `/api/state` — the one route that certainly opens a database.
  outputFileTracingIncludes: { '/**': ['./db/**/*.sql'] },

  // Belt and braces on the same mechanism. `data/` holds real client projects
  // and real people's names, and the only thing keeping it out of the server
  // output is a `turbopackIgnore` comment inside an argument list in
  // server/state.ts. That comment is correct and verified — zero `data/` entries
  // across every route's trace — but it is a comment: a reflow or a refactor of
  // that ternary removes it silently, and the only symptom is a fatter
  // deployment. Said out loud here, where someone will look.
  outputFileTracingExcludes: { '/**': ['./data/**'] },
};

export default nextConfig;
