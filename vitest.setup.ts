// Setup for the jsdom project ONLY (vitest.config.ts loads it there).
//
// It was declared at the root for a long time, where a Vitest project does not
// inherit it, so none of it ran. That went unnoticed because nothing needed it
// until src/components/Boot.test.tsx — the first component test in the repo.

// `toBeInTheDocument`, `toHaveTextContent` and the rest, as Vitest matchers.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// UNMOUNT BETWEEN TESTS, explicitly rather than relying on the auto-cleanup
// Testing Library registers when it can see a global `afterEach`. That
// detection depends on `globals`, which is per-project here and therefore one
// config edit away from being wrong again — and the failure it produces is
// "Found multiple elements with the role alert", which reads like a bug in the
// component rather than a leak from the previous test.
afterEach(() => {
  cleanup();
});
