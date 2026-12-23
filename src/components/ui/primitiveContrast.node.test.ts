// The primitives have to be legible, in both themes, and this is the only way
// to hold it.
//
// WHY A TEST AND NOT A REVIEW NOTE. jsdom loads no stylesheet, so no component
// test in this repo can see a colour. saveStatusContrast.test.ts makes this
// argument for one pill in the nav and has caught five real failures doing it;
// this is the same bargain for the Button, Field, Tag, Banner and Meter the
// Stripi port introduces. A contrast regression is invisible to the whole
// suite, invisible in a screenshot to anyone with normal vision, and obvious
// only to the person it excludes.
//
// IT READS THE SHEETS AS TEXT, which means it can be broken by MOVING a rule as
// well as by changing one. That is deliberate and it is the same contract
// saveStatusContrast.test.ts has: `ruleBody` throws `no rule for ${selector}`
// rather than silently passing, so a rename is a failure with the old name
// printed in it. THE SELECTOR STRINGS BELOW ARE PART OF THE TEST. Where a rule
// has a selector LIST, the string here is the LAST member, because that is the
// one followed by `{`.
//
// WHAT IT DOES NOT CLAIM. It composites a foreground over one named backdrop.
// It cannot see a gradient, it cannot see what a given page actually puts
// behind a control, and it says nothing about whether the screen is readable —
// DESIGN.md's ninth rule is that a contrast gate catches one class of error
// completely and is silent on the class that makes a design unusable. Look at
// the page. Then scroll it.
//
// THE DISABLED STATES ARE HELD TO 4.5 AND WCAG DOES NOT ASK THAT. 1.4.3 exempts
// a disabled control outright, which means no gate anywhere will ever look at
// one — which is exactly why the previous `opacity: 0.5` survived two palettes.
// The drawn disabled skin measures 4.80 light / 5.62 dark, so holding the line
// at 4.5 costs nothing today and turns "nobody will check this" into "the suite
// checks this".
//
// IT ALSO HOLDS THE FAINT-INK READ TEXT ON CAPACITY AND CONTRACT, at the foot of
// the file: the footnote, the caption, the Work Order sub-line and credit note
// and the overridden Value cell. They are sheet rules and not primitives, but
// this is the file that already owns the rule-by-selector machinery and the
// `check` helper, and a second copy of either is the drift cssColor.ts exists to
// prevent.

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

const UI = readFileSync(new URL('./ui.css', import.meta.url), 'utf8');
const APP = readFileSync(new URL('../../styles/app.css', import.meta.url), 'utf8');
const RECIPES = readFileSync(new URL('../../styles/recipes.css', import.meta.url), 'utf8');
const SHELL = readFileSync(new URL('../AppShell.css', import.meta.url), 'utf8');
const CAPACITY = readFileSync(
  new URL('../../features/team/roster/capacity.css', import.meta.url),
  'utf8',
);
const FUNDING = readFileSync(
  new URL('../../features/contract/fundingLedger.css', import.meta.url),
  'utf8',
);
const WORK_ORDERS = readFileSync(
  new URL('../../features/contract/workOrderLedger.css', import.meta.url),
  'utf8',
);

const THEMES = ['light', 'dark'] as const;

/** Stable spelling of a resolved colour, for equality assertions. */
function hex(rgb: Rgb): string {
  return rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
}

/** A declaration that must exist. `declarationIn` returns null when it does not. */
function must(css: string, selector: string, prop: string): string {
  const value = declarationIn(css, selector, prop);
  if (value === null) throw new Error(`${selector} declares no ${prop}`);
  return value;
}

/** The card a control normally sits on, and the page behind the card. */
const surface = (theme: Theme): Rgb => resolveColor('var(--c-surface)', theme, [255, 255, 255]);
const page = (theme: Theme): Rgb => resolveColor('var(--c-bg)', theme, [255, 255, 255]);

/**
 * `fg` over `bg`, both resolved in `theme`, with `backdrop` behind anything
 * translucent. Returns the ratio; the caller owns the threshold, because text
 * owes 4.5 and a boundary owes 3 and conflating them is how `--fill-warn` came
 * to be a yellow that could never have met the number its own comment claimed.
 */
