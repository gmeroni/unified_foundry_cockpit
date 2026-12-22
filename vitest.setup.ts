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

// THE POPOVER API, which jsdom 29 implements only half of. Its UA stylesheet
// hides every `[popover]` that is not `:popover-open` (computed `display:
// none`), but it has no `showPopover` / `hidePopover` / `togglePopover`, and
// `:popover-open` never matches. jsdom 25 had neither half, so a popover was
// simply a visible div. Under 29 every `popover="manual"` UI -- QuarterPicker's
// grid, TlToasts, the Board selection bar, the Timelines tooltips and popups --
// stays hidden, and Testing Library (which reads computed `display`) cannot
// find it.
//
// So this supplies the missing half, rather than stripping the attribute or
// patching the stylesheet away: the components keep feature-detecting
// (`typeof el.showPopover === 'function'`, `el.matches(':popover-open')`) and
// take the same branch they take in a browser, and a popover that is never
// shown stays hidden, as it would be in one.
//
//   * The open state lives in a WeakSet. It is mirrored onto a
//     `data-vitest-popover-open` attribute only so a stylesheet can see it.
//   * `matches` / `closest` / `querySelector(All)` read `:popover-open` as that
//     attribute. jsdom's own matcher accepts the pseudo-class and answers
//     false, so leaving it would make every "is it open?" guard lie.
//   * The stylesheet rule is `!important` because jsdom's cascade ignores
//     origin: its UA rule (`[popover]:not(:popover-open)...`) out-specifies any
//     plain author rule, so `[popover][data-…]{display:block}` loses to it.
//     `revert` is not computed by jsdom (it comes back as the literal string).
//     No component stylesheet is loaded under Vitest, so `block` beats nothing.
//   * `showPopover` on an element without a valid `popover` attribute throws
//     NotSupportedError, as the spec says; on an open one it is a no-op, as
//     current browsers do.
//   * Not modelled: `beforetoggle` / `toggle` events (nothing in src/ listens),
//     light dismiss for `popover="auto"`, and `popovertarget` invokers.
//
// Installed only while jsdom lacks it, so the day jsdom ships the methods this
// steps aside rather than shadowing a real implementation.
type PopoverHost = {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};
type Proto = Record<string, unknown>;
const popoverGlobals = globalThis as {
  HTMLElement?: { prototype: Proto };
  Element?: { prototype: Proto };
  Document?: { prototype: Proto };
  DocumentFragment?: { prototype: Proto };
  DOMException?: new (message: string, name: string) => Error;
  document?: {
    createElement(tag: string): { textContent: string | null };
    head: { append(node: unknown): void };
  };
};
const htmlElementCtor = popoverGlobals.HTMLElement;
if (htmlElementCtor && typeof htmlElementCtor.prototype.showPopover !== 'function') {
  const OPEN_ATTR = 'data-vitest-popover-open';
  const open = new WeakSet<object>();
  const rewrite = (selector: unknown) =>
    typeof selector === 'string'
      ? selector.replaceAll(':popover-open', `[${OPEN_ATTR}]`)
      : selector;

  const assertPopover = (el: PopoverHost) => {
    const state = el.getAttribute('popover');
    if (state === null || !['', 'auto', 'manual', 'hint'].includes(state.toLowerCase())) {
      const Exc = popoverGlobals.DOMException ?? Error;
      throw new Exc(
        'Not supported on element that does not have valid popover attribute',
        'NotSupportedError',
      );
    }
  };
  const show = (el: PopoverHost) => {
    assertPopover(el);
    if (open.has(el)) return;
    open.add(el);
    el.setAttribute(OPEN_ATTR, '');
  };
  const hide = (el: PopoverHost) => {
    assertPopover(el);
    if (!open.has(el)) return;
    open.delete(el);
    el.removeAttribute(OPEN_ATTR);
  };

  Object.assign(htmlElementCtor.prototype, {
    showPopover(this: PopoverHost) {
      show(this);
    },
    hidePopover(this: PopoverHost) {
      hide(this);
    },
    togglePopover(this: PopoverHost, options?: boolean | { force?: boolean }) {
      const force = typeof options === 'boolean' ? options : options?.force;
      const next = force ?? !open.has(this);
      if (next) show(this);
      else hide(this);
      return open.has(this);
    },
  });

  for (const [ctor, methods] of [
    [popoverGlobals.Element, ['matches', 'closest', 'querySelector', 'querySelectorAll']],
    [popoverGlobals.Document, ['querySelector', 'querySelectorAll']],
    [popoverGlobals.DocumentFragment, ['querySelector', 'querySelectorAll']],
  ] as const) {
    if (!ctor) continue;
    for (const name of methods) {
      const original = ctor.prototype[name] as (this: unknown, selector: unknown) => unknown;
      ctor.prototype[name] = function patched(this: unknown, selector: unknown) {
        return original.call(this, rewrite(selector));
      };
    }
  }

  const doc = popoverGlobals.document;
  if (doc) {
    const sheet = doc.createElement('style');
    sheet.textContent = `[popover][${OPEN_ATTR}] { display: block !important; }`;
    doc.head.append(sheet);
  }
}
