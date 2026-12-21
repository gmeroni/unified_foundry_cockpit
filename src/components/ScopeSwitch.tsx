// The scope switch: `[‹] [▣ Q3 2026 ▾] [›]`, one pill. Previous quarter, the
// label that opens the year-grouped grid (QuarterPicker.tsx), next quarter.
//
// IT IS THE PAGE'S ONE FILLED INDIGO PILL and the three segments are ONE pill:
// the step buttons share the label's fill and take the same hover rung
// (--c-accent-hover), so the group reads as a single control that happens to
// have three hit zones. The contrast argument (a --c-accent-text label on
// --c-accent that clears 4.5 in both themes, 6.19 light / 7.34 dark) is made in
// QuarterPicker.css's header and holds for the steps because their glyphs are
// the same colour on the same ground.
//
// IT SAYS "Q3 2026", NEVER "Q3.26". The key is a storage format that happens
// to be legible; the control is the first thing on the page a reader reads, so
// it uses the words a person says. The grid inside still lists the keys.
//
// ‹ › DISABLE AT THE ENDS OF `options`, rather than wrapping: the list is
// chronological and wrapping from Q4.28 to Q1.26 is a jump across the whole
// range from a button that reads like a nudge (the same reasoning as the grid's
// clamping arrows). Their names carry the destination, "Previous quarter, Q2
// 2026", because a bare arrow tells a screen reader nothing about where it goes.
//
// THIS COMPONENT HOLDS NO STATE and makes no announcement: it reports a quarter
// through `onChange`, and QuarterScope.tsx owns what happens next. That is what
// lets the hero's switch and the dock's twin share one handler.

import type { Ref } from 'react';
import { QuarterPicker } from './QuarterPicker';
import { quarterLabel } from './quarterLabel';
import { ChevronIcon } from './ui';

export interface ScopeSwitchProps {
  value: string;
  /** Ordered quarter keys, chronological. */
  options: string[];
  onChange: (q: string) => void;
  /** 'md' is the hero's 36px; 'sm' is the dock's 32px twin. */
  size?: 'md' | 'sm';
  ref?: Ref<HTMLDivElement>;
}

export function ScopeSwitch({ value, options, onChange, size = 'md', ref }: ScopeSwitchProps) {
  const at = options.indexOf(value);
  const prev = at > 0 ? options[at - 1] : undefined;
  const next = at >= 0 && at < options.length - 1 ? options[at + 1] : undefined;

  return (
    <div ref={ref} className={'scope' + (size === 'sm' ? ' scope--sm' : '')}>
      <button
        type="button"
        className="scope__step scope__step--prev"
        disabled={prev === undefined}
        aria-label={prev ? `Previous quarter, ${quarterLabel(prev)}` : 'Previous quarter'}
        onClick={() => prev && onChange(prev)}
      >
        <ChevronIcon dir="left" size={14} />
      </button>
      <QuarterPicker
        value={value}
        options={options}
        onChange={onChange}
        label={quarterLabel(value)}
      />
      <button
        type="button"
        className="scope__step scope__step--next"
        disabled={next === undefined}
        aria-label={next ? `Next quarter, ${quarterLabel(next)}` : 'Next quarter'}
        onClick={() => next && onChange(next)}
      >
        <ChevronIcon dir="right" size={14} />
      </button>
    </div>
  );
}

export default ScopeSwitch;