function ratio(fg: string, bg: string, theme: Theme, backdrop = surface(theme)): number {
  const ground = resolveColor(bg, theme, backdrop);
  return contrast(resolveColor(fg, theme, ground), ground);
}

/** Collects failures so one run names every bad pair, not just the first. */
function check(
  out: string[],
  label: string,
  fg: string,
  bg: string,
  theme: Theme,
  floor: number,
  backdrop?: Rgb,
): void {
  const r = ratio(fg, bg, theme, backdrop);
  if (r < floor) out.push(`${label}: ${r.toFixed(2)}:1 (needs ${floor})`);
}

describe('Button: four registers, and the label reads on every ground', () => {
  // [state, selector, the prop that carries the ground]. The label comes from
  // the register's own rule, because a :hover rule does not restate `color`.
  const PRIMARY: Array<[string, string]> = [
    ['rest', '.ui-btn--primary'],
    ['hover', `.ui-btn--primary:hover:not(:disabled, [aria-disabled='true'])`],
    ['active', `.ui-btn--primary:active:not(:disabled, [aria-disabled='true'])`],
  ];

  it.each(THEMES)('the primary pill carries its label in %s', (theme) => {
    const label = must(UI, '.ui-btn--primary', 'color');
    const failures: string[] = [];
    for (const [state, selector] of PRIMARY) {
      check(failures, `primary ${state}`, label, must(UI, selector, 'background'), theme, 4.5);
    }
    expect(failures).toEqual([]);
  });

  it.each(THEMES)('the primary pill is findable against the page in %s', (theme) => {
    // WCAG 1.4.11: the visual boundary that identifies a control owes 3:1. A
    // filled button's boundary IS its fill, and this one is also the only
    // filled pill the direction allows per band — if it does not separate from
    // the page there is nothing else saying a control is there.
    expect(
      ratio(must(UI, '.ui-btn--primary', 'background'), 'var(--c-bg)', theme),
    ).toBeGreaterThanOrEqual(3);
  });

  it.each(THEMES)('hover and active are not the resting state in %s', (theme) => {
    // THE COLLISION THIS EXISTS FOR IS REAL AND WAS MEASURED HERE. The board's
    // pending skin is --primary-subdued, a FROZEN ladder rung, which in dark is
    // byte-identical to --c-accent-hover — a pending button and a hovered one
    // would have been the same button. Same shape as the collision stripi.css
    // records between dark's own rest and hover. So every pair of grounds this
    // button can wear has to be distinguishable, and "distinguishable" is a
    // number rather than an opinion.
    const rest = resolveColor(must(UI, '.ui-btn--primary', 'background'), theme, surface(theme));
    const hover = resolveColor(
      must(UI, `.ui-btn--primary:hover:not(:disabled, [aria-disabled='true'])`, 'background'),
      theme,
      surface(theme),
    );
    const active = resolveColor(
      must(UI, `.ui-btn--primary:active:not(:disabled, [aria-disabled='true'])`, 'background'),
      theme,
      surface(theme),
    );
    expect(hex(hover), 'hover is the resting ground').not.toBe(hex(rest));
    // Active is allowed to EQUAL rest and is not allowed to equal hover: in
    // dark the ladder has no rung past hover that carries the inverted label
    // (tokens.css has the 3.99 that killed the candidate), so press settles
    // back to rest. What it may never do is be indistinguishable from the
    // state it is pressed FROM.
    expect(hex(active), 'active is the hover ground').not.toBe(hex(hover));
  });

  it.each(THEMES)('secondary, ghost and destructive read on their grounds in %s', (theme) => {
    const failures: string[] = [];
    check(
      failures,
      'secondary',
      must(UI, '.ui-btn--secondary', 'color'),
      must(UI, '.ui-btn--secondary', 'background'),
      theme,
      4.5,
    );
    // A ghost has no ground of its own, so the ground is whatever it sits on.
    // Both are checked: a card and the page.
    check(
      failures,
      'ghost on card',
      must(UI, '.ui-btn--ghost', 'color'),
      'var(--c-surface)',
      theme,
      4.5,
    );
    check(
      failures,
      'ghost on page',
      must(UI, '.ui-btn--ghost', 'color'),
      'var(--c-bg)',
      theme,
      4.5,
    );
    check(
      failures,
      'destructive label',
      must(UI, '.ui-btn--destructive', 'color'),
      must(UI, '.ui-btn--destructive', 'background'),
      theme,
      4.5,
    );
    check(
      failures,
      'destructive hover',
      must(UI, '.ui-btn--destructive', 'color'),
      must(UI, `.ui-btn--destructive:hover:not(:disabled, [aria-disabled='true'])`, 'background'),
      theme,
      4.5,
    );
    // The keyline is what makes it a destructive button rather than a red word.
    // Non-text, so 3:1.
    check(
      failures,
      'destructive keyline',
      must(UI, '.ui-btn--destructive', 'border-color'),
      must(UI, '.ui-btn--destructive', 'background'),
      theme,
      3,
    );
    expect(failures).toEqual([]);
  });

  it.each(THEMES)('the DESTRUCTIVE register is outlined and never filled in %s', (theme) => {
    // THE DECISION, PINNED. DESIGN.md records that the marketing palette has no
    // destructive colour and that overloading the shortfall red is a choice to
    // take on purpose. It was taken: borrow --c-deficit, stay OUTLINED. A
    // filled red button and a filled indigo button are the same object at a
    // glance, and the one control that must never be the thing your eye lands
    // on and your hand follows is the one that descopes a project.
    // This button used to be `background: var(--c-deficit)`.
    const ground = resolveColor(
      must(UI, '.ui-btn--destructive', 'background'),
      theme,
      surface(theme),
    );
    expect(hex(ground), 'the destructive button has acquired a fill').toBe(hex(surface(theme)));
  });

  it.each(THEMES)('the disabled skin is drawn and legible in %s', (theme) => {
    // The LAST selector in the rule's list -- see the header.
    const sel = ".ui-btn[aria-disabled='true']:not(.is-loading)";
    const failures: string[] = [];
    check(
      failures,
      'disabled label',
      must(UI, sel, 'color'),
      must(UI, sel, 'background'),
      theme,
      4.5,
    );
    // THE KEYLINE IS THE ONE THIS CAUGHT. It was --c-border and measured
    // 1.17:1 against the button's own ground — and since --c-surface-2 and
    // --c-bg are one value in this palette, a disabled button laid on the page
    // had no visible shape at all, only grey words. 1.4.11 exempts an inactive
    // control, so nothing else would ever have asked; 3:1 is held here because
    // a reader has to be able to tell a button they may not press from a
    // label, and that is not a number the standard has.
    check(
      failures,
      'disabled keyline',
      must(UI, sel, 'border-color'),
      must(UI, sel, 'background'),
      theme,
      3,
    );
    // A disabled button on the PAGE is the case that failed; the card is the
    // easy one. Both, so the fix cannot be undone by moving the control.
    check(
      failures,
      'disabled keyline on page',
      must(UI, sel, 'border-color'),
      'var(--c-bg)',
      theme,
      3,
    );
    expect(failures).toEqual([]);
  });

  it('disabled is not opacity, in either theme', () => {
    // `opacity: 0.5` is the state nothing checks: WCAG exempts it, so no gate
    // ever looks, and the result over six different grounds is six different
    // greys nobody has seen. The assertion is that the rule names tokens.
    const sel = ".ui-btn[aria-disabled='true']:not(.is-loading)";
    expect(declarationIn(UI, sel, 'opacity')).toBeNull();
    expect(must(UI, sel, 'background')).toContain('var(--');
  });
});

