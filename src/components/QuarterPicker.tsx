// Quarter picker: a calendar mark + the selected quarter, opening a popover of
// quarters grouped by year. It is the LABEL SEGMENT of ScopeSwitch.tsx (the
// `[‹] [Q3 2026 ▾] [›]` pill that opens each scoped page's hero and its dock);
// it is no longer a pill of its own and no longer in the top nav.
//
// IT IS THE PAGE'S ONE FILLED INDIGO PILL (as part of that group), which is an
// IA statement rather than a paint job. Stripi allows exactly one filled pill per
// band; this is the only control on these pages that rewrites every figure on
// them, and it renders only where it does.
//
// THE GRID IS IN THE TOP LAYER (`popover="manual"`, `showPopover()`), POSITIONED
// FROM THE TRIGGER'S RECTANGLE WHEN IT OPENS. The control now lives inside
// `.hero`, which clips (overflow: hidden), and a popover that is merely
// `position: absolute` would be cut at the hero's edge, which is why the picker
// used to be a SIBLING of the hero. Promoting the panel to the top layer lets the
// control sit where it is read while the grid still rises above everything.
// Where the Popover API is missing (jsdom, old engines) it is a fixed box.
// Pattern and reasoning: features/timelines/board/ToolPopover.tsx. MANUAL, not
// auto: native light dismiss would close the grid on a focus move, and dismissal
// is already explicit here (Esc, press outside, tab out, choosing).
//
// THE EXIT IS SEEN. Closing keeps the panel mounted for --dur-2 under
// `.is-closing` (opacity + a 4px drop on --ease-in) and unmounts on animationend,
// a timer as the backstop: the pattern ui/Menu.tsx uses. Without the Popover API
// there is nothing to animate out of, so it unmounts at once.
//
// THE `disabled` PROP IS GONE AND SO IS THE STATIC INDICATOR IT RENDERED. It
// drew a dashed, greyed pill on Contract & SOW and Data, which is a control
// saying "I am here and I refuse you" — and it was not refusing anybody, it was
// irrelevant there. A dashed outline is also the one border treatment in this
// system that means nothing, and it sat in the chrome of half the product.
// Absent beats disabled whenever the answer is "this view has no quarter".

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { CalendarIcon, ChevronIcon } from './ui';

export interface QuarterPickerProps {
  value: string;
  /** Ordered quarter keys, chronological (e.g. ['Q1.26', …, 'Q4.28']). */
  options: string[];
  onChange: (q: string) => void;
  ariaLabel?: string;
  /** What the trigger SAYS ('Q3 2026'); the storage key stays the value. */
  label?: string;
}

/** Exit length: --dur-2 plus margin, and the backstop for a missing animationend. */
const EXIT_FALLBACK_MS = 220;
/** Width the grid is clamped against at the viewport's right edge. */
const MENU_W = 280;

/** 'Q3.26' -> { q: 3, year: 2026 }; null if not a quarter key. */
function parseQuarterKey(key: string): { q: number; year: number } | null {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  if (!m) return null;
  return { q: Number(m[1]), year: 2000 + Number(m[2]) };
}

