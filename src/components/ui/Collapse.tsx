'use client';

// Collapse — a disclosure that opens and closes as a movement, not a swap.
//
//   <button aria-expanded={open} aria-controls="notes" onClick={toggle}>…</button>
//   <Collapse open={open} id="notes">…the body…</Collapse>
//
// Replaces the `{open && <Body />}` that mounted and unmounted instantly.
//
// API
//   open        required. The only input that drives it.
//   id          goes on the WRAPPER, which survives the close, so a toggle's
//               `aria-controls` always resolves (an id on the children would
//               dangle after they unmount).
//   className   on the wrapper.
//   keepMounted default false: children unmount once the close has finished.
//               true: they stay in the DOM with `hidden` (state to preserve,
//               a form half-filled, a chart that is costly to rebuild).
//   onExited    after the close finished — immediately when nothing animates.
//
// DOM  <div class="ui-collapse" data-state="…" id> > <div class="ui-collapse__inner">
// data-state is closed | enter-start | opening | open | closing. `enter-start` is
// the one committed frame at the closed geometry that makes the opening a
// transition instead of a jump; styling it is for ui.css, not for callers.
//
// WHY THE TRACK SIZE IS ANIMATED: THE ONE DOCUMENTED EXCEPTION to "compositor
// only" (DESIGN.md, Motion). A disclosure encodes one change, which is that
// space opened up, and the content below has to travel with it. Animating
// `transform` alone would slide the body over its neighbours, and animating
// `max-height` needs a magic number and runs at the wrong speed for any content
// that is not that height. `grid-template-rows: 0fr -> 1fr` animates to the
// content's real height and is Baseline widely available. It is the only layout
// animation in the app, it is confined to the disclosure's own box, and it never
// loops. Opacity and a 4px rise on the inner element are compositor work.
//
// WHY TRANSITIONS AND NOT KEYFRAMES: reopening in the middle of a close has to
// reverse FROM WHERE IT IS. A transition does that for free; a keyframe swap
// restarts from its `from` frame and the panel visibly jumps.
//
// WHY OVERFLOW IS CLIPPED ONLY WHILE MOVING: the row must clip its content to
// shrink, but a clip at rest would cut off a Menu or popover opened inside an
// open card. `overflow: clip` applies in opening/closing/enter-start only.
//
// NO PAGE-LOAD CHOREOGRAPHY. `open` on first render is `open` — no animation. Only
// a CHANGE of `open` moves anything.
//
// WHEN NOTHING ANIMATES (jsdom has no getAnimations, or the engine predates it)
// the phase snaps: opening goes straight to open, closing straight to closed, and
// `onExited` fires in the same commit. That is what keeps every test that expects
// content to vanish on collapse passing. Where it does animate, `transitionend`
// on the wrapper's opacity is the clock and a timer (duration + 50ms) is the
// backstop for a transition that never fires (an interrupted one, a display:none
// ancestor, a hidden tab).
//
// REDUCED MOTION is a second design (ui.css): opacity only, 120ms, no size, no
// translate. The disclosure still reads as appearing and disappearing.

import { useEffect, useRef, useState, type ReactNode, type TransitionEvent } from 'react';

export interface CollapseProps {
  open: boolean;
  children: ReactNode;
  /** On the wrapper, so a toggle's aria-controls resolves even when closed. */
  id?: string;
  className?: string;
  /** Default false: children unmount after the close animation. */
  keepMounted?: boolean;
  /** After the close animation (or immediately when there is none). */
  onExited?: () => void;
}

type Phase = 'closed' | 'enter-start' | 'opening' | 'open' | 'closing';

/** --dur-3 / --dur-2, plus the 50ms backstop margin. */
const OPEN_FALLBACK_MS = 310;
const CLOSE_FALLBACK_MS = 230;

function canAnimate(): boolean {
  return typeof Element !== 'undefined' && typeof Element.prototype.getAnimations === 'function';
}

export function Collapse({
  open,
  children,
  id,
  className,
  keepMounted = false,
  onExited,
}: CollapseProps) {
  const [phase, setPhase] = useState<Phase>(open ? 'open' : 'closed');
  const [prevOpen, setPrevOpen] = useState(open);
  const lastPhase = useRef<Phase>(phase);

  // Derive the next phase from a change of `open` DURING render (React's
  // "adjust state when a prop changes"), not in an effect: an effect would paint
  // one frame of the old phase.
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setPhase(!canAnimate() ? 'open' : phase === 'closing' ? 'opening' : 'enter-start');
    } else {
      setPhase(
        canAnimate() && phase !== 'closed' && phase !== 'enter-start' ? 'closing' : 'closed',
      );
    }
  }

  // enter-start -> opening, two frames later, so the closed geometry is styled
  // before the open one is asked for.
  useEffect(() => {
    if (phase !== 'enter-start') return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPhase('opening'));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [phase]);

  // Backstop for a transitionend that never arrives.
  useEffect(() => {
    if (phase !== 'opening' && phase !== 'closing') return;
    const timer = setTimeout(
      () => setPhase((p) => (p === 'opening' ? 'open' : p === 'closing' ? 'closed' : p)),
      phase === 'opening' ? OPEN_FALLBACK_MS : CLOSE_FALLBACK_MS,
    );
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'closed' && lastPhase.current !== 'closed') onExited?.();
    lastPhase.current = phase;
  }, [phase, onExited]);

  const onTransitionEnd = (e: TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.propertyName !== 'opacity') return;
    setPhase((p) => (p === 'opening' ? 'open' : p === 'closing' ? 'closed' : p));
  };

  const closed = phase === 'closed';
  const render = !closed || keepMounted;

  return (
    <div
      id={id}
      className={className ? `ui-collapse ${className}` : 'ui-collapse'}
      data-state={phase}
      onTransitionEnd={onTransitionEnd}
    >
      <div
        className="ui-collapse__inner"
        inert={phase === 'closing' || (closed && keepMounted) || undefined}
        hidden={closed && keepMounted ? true : undefined}
      >
        {render ? children : null}
      </div>
    </div>
  );
}

export default Collapse;