describe('Field: the boundary that identifies a control', () => {
  it('uses the control-boundary token and not the row rule', () => {
    // WCAG 1.4.11 asks 3:1 of the visual boundary that identifies a control.
    // Every text-like control in this app drew itself in --c-border, which is
    // the ROW RULE and measures 1.23. The two tokens exist to be different.
    for (const [selector, prop] of [
      ['.ui-field', 'border'],
      ['.ui-select', 'border'],
    ] as const) {
      expect(must(UI, selector, prop), `${selector} is not on the control boundary`).toContain(
        '--c-border-strong',
      );
    }
  });

  it.each(THEMES)('the boundary clears 3:1 on every ground a field sits on in %s', (theme) => {
    const failures: string[] = [];
    for (const ground of ['var(--c-surface)', 'var(--c-bg)', 'var(--c-surface-2)']) {
      check(failures, `boundary on ${ground}`, 'var(--c-border-strong)', ground, theme, 3);
    }
    expect(failures).toEqual([]);
  });

  it.each(THEMES)('the error state reads as both a boundary and a message in %s', (theme) => {
    const failures: string[] = [];
    // The boundary is non-text and owes 3; the message is text and owes 4.5.
    check(
      failures,
      'error boundary',
      must(UI, '.ui-field--error', 'border-color'),
      'var(--c-surface)',
      theme,
      3,
    );
    check(
      failures,
      'error message',
      must(UI, '.ui-field-help--error', 'color'),
      'var(--c-surface)',
      theme,
      4.5,
    );
    // The steady help line is text too, and it is the one most likely to be
    // set in the faintest ink available.
    check(failures, 'help', must(UI, '.ui-field-help', 'color'), 'var(--c-surface)', theme, 4.5);
    check(failures, 'label', must(UI, '.ui-field-label', 'color'), 'var(--c-surface)', theme, 4.5);
    expect(failures).toEqual([]);
  });

  it.each(THEMES)('the disabled field is drawn, not faded, in %s', (theme) => {
    const failures: string[] = [];
    check(
      failures,
      'disabled value',
      must(UI, '.ui-field--disabled', 'color'),
      must(UI, '.ui-field--disabled', 'background'),
      theme,
      4.5,
    );
    expect(failures).toEqual([]);
    expect(declarationIn(UI, '.ui-select:disabled', 'opacity')).toBeNull();
  });
});

