// PageHero — the marketing language, above the fold, exactly once on a page.
//
// Extracted from features/team/gap/CockpitHero.tsx, which was the first and for a
// while the only one. The reasoning below is that component's, carried rather
// than summarised, because losing it to a rewrite is how this repo lost one
// set of arguments already.
//
// TAKING THIS COMPONENT WILL BREAK YOUR ROUTE'S e2e LANDMARK. Read this
// before you wonder why a spec that touched nothing of yours went quiet.
//
// Four views have hit it, each discovering it alone. `e2e/fixtures.ts`'s
// LANDMARK map pins most routes with `getByRole('heading', { name: '…' })`,
// written when a page title was a constant. The moment your <h1> becomes a
// computed claim, no heading by that name exists and the landmark matches
// nothing — and `landmark()` matches with `exact: true`, so a name carrying a
// month range or a figure is no use either.
//
// The failure does not present as a failure. A landmark that never resolves
// ABORTS THE WHOLE SWEEP at that navigation, so a spec walking every route
// stops at the first broken one and reports a handful of failures from the
// routes it did reach. A pairs-counted tripwire catches a sweep that measures
// the wrong thing and is silent about one that never finishes: a single stale
// landmark hid 378 contrast pairs per theme for a day.
//
// So re-pin to something whose words are the product's vocabulary rather than
// its reading of the data — a section head, a panel title, a tablist. And do
// it in one place: `e2e/fixtures.ts` has no merge, so two agents editing it in
// the same hour means one landmark silently disappears.
//
// THE HEADLINE IS A PROP AND IT MUST STAY ONE. "September is short three
// skills" is a CLAIM ABOUT THE DATA, derived in the view's own model — which
// is also where the branch for a clean quarter lives. A hardcoded claim over a
// live grid is the single most dangerous thing this direction could ship,
// because it looks correct in every screenshot ever taken of it. This
// component therefore computes nothing and formats nothing: it takes finished
// sentences and finished figures and arranges them.
//
// TWO REGISTERS, AND THE DEFAULT IS COMPACT. DESIGN.md: full on a briefing
// surface, compact on a working one. The measurement is the roadmap's — a full
// hero put that screen's field at 963px, one scroll below this product's
// primary 1080-tall viewport. Four of the five screens that take a hero here
// are surfaces somebody opens forty times a day to change a number, so
// `register` defaults to 'compact' and a view has to ask for the other one.
//
// IT IS A CARD, NOT A FULL-BLEED BAND, AND THAT IS A DEVIATION FROM THE
// MOCKUP. The mockup's hero spans the viewport because the mockup has no app
// shell; this app has one container (`.shell__content`) that the floating top
// nav is width-matched to, and breaking out of it would put the hero's edge
// somewhere the nav's edge is not. A rounded mesh card inside the container
// keeps `wordmark.left === h1.left` — the rule DESIGN.md kept when the
// wrap-edge one stopped holding — which full bleed would break at every width.
//
// THE `scope` SLOT is the quarter switch (components/QuarterScope.tsx, ScopeSwitch
// .tsx). It is the FIRST thing in the eyebrow row, ahead of the sentence that
// names the scope, so the control that changes the scope is read with that
// sentence and sits at the wordmark's and the h1's x, instead of in the hero's far
// corner where a 3440 reader never finds it. The row is a wrapping flex line; a
// hero without a scope keeps the plain <p>. `scopeKey` is the morph: when it
// changes the figures and the headline remount under `.ui-enter` (a fade and a
// 6px rise) so a new quarter is SEEN arriving. It is undefined until the user
// first changes quarter, and that is what keeps the first paint still:
// `.ui-enter` plays on mount, so it is only ever applied once there is a key.
//
// ONE FILLED PILL. `primary` is it. A second one is two primaries, which is
// why `secondary` renders as a text link and cannot be talked into a button.

import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

/** The track tones `.meter` publishes; see styles/recipes.css. */
export type HeroMeterTone = 'deficit' | 'surplus' | 'warn' | 'brand';

export interface HeroFigureNote {
  text: ReactNode;
  /**
   * Set the line in the mono tabular face. For a note that is mostly figures
   * ("7 of 27 cells outside ±0.5"); leave it off for a note that is mostly
   * words ("12 people on the Q3.26 roster"). The split is per note and it is
   * not cosmetic — a column of figures that is not in the tabular face is the
   * one thing the type section of DESIGN.md is about.
   */
  numeric?: boolean;
}

export interface HeroFigure {
  /** React key. Use something stable, not the array index. */
  id: string;
  /** The caption above the number. */
  label: ReactNode;
  /** The number itself, already formatted. Pass '—' for "not stated". */
  value: ReactNode;
  /** 'FTE/mo', 'of 9', '€'. Rendered quiet and baseline-aligned beside it. */
  unit?: ReactNode;
  /** Zero or more lines under the figure. */
  notes?: HeroFigureNote[];
  /**
   * The inverse-surface tile. AT MOST ONE PER STRIP, and it is the first by
   * convention. Its ink is --c-on-brand, which is a token and not --c-text:
   * DESIGN.md rule 8, the identical declaration is the quietest mark on a
   * white page and forty shouting near-white pills on navy.
   */
  lead?: boolean;
  /** Colour the figure in the deficit ink. The SIGN is the other channel. */
  negative?: boolean;
  /** A proportion bar under the note. `pct` is 0..100 and is clamped. */
  meter?: { pct: number; tone?: HeroMeterTone };
}

