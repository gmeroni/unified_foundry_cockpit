/*
 * Types for design/contrast-probe.mjs, which is JavaScript on purpose.
 *
 * tsconfig.node.json compiles e2e/ with NO DOM lib, and its header argues for
 * that: a spec is a Node program that drives a browser, so `document` in a spec
 * should be a compile error. The probe is browser code. Writing it in
 * JavaScript and describing it here keeps both halves honest — e2e/contrast.spec.ts
 * gets a fully typed, Node-shaped module and still cannot name a DOM symbol.
 *
 * `allowJs` is off, so TypeScript never looks at the .mjs; this file is the
 * whole contract, and keeping it accurate is a manual job. It is small for that
 * reason.
 */
import type { Page } from '@playwright/test';

/** One text/ground pair that did not clear its requirement. */
export interface ContrastFail {
  /** The measured ratio, two decimals. */
  readonly got: number;
  /** 4.5, or 3 where WCAG's large-text exemption applies. */
  readonly need: number;
  /** Computed font-size in CSS pixels, rounded. */
  readonly size: number;
  /** Computed font-weight as a number. */
  readonly weight: number;
  /** The declared ink, as the browser serialises it. */
  readonly fg: string;
  /**
   * The ink that was actually MEASURED, when accumulated `opacity` made it
   * differ from the declaration; null otherwise.
   *
   * Without it a report can print a pair whose ratio is impossible —
   * `.contract-hero__cue` declares a near-black and carries `opacity: 0.65`.
   */
  readonly ink: string | null;
  /** The ground actually measured against: a resolved colour, or a sampled pixel. */
  readonly bg: string;
  /** The element's class attribute, truncated — enough to find it in a sheet. */
  readonly cls: string;
  /** The element's text, truncated — enough to find it on screen. */
  readonly text: string;
  /** True when the ground came from reading painted pixels rather than the cascade. */
  readonly onGradient: boolean;
}

export interface MeasureOptions {
  /**
   * A selector for subtrees WCAG 1.4.3 does not ask about, or null for none.
   *
   * An argument rather than a constant because Carbon's spelling of
   * screen-reader text is not this application's. The probe independently reads
   * the computed clip, which catches the technique without knowing a name.
   */
  readonly exempt?: string | null;
}

/** Carbon's screen-reader classes. The mockup gate's default. */
export const CARBON_EXEMPT: string;

/** Wait for fonts and for in-flight colour transitions to finish. */
export function settle(page: Page): Promise<void>;

export interface Measurement {
  /** Every failing pair, worst first. */
  readonly fails: ContrastFail[];
  /**
   * How many pairs were scored to produce that answer.
   *
   * A sweep cannot see its own screens. Floor this and a run that landed on six
   * copies of a login redirect fails with a reason instead of reporting a clean
   * bill of health.
   */
  readonly checked: number;
}

/**
 * Every failing pair on the page as it currently stands, worst first.
 *
 * Mutates the page: it tags pending elements with `data-cg` and injects a
 * stylesheet that makes their ink transparent, so the pixels behind the glyphs
 * can be photographed. Do not assert on appearance after calling it.
 */
export function measure(page: Page, options?: MeasureOptions): Promise<Measurement>;

/** One failing pair as one line: ratio, requirement, size, weight, both inks, text. */
export function formatFail(fail: ContrastFail): string;