describe('Tag: four registers', () => {
  it.each(THEMES)('every register carries its label in %s', (theme) => {
    const failures: string[] = [];
    check(
      failures,
      'neutral',
      must(APP, '.chip', 'color'),
      must(APP, '.chip', 'background'),
      theme,
      4.5,
    );
    check(
      failures,
      'info',
      must(APP, '.chip--contracted', 'color'),
      must(APP, '.chip--contracted', 'background'),
      theme,
      4.5,
    );
    check(
      failures,
      'quiet',
      must(APP, '.chip--quiet', 'color'),
      must(APP, '.chip--quiet', 'background'),
      theme,
      4.5,
    );
    check(
      failures,
      'negative',
      must(APP, '.chip--negative', 'color'),
      must(APP, '.chip--negative', 'background'),
      theme,
      4.5,
    );
    expect(failures).toEqual([]);
  });

  it.each(THEMES)('an outlined register has an outline you can see in %s', (theme) => {
    // The board's own `.tag--quiet` measured 1.23:1 and read as "bare uppercase
    // text jammed against a project name". An outline carrying the whole shape
    // of the component is a boundary and owes 3:1.
    const failures: string[] = [];
    for (const register of ['.chip--quiet', '.chip--negative']) {
      check(
        failures,
        `${register} outline`,
        must(APP, register, 'border-color'),
        must(APP, register, 'background'),
        theme,
        3,
      );
    }
    expect(failures).toEqual([]);
  });
});

