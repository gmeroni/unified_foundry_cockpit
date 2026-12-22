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

// jsdom does not implement `scrollIntoView` — it is a layout operation and
// jsdom has no layout. Stubbed rather than guarded at the call site: the
// components that need it are keeping an `aria-activedescendant` highlight
// visible in a scrolling popover (src/components/QuarterPicker.tsx), and a
// `typeof el.scrollIntoView === 'function'` check in shipped code would be
// defensive about the test environment rather than about any browser.
// Reached through `globalThis` rather than the bare `Element`: this file is
// type-checked by tsconfig.node.json, which has no DOM lib, so `Element` is a
// type there and not a value.
const elementCtor = (
  globalThis as {
    Element?: { prototype: { scrollIntoView?: () => void } };
  }
).Element;
if (elementCtor && !elementCtor.prototype.scrollIntoView) {
  elementCtor.prototype.scrollIntoView = function scrollIntoView() {};
}

// POPOVERS STAY VISIBLE, as they were before jsdom 29. jsdom 29 ships the UA
// rule that hides `[popover]` until it is `:popover-open`, but not
// `showPopover()`, so nothing can ever open one: every top-layer menu, picker
// and toast (QuarterPicker, TlToasts, ToolPopover, …) became display:none and
// left the accessibility tree. The shipped code already treats a missing
// `showPopover` as "render in place" (`typeof el.showPopover === 'function'`),
// which is exactly how jsdom 25 ran it, so this puts that back. `!important`
// because the UA rule's `:not(:popover-open)` out-specifies a bare
// `[popover]`. Opening and light-dismiss in a real top layer are e2e's job.
const doc = (
  globalThis as {
    document?: {
      head: { append(node: unknown): void };
      createElement(tag: string): { textContent: string };
    };
  }
).document;
if (doc) {
  const sheet = doc.createElement('style');
  sheet.textContent = '[popover] { display: block !important; }';
  doc.head.append(sheet);
}