export function QuarterPicker({
  value,
  options,
  onChange,
  ariaLabel = 'Quarter',
  label,
}: QuarterPickerProps) {
  // 'closing' is the exit: still mounted, no longer open. See the header.
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const open = phase === 'open';
  const mounted = phase !== 'closed';
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const baseId = useId();

  const groups = useMemo(() => {
    const byYear = new Map<number, string[]>();
    for (const key of options) {
      const year = parseQuarterKey(key)?.year ?? 0;
      const arr = byYear.get(year) ?? [];
      arr.push(key);
      byYear.set(year, arr);
    }
    return [...byYear.entries()].sort((a, b) => a[0] - b[0]);
  }, [options]);

  // Keyboard order, DERIVED FROM THE GROUPS rather than from `options`. They are
  // the same list today because `options` arrives chronological, but reading it
  // straight from what is rendered means ArrowDown can never disagree with what
  // is on screen — the failure that would be invisible to anyone using a mouse.
  const flat = useMemo(() => groups.flatMap(([, keys]) => keys), [groups]);

  // Which option the highlight is on. This is `aria-activedescendant`, NOT
  // focus: focus stays on the popover itself, so there is one tab stop for the
  // whole list instead of one per quarter. The list spans several years, so
  // tabbing through it was the previous behaviour and it was the defect.
  const [activeIndex, setActiveIndex] = useState(0);
  const optionId = (i: number) => `${baseId}-opt-${i}`;

  // Opening starts on the SELECTED quarter, not the first one — the list can
  // span years either side of it, and arrowing should begin from where you are.
  //
  // SET IN THE EVENT, NOT IN AN EFFECT. Opening is something the user did, so
  // the highlight is part of handling that event; an effect that watches `open`
  // and calls setActiveIndex is a second render pass for a value already known
  // at click time, and `react-hooks/set-state-in-effect` rejects it.
  const openMenu = () => {
    const at = flat.indexOf(value);
    setActiveIndex(at >= 0 ? at : 0);
    // Placed from the trigger's rectangle, measured in the event that opens it,
    // so no effect has to write state. The one allowed inline style.
    const r = triggerRef.current?.getBoundingClientRect();
    if (r) {
      setPos({
        position: 'fixed',
        top: r.bottom + 8,
        left: Math.max(8, Math.min(r.left, window.innerWidth - MENU_W - 8)),
      });
    }
    setPhase('open');
  };

  // Stable, because the dismissal effect below depends on it. Where the top layer
  // exists the panel plays its exit; elsewhere it is simply gone.
  const close = useCallback(() => {
    const canExit = typeof menuRef.current?.showPopover === 'function';
    setPhase(canExit ? 'closing' : 'closed');
  }, []);

  useLayoutEffect(() => {
    if (!mounted) return;
    const el = menuRef.current;
    if (el && typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
      try {
        el.showPopover();
      } catch {
        // Not connected yet; the fixed box still shows.
      }
    }
  }, [mounted]);

  useEffect(() => {
    if (phase !== 'closing') return;
    const t = setTimeout(() => setPhase('closed'), EXIT_FALLBACK_MS);
    return () => clearTimeout(t);
  }, [phase]);

  // The effect that remains touches only the DOM — focus is an external system,
  // which is what effects are for. Without it the arrow keys reach the document
  // and scroll the page behind the popover.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.focus();
  }, [open]);

  // Keep the highlight visible: the popover scrolls, and a highlight that is
  // only an ARIA attribute does not bring itself into view the way focus does.
  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // optionId is derived from baseId, which is stable for this instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex, baseId]);

  // Close on outside click / Escape; return focus to the trigger on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const choose = (q: string) => {
    onChange(q);
    close();
    triggerRef.current?.focus();
  };

  /**
   * Listbox keys. Arrow/Home/End CLAMP rather than wrap: the list is
   * chronological and can run to several years, so wrapping from Q4.28 to Q1.26
   * is a jump across the whole range from a key that reads like a nudge. Home
   * and End are the deliberate way to reach the ends.
   */
  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = flat.length - 1;
    const move = (to: number) => {
      e.preventDefault(); // otherwise the page scrolls under the popover
      setActiveIndex(Math.max(0, Math.min(last, to)));
    };
    switch (e.key) {
      case 'ArrowDown':
        return move(activeIndex + 1);
      case 'ArrowUp':
        return move(activeIndex - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Enter':
      case ' ':
        // Space would scroll the page, and neither key should reach the trigger
        // underneath and re-toggle the popover that is closing.
        e.preventDefault();
        if (flat[activeIndex] !== undefined) choose(flat[activeIndex]);
        return;
      default:
        return; // Escape and outside clicks are handled by the effect above
    }
  };

  return (
    <div
      className={'qpick' + (open ? ' is-open' : '')}
      ref={rootRef}
      // Tab (or any focus move) out of the picker closes it. A null
      // relatedTarget (window blur) is left alone.
      onBlur={(e) => {
        const next = e.relatedTarget;
        if (open && next instanceof Node && !rootRef.current?.contains(next)) close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="qpick__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${baseId}-menu` : undefined}
        aria-label={`${ariaLabel}: ${label ?? value}`}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          // Open on the keys the listbox pattern opens on, landing on the
          // selected quarter. Without this the only way in is Enter/Space,
          // which is a click, and ArrowDown just scrolls the page.
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <span className="qpick__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <span className="qpick__value">{label ?? value}</span>
        <span className="qpick__caret" aria-hidden="true">
          <ChevronIcon dir={open ? 'up' : 'down'} size={12} />
        </span>
      </button>

      {mounted && (
        <div
          id={`${baseId}-menu`}
          ref={menuRef}
          popover="manual"
          className={'qpick__menu' + (phase === 'closing' ? ' is-closing' : '')}
          style={pos ?? undefined}
          inert={phase === 'closing' || undefined}
          onAnimationEnd={(e) => {
            if (phase === 'closing' && e.target === e.currentTarget) setPhase('closed');
          }}
          role="listbox"
          aria-label={ariaLabel}
          // -1, not 0: this is focused programmatically on open and must not
          // become a second tab stop next to the trigger.
          tabIndex={-1}
          aria-activedescendant={optionId(activeIndex)}
          onKeyDown={onMenuKeyDown}
        >
          {groups.map(([year, keys]) => (
            <div key={year} className="qpick__group">
              <div className="qpick__group-label">{year}</div>
              <div className="qpick__options">
                {keys.map((key) => {
                  const i = flat.indexOf(key);
                  return (
                    <button
                      key={key}
                      id={optionId(i)}
                      type="button"
                      role="option"
                      aria-selected={key === value}
                      // THE FIX for "Tab stopped once per quarter": every option
                      // is out of the tab order, and the popover holds the one
                      // tab stop. `is-current` is the highlight (activedescendant)
                      // and `is-active` stays the SELECTED quarter — they are
                      // different things and on a long list they are rarely the
                      // same row.
                      tabIndex={-1}
                      className={
                        'qpick__opt num' +
                        (key === value ? ' is-active' : '') +
                        (i === activeIndex ? ' is-current' : '')
                      }
                      onClick={() => choose(key)}
                      onMouseEnter={() => setActiveIndex(i)}
                    >
                      {key}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default QuarterPicker;