export interface PageHeroAction {
  label: ReactNode;
  /** Renders a next/link. */
  href?: string;
  /**
   * Renders a <button> on its own, or fires on the way out when combined with
   * `href`.
   *
   * BOTH TOGETHER IS ALLOWED, and the constraint it replaces was costing real
   * sentences. This used to read "exactly one of href / onClick", which meant
   * a hero CTA could navigate or set state but not both — so the Roadmap,
   * whose actual sentence is "Price Q4.26", could not write it: Project
   * Estimates renders cards for the SELECTED quarter only, and a reader on
   * Q3.26 who clicked through would land on Q3.26's cards. A button that lies
   * about where it goes is worse than a vaguer label, so it shipped as "Price
   * the uncovered quarters" instead.
   *
   * Navigate-and-set-state is one user intent, not two, and the Roadmap's own
   * bar hit zones already express it with <Link> plus onClick. Keep the
   * handler synchronous and side-effect-only: it runs before navigation and
   * must not preventDefault, or the link stops being a link.
   */
  onClick?: () => void;
}

export interface PageHeroProps {
  /** 'Q3 2026 · Jul to Sep · 9 skills · 27 cells'. Scope, not a title. */
  eyebrow?: ReactNode;
  /** The scope control, rendered first in the eyebrow row. See the header. */
  scope?: ReactNode;
  /**
   * Changes when the scope changes BY THE USER; undefined before the first
   * change. Remounts the figures and the headline under `.ui-enter`.
   */
  scopeKey?: string;
  /**
   * THE CLAIM. Computed by the view from the data on screen. Required, and
   * there is no default, because a default would be a sentence nobody checked.
   */
  headline: ReactNode;
  /** Two or three sentences that make the headline defensible. */
  lede?: ReactNode;
  /** 'compact' (default) for a working surface, 'full' for a briefing one. */
  register?: 'compact' | 'full';
  /** The one filled pill. */
  primary?: PageHeroAction;
  /** The quiet link beside it. Never a second pill. */
  secondary?: PageHeroAction;
  /** The figures strip. Omit it and the hero is copy at full width. */
  figures?: HeroFigure[];
  /**
   * Columns in the figures strip from 560px up. Defaults to 1 for a single
   * figure and 2 for any more — 2x2 is what the mockups draw and what fits
   * beside a 70ch lede. Set it only if you have measured something better.
   */
  figureColumns?: number;
}

/** A style object that also carries the figures grid's column count. */
type FigsStyle = CSSProperties & { '--figs-cols'?: string };

function Action({ action, className }: { action: PageHeroAction; className: string }) {
  if (action.href !== undefined) {
    return (
      <Link className={className} href={action.href} onClick={action.onClick}>
        {action.label}
      </Link>
    );
  }
  return (
    <button type="button" className={className} onClick={action.onClick}>
      {action.label}
    </button>
  );
}

function Figure({ figure }: { figure: HeroFigure }) {
  const { label, value, unit, notes, lead, negative, meter } = figure;
  return (
    <div className={`fig${lead ? ' fig--lead' : ''}`}>
      <div className="fig__k">{label}</div>
      <div className={`fig__v num${negative ? ' fig__v--neg' : ''}`}>
        {value}
        {unit != null ? <span className="fig__u">{unit}</span> : null}
      </div>
      {notes?.map((note, i) => (
        // The key is the index on purpose: these are a fixed, ordered caption
        // list for one figure, never reordered and never filtered.
        <div className={`fig__n${note.numeric ? ' num' : ''}`} key={i}>
          {note.text}
        </div>
      ))}
      {meter ? (
        <span className={`meter fig__bar${meter.tone ? ` meter--${meter.tone}` : ''}`}>
          <span
            className="meter__seg"
            style={{ width: `${Math.max(0, Math.min(100, Math.round(meter.pct)))}%` }}
          />
        </span>
      ) : null}
    </div>
  );
}

export function PageHero({
  eyebrow,
  scope,
  scopeKey,
  headline,
  lede,
  register = 'compact',
  primary,
  secondary,
  figures,
  figureColumns,
}: PageHeroProps) {
  const cols = figureColumns ?? (figures && figures.length <= 1 ? 1 : 2);
  const figsStyle: FigsStyle = { '--figs-cols': String(cols) };

  return (
    <header className={`hero hero--${register}`}>
      <div className="hero__cols">
        <div className="hero__copy">
          {scope != null ? (
            <div className="eyebrow hero__eyebrow hero__eyebrow--scope">
              {scope}
              {eyebrow != null ? <span className="hero__eyebrow-text">{eyebrow}</span> : null}
            </div>
          ) : eyebrow != null ? (
            <p className="eyebrow hero__eyebrow">{eyebrow}</p>
          ) : null}
          <h1 className={`hero__h1${scopeKey ? ' ui-enter' : ''}`} key={scopeKey}>
            {headline}
          </h1>
          {lede != null ? <p className="hero__lede">{lede}</p> : null}
          {primary || secondary ? (
            <div className="hero__cta">
              {primary ? <Action action={primary} className="ui-btn ui-btn--primary" /> : null}
              {secondary ? <Action action={secondary} className="hero__link" /> : null}
            </div>
          ) : null}
        </div>

        {figures && figures.length > 0 ? (
          <div
            key={scopeKey}
            className={`figs${cols === 2 && figures.length % 2 === 1 ? ' figs--odd' : ''}${scopeKey ? ' ui-enter' : ''}`}
            style={figsStyle}
          >
            {figures.map((f) => (
              <Figure figure={f} key={f.id} />
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );
}

export default PageHero;