describe('Banner: four types, three of them Stripe’s', () => {
  const RULES: Array<[string, string, string]> = [
    // [type, the selector carrying the rule, the selector carrying the title]
    ['default', '.ui-banner', '.ui-banner__title'],
    ['caution', '.ui-banner--caution', '.ui-banner--caution .ui-banner__title'],
    ['critical', '.ui-banner--critical', '.ui-banner--critical .ui-banner__title'],
    ['success', '.ui-banner--success', '.ui-banner--success .ui-banner__title'],
  ];

  it.each(THEMES)('each rule and title reads on the card in %s', (theme) => {
    const failures: string[] = [];
    for (const [type, ruleSel, titleSel] of RULES) {
      const rule =
        type === 'default'
          ? must(UI, ruleSel, 'border-left').split(/\s+/).slice(2).join(' ')
          : must(UI, ruleSel, 'border-left-color');
      // A 3px rule is a non-text graphic: 3:1. The title is text: 4.5.
      check(failures, `${type} rule`, rule, 'var(--c-surface)', theme, 3);
      check(failures, `${type} title`, must(UI, titleSel, 'color'), 'var(--c-surface)', theme, 4.5);
    }
    expect(failures).toEqual([]);
  });

  it('has no tinted ground, in any register', () => {
    // THE RESTRAINT IS THE COMPONENT. Stripe Apps' Banner is a keyline card
    // with a semantic rule on its leading edge and no fill at all; a product
    // that shouts six times on one screen has taught you to stop reading it.
    // Every register below must therefore inherit the card, not tint it.
    expect(must(UI, '.ui-banner', 'background')).toBe('var(--c-surface)');
    for (const register of ['.ui-banner--caution', '.ui-banner--critical', '.ui-banner--success']) {
      expect(declarationIn(UI, register, 'background'), `${register} has grown a fill`).toBeNull();
    }
  });
});

describe('Meter: a fill you can see against its own track', () => {
  it.each(THEMES)('every register clears 3:1 against the track in %s', (theme) => {
    // A bar is the FILL side of the text/fill split: a non-text graphic owing
    // 3:1, not 4.5. This app has no --fill-* set, so the registers take the
    // text inks and the test is what proves that simplification survives.
    const track = must(RECIPES, '.meter', 'background');
    const failures: string[] = [];
    check(failures, 'neutral', must(RECIPES, '.meter__seg', 'background'), track, theme, 3);
    for (const register of ['deficit', 'surplus', 'warn', 'brand']) {
      check(
        failures,
        register,
        must(RECIPES, `.meter.meter--${register} > .meter__seg`, 'background'),
        track,
        theme,
        3,
      );
    }
    expect(failures).toEqual([]);
  });
});

describe('The top nav', () => {
  it.each(THEMES)('a section link is legible resting and marked when current in %s', (theme) => {
    // The nav is a `.panel`, so its ground is --c-surface — the same correction
    // saveStatusContrast.test.ts makes for the pill that sits two elements away.
    const failures: string[] = [];
    check(failures, 'link', must(SHELL, '.topnav__link', 'color'), 'var(--c-surface)', theme, 4.5);
    check(
      failures,
      'current link',
      must(SHELL, '.topnav__link[aria-current]', 'color'),
      'var(--c-surface)',
      theme,
      4.5,
    );
    check(
      failures,
      'wordmark',
      must(SHELL, '.topnav__brand b', 'color'),
      'var(--c-surface)',
      theme,
      4.5,
    );
    check(
      failures,
      'icon tools (theme, admin, sign out)',
      must(SHELL, '.topnav__icon', 'color'),
      'var(--c-surface)',
      theme,
      4.5,
    );
    expect(failures).toEqual([]);
  });

  it('marks the current section with an attribute, not only a colour', () => {
    // Colour is never the only channel. `aria-current` is what the rule selects
    // on, which means the machine-readable mark and the visible one cannot
    // drift apart -- there is only one of them.
    expect(() => must(SHELL, '.topnav__link[aria-current]', 'color')).not.toThrow();
  });
});

