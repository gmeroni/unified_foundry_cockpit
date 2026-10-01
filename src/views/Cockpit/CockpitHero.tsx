// The hero. Marketing language, above the fold, exactly once on this page.
//
// A WORKING SURFACE OPENS ON ITS INSTRUMENT, so this is the compact register:
// the same mesh, the same 300-weight display, the same single filled pill,
// ~260px shorter than the full hero. DESIGN.md measured what the full one
// costs — it put the roadmap's field at 963px, one scroll below a 1080-tall
// viewport. The Cockpit is read forty times a day and the heatmap is the
// reason anybody opens it.
//
// THE HEADLINE IS COMPUTED, NOT WRITTEN. "September is short three skills" is
// a claim about the data and it is derived in cockpitModel.ts, which is also
// where the branch for a clean quarter lives. A hardcoded claim over a live
// grid is the single most dangerous thing this direction could ship, because
// it looks correct in every screenshot ever taken of it.
//
// IT IS A CARD, NOT A FULL-BLEED BAND, AND THAT IS A DEVIATION. The mockup's
// hero spans the viewport because the mockup has no app shell; this app has
// one container (`.shell__content`) that the floating top nav is width-matched
// to, and breaking out of it would put the hero's edge somewhere the nav's
// edge is not. A rounded mesh card inside the container keeps `wordmark.left
// === h1.left` — the rule DESIGN.md kept when the wrap-edge one stopped
// holding — which full bleed would break at every width.

import Link from 'next/link';
import { formatFte, formatPercent, formatSignedFte } from '@/lib/format';
import type { CockpitModel } from './cockpitModel';
import { TOLERANCE, countWord, monthName } from './cockpitModel';

export interface CockpitHeroProps {
  model: CockpitModel;
  /** Net gap change vs the previous quarter, or null when there is none. */
  netGapDelta: number | null;
  supplyDelta: number | null;
}

/** 'Q3 2026 · Jul to Sep · 9 skills · 27 cells' */
function eyebrowFor(model: CockpitModel): string {
  const [q, yy] = model.quarterKey.replace('Q', '').split('.');
  const first = model.totals[0];
  const last = model.totals[model.totals.length - 1];
  const span =
    first && last
      ? `${monthName(first.monthKey).slice(0, 3)} to ${monthName(last.monthKey).slice(0, 3)}`
      : '';
  return [
    `Q${q} 20${yy}`,
    span,
    `${model.skillCount} ${model.skillCount === 1 ? 'skill' : 'skills'}`,
    `${model.cellCount} cells`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 'down 0.8 FTE vs Q2.26' — direction in words, because an arrow is a hue. */
function deltaPhrase(delta: number | null, noun: string): string | null {
  if (delta == null) return null;
  const rounded = Math.round(delta * 100) / 100;
  if (rounded === 0) return `unchanged from the previous quarter`;
  return `${rounded > 0 ? 'up' : 'down'} ${formatFte(Math.abs(rounded))} ${noun} on the previous quarter`;
}

export function CockpitHero({ model, netGapDelta, supplyDelta }: CockpitHeroProps) {
  // THE WORST MONTH OF A QUARTER WITH NOTHING WRONG IS NOT A FINDING. Falling
  // back to `worstMonth` unconditionally printed "October alone / 0 FTE / The
  // quarter's worst month" on an empty quarter — a superlative over a set of
  // zeroes. Found by switching the picker to Q4.26 in the committed seed.
  const focus = model.focusMonth ?? (model.outsideBand > 0 ? model.worstMonth : null);
  const coveredPct =
    model.coverage == null ? null : formatPercent(Math.round(model.coverage * 100) / 100);

  return (
    <header className="hero hero--compact">
      <div className="hero__cols">
        <div className="hero__copy">
          <p className="eyebrow hero__eyebrow">{eyebrowFor(model)}</p>
          <h1 className="hero__h1">{model.headline}</h1>
          <p className="hero__lede">{model.lede}</p>
          <div className="hero__cta">
            {/* THE ONE FILLED PILL IN THIS BAND. It goes to the roster,
                because every sentence above is about staffing and the roster
                is the only screen that can change one. */}
            <Link className="ui-btn ui-btn--primary" href="/capacity">
              {model.unstaffed
                ? `Staff ${model.quarterKey}`
                : focus
                  ? `Staff ${monthName(focus.monthKey)}`
                  : 'Open the roster'}
            </Link>
            <Link className="hero__link" href="/demand">
              See the demand behind it →
            </Link>
          </div>
        </div>

        <div className="figs">
          <div className="fig fig--lead">
            <div className="fig__k">Net gap</div>
            <div className="fig__v num">
              {model.unstaffed ? '—' : formatSignedFte(model.netGap)}
              <span className="fig__u">FTE/mo</span>
            </div>
            <div className="fig__n num">
              {model.unstaffed
                ? 'no roster, so no gap to state'
                : `${model.outsideBand} of ${model.cellCount} cells outside ±${TOLERANCE}`}
            </div>
            {!model.unstaffed && deltaPhrase(netGapDelta, 'FTE') ? (
              <div className="fig__n">{deltaPhrase(netGapDelta, 'FTE')}</div>
            ) : null}
          </div>

          <div className="fig">
            <div className="fig__k">Staffed supply</div>
            <div className="fig__v num">
              {formatFte(model.avgSupply)}
              <span className="fig__u">FTE/mo</span>
            </div>
            <div className="fig__n">
              {model.rosterCount} {model.rosterCount === 1 ? 'person' : 'people'} on the{' '}
              {model.quarterKey} roster
            </div>
            {deltaPhrase(supplyDelta, 'FTE') ? (
              <div className="fig__n">{deltaPhrase(supplyDelta, 'FTE')}</div>
            ) : null}
          </div>

          <div className="fig">
            <div className="fig__k">Demand</div>
            <div className="fig__v num">
              {formatFte(model.avgDemand)}
              <span className="fig__u">FTE/mo</span>
            </div>
            <div className="fig__n num">
              {model.projectCount} {model.projectCount === 1 ? 'project' : 'projects'}
              {coveredPct ? ` · ${coveredPct} covered` : ''}
            </div>
            {model.coverage != null ? (
              <span
                className={`meter fig__bar meter--${model.coverage >= 1 ? 'surplus' : 'deficit'}`}
              >
                <span
                  className="meter__seg"
                  style={{ width: `${Math.min(100, Math.round(model.coverage * 100))}%` }}
                />
              </span>
            ) : null}
          </div>

          <div className="fig">
            <div className="fig__k">
              {focus ? `${monthName(focus.monthKey)} alone` : 'Worst month'}
            </div>
            <div className={`fig__v num${focus && focus.gap < 0 ? ' fig__v--neg' : ''}`}>
              {focus ? formatSignedFte(focus.gap) : '—'}
              <span className="fig__u">FTE</span>
            </div>
            <div className="fig__n">
              {focus && model.worstMonth && focus.monthKey === model.worstMonth.monthKey
                ? `The quarter's worst month`
                : focus
                  ? `${countWord(focus.shortSkills)} ${focus.shortSkills === 1 ? 'skill' : 'skills'} short, more than any other month`
                  : 'Nothing outside tolerance this quarter'}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

export default CockpitHero;
