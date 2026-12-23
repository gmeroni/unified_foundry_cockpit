// The save indicator's text has to be legible, and this is the only way to hold
// it.
//
// WHY A TEST AND NOT A REVIEW NOTE. jsdom loads no stylesheet, so no component
// test in this repo can see a colour — Announcer.test.tsx says the same thing
// about `.sr-live` and stops there. A contrast regression is therefore invisible
// to the whole suite, invisible in a screenshot to anyone with normal vision,
// and obvious only to the user it excludes. So the CSS is parsed and the numbers
// are computed, which is the same bargain scripts/css-parity.mjs already makes
// for this project: a checker nobody has watched fail is indistinguishable from
// `exit 0`.
//
// WHAT IT CAUGHT. The first version of .savestate drove every state from one
// tone plus a tint percentage: `color-mix(in srgb, tone 15%, surface)` as the
// background with the solid tone as the text. That lands LIGHTER than the
// `-weak` companion the palette was built against, and five of the six states
// came out under 4.5:1 in the light theme — `saved`, the one on screen for
// hours, at 3.15:1. Each state now uses the pairing tokens.css documents in as
// many words ("SOLID INK, 4.5:1 on their own -weak chip bg").
//
// WCAG 1.4.3 AA IS 4.5:1 HERE, not 3:1: .savestate is --fs-xs at weight 600,
// which is 11px bold, and the large-text exemption starts at 18.66px bold. The
// leading dot is exempt as decoration -- it is aria-hidden and carries nothing
// the label does not -- so only the text is asserted.
//
// ------------------------------------------------------------------------
// WHAT THE STRIPI PORT CHANGED HERE, AND WHY NEITHER CHANGE IS A WEAKENING.
//
// 1. THE BACKDROP. This file used to composite `--glass-bg` over `--c-bg`,
//    because the nav was `.topnav.glass` and a translucent pill's real backdrop
//    is the page showing through it. The frost is deleted: the nav is
//    `.topnav.panel`, whose background is a flat `--c-surface`. So the backdrop
//    is `--c-surface`, stated once in `pillBackdrop` and used by every
//    assertion below exactly as before. This is the SAME correction the old
//    comment here was making in the other direction — getting the backdrop
//    wrong is how a contrast check passes and the screen still fails — applied
//    to a nav that is no longer see-through.
//
// 2. THE MACHINERY IS THE SHARED ONE. `@/test/cssColor.node` was LIFTED OUT OF THIS
//    FILE when the roadmap's bar label needed the same arithmetic, and this
//    file kept its own copies of `tokensFor`, `parseHex`, `over`, `luminance`,
//    `contrast` and a local `resolve`. Two copies of one intent is the drift
//    that file's own header exists to prevent, and the local copy had become
//    the weaker of the two: it understood `var()`, a hex and `transparent`, but
//    not `color-mix()`. The port makes four of the `-weak` tokens a
//    `color-mix()` over their own solid and their own surface — which is what
//    lets the light/dark asymmetry survive without a second set of numbers —
//    so the local resolver would have produced NaN at the first one. Importing
//    the shared resolver rather than teaching this copy the same trick is the
//    honest fix; every ratio below is computed on the same arithmetic as before
//    and none of the thresholds moved.
//
// The assertions themselves are untouched: five states, both themes, 4.5:1, and
// the three guards (the two token blocks differ, the two backdrops differ, and
// the pill really is 11px bold).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  contrast,
  declaration as declarationIn,
  resolveColor,
  tokensFor,
  type Rgb,
  type Theme,
} from '@/test/cssColor.node';

const SHELL = readFileSync(new URL('./AppShell.css', import.meta.url), 'utf8');

/** The declarations inside one rule of AppShell.css. Throws if there is none. */
const declaration = (selector: string, prop: string) => declarationIn(SHELL, selector, prop);

// --- the surface these pills actually sit on ---------------------------------

/**
 * The backdrop: the nav panel (`.topnav.panel`, styles/app.css) — NOT the page.
 *
 * The nav is opaque now, so the page behind it never reaches the eye. The two
 * happen to be the same white in light and the same navy in dark, so the
 * distinction costs nothing today; it will matter the first time the page
 * tints, which TOKENS-PORT already flags as a live possibility for the sake of
 * the exported card. Naming the surface the pill is actually drawn on is the
 * whole job of this function.
 */
function pillBackdrop(theme: Theme): Rgb {
  return resolveColor('var(--c-surface)', theme, [255, 255, 255]);
}

/** Every state selector in AppShell.css that sets an ink, and its own rule. */
const STATE_SELECTORS: Array<[state: string, selector: string]> = [
  ['saving', '.savestate--saving'],
  ['saved', '.savestate--saved'],
  ['conflict', '.savestate--conflict'],
  ['offline', '.savestate--offline'],
  // The three that share one rule; the selector list is how it is written.
  ['signed-out / error / conflict-stale', '.savestate--conflict-stale'],
];

describe('save indicator contrast', () => {
  it.each(['light', 'dark'] as const)('clears WCAG AA in the %s theme', (theme) => {
    const backdrop = pillBackdrop(theme);
    const failures: string[] = [];

    for (const [state, selector] of STATE_SELECTORS) {
      const ink = declaration(selector, '--savestate-ink');
      const fill = declaration(selector, '--savestate-fill');
      expect(ink, `${selector} sets no --savestate-ink`).not.toBeNull();
      expect(fill, `${selector} sets no --savestate-fill`).not.toBeNull();

      const ratio = contrast(
        resolveColor(ink!, theme, backdrop),
        resolveColor(fill!, theme, backdrop),
      );
      if (ratio < 4.5) failures.push(`${state}: ${ratio.toFixed(2)}:1 (needs 4.5)`);
    }

    expect(failures).toEqual([]);
  });

  it('reads the theme blocks it thinks it is reading', () => {
    // The guard against a green run for the wrong reason. If tokens.css is
    // restructured and `tokensFor` starts returning an empty map, `resolveColor`
    // throws -- but if it silently returned the LIGHT block for both themes the
    // test above would still pass while checking half of what it claims.
    expect(tokensFor('light').get('--c-surface')).not.toBe(tokensFor('dark').get('--c-surface'));
    expect(pillBackdrop('light')).not.toEqual(pillBackdrop('dark'));
  });

  it('is asserting against 11px bold, which is what the pill renders', () => {
    // If .savestate ever grows past 18.66px bold, the bar drops to 3:1 and the
    // numbers above become stricter than WCAG requires -- which is fine, but the
    // comment at the top of this file would be wrong, and this is the assertion
    // that notices.
    expect(declaration('.savestate', 'font-size')).toBe('var(--fs-xs)');
    expect(declaration('.savestate', 'font-weight')).toBe('600');
    // 0.6875rem is 11px at the default 16px root.
    expect(tokensFor('light').get('--fs-xs')).toBe('0.6875rem');
  });
});
