// The `@/*` -> `src/*` alias, in ONE place.
//
// Three consumers need it and none of them can see the others' config:
// vite.config.ts (app + Vitest projects), scripts/oracle-live.mjs and
// scripts/gen-seed.mjs (both spin up their own `configFile: false` Vite server
// to load TypeScript modules). tsconfig.json's `paths` mirrors it for tsc.
//
// Kept as .mjs so plain Node scripts can import it without a build step.

import { fileURLToPath } from 'node:url';

/** Vite `resolve` config. Spread it, don't mutate it. */
export const resolveAlias = {
  alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
};