describe('Capacity and Contract: read text set in faint ink', () => {
  // THE CONVENTION IS NOT "FAINT IS DECORATION" HERE, AND IT IS NOT BROKEN.
  // --c-text-faint is a TEXT step (tokens.css): it was darkened to clear 4.5 on
  // both grounds, and it measures 5.08 / 4.80 in light and 5.34 / 5.62 in dark.
  // Only the Roadmap sheet holds the stricter line (roadmapLabelContrast.test.ts).
  // So these elements stay in faint and the NUMBER is what is pinned: a token
  // edit that dropped faint under 4.5 would otherwise be green everywhere and
  // wrong on five lines a reader has to read at 12px, which is not large text.
  //
  // THREE GROUNDS, because two of the five sit somewhere different: the funding
  // caption is on the page (--c-bg), the rail footnote and the table cells are on
  // a card (--c-surface), and --c-surface-2 is the harder ground in light and the
  // easier one in dark (tokens.css). Naming all three means no theme has an
  // unmeasured binding pair.
  const READ_TEXT: Array<[string, string, string]> = [
    // [what it is, the sheet, the selector]
    ['skill rail footnote', CAPACITY, '.cap-skills__foot'],
    ['funding caption', FUNDING, '.ct-fund__cap'],
    ['Work Order term', WORK_ORDERS, '.ct-wo__sub'],
    ['Work Order credit note', WORK_ORDERS, '.ct-wo__note'],
    ['overridden Value cell', WORK_ORDERS, '.ct-led td.ct-wo__val.is-muted'],
  ];
  const GROUNDS = ['var(--c-bg)', 'var(--c-surface)', 'var(--c-surface-2)'];

  it.each(THEMES)('each reads at 4.5:1 on the page, a card and the soft band in %s', (theme) => {
    const failures: string[] = [];
    for (const [what, css, selector] of READ_TEXT) {
      for (const ground of GROUNDS) {
        check(failures, `${what} on ${ground}`, must(css, selector, 'color'), ground, theme, 4.5);
      }
    }
    expect(failures).toEqual([]);
  });

  it('takes every one of them from a token, so none is frozen to one theme', () => {
    for (const [what, css, selector] of READ_TEXT) {
      expect(must(css, selector, 'color'), `${what} is a literal`).toMatch(/^var\(--c-text/);
    }
  });

  it.each(THEMES)('the overridden Value cell is still quieter than a live one in %s', (theme) => {
    // THE FAINT INK IS THE WHOLE MARK (workOrderLedger.css). A live Value cell
    // inherits --c-text, so if this cell were ever moved to a token that
    // resolves to the same colour the "this row's money is the typed one" cue
    // would vanish while every ratio above stayed green.
    const live = resolveColor('var(--c-text)', theme, surface(theme));
    const quiet = resolveColor(
      must(WORK_ORDERS, '.ct-led td.ct-wo__val.is-muted', 'color'),
      theme,
      surface(theme),
    );
    expect(hex(quiet), 'the overridden cell is drawn like a live one').not.toBe(hex(live));
  });

  it('keeps the archive toggle on the shared focus ring and not a hand-rolled outline', () => {
    // The ring is `.focus-ring` on the element (recipes.css). A second copy of
    // `outline: 2px solid var(--c-accent)` in this sheet is the drift the shared
    // class exists to prevent. No render test covers this table and jsdom could
    // not see an outline anyway, so the component source is read as text, the
    // same contract this file already has with the sheets.
    expect(WORK_ORDERS.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/focus-visible/);
    const tsx = readFileSync(
      new URL('../../features/contract/WorkOrderLedger.tsx', import.meta.url),
      'utf8',
    );
    expect(tsx).toMatch(/className="ct-wo__toggle focus-ring"/);
  });
});

describe('the test is reading the sheets it thinks it is reading', () => {
  it('resolves the two themes to different palettes', () => {
    // The guard against a green run for the wrong reason: if `tokensFor`
    // silently returned the light block for both, every assertion above would
    // pass while checking half of what it claims.
    expect(tokensFor('light').get('--c-surface')).not.toBe(tokensFor('dark').get('--c-surface'));
    expect(surface('light')).not.toEqual(surface('dark'));
    expect(page('light')).not.toEqual(page('dark'));
  });

  it('throws by name when a selector it depends on moves', () => {
    expect(() => must(UI, '.ui-btn--nonexistent', 'color')).toThrow(/no rule for/);
  });
});
