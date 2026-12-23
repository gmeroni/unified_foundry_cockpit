'use client';

/**
 * Plays the blast-radius ripple (design.md §1.3) when the store reports a
 * cascade: each moved bar slides from its old dates to its new ones, one
 * generation after another, and leaves a dashed before-ghost for 1600ms.
 *
 * FLIP ON THE REAL BAR, AFTER REACT HAS DRAWN THE NEW DATES. The event fires as
 * the store publishes; one animation frame later the rows have re-rendered, so
 * each bar already sits at its new x and is animated from `translateX(old −
 * new)` to 0 with the Web Animations API (`fill: backwards` holds it at the old
 * place through its stagger delay). Transform only; nothing re-renders.
 *
 * GHOSTS LIVE IN A LAYER REACT LEAVES EMPTY. The pane renders
 * `.tl-gantt__ghosts` with no children; this hook appends and removes the
 * outlines there, so React never reconciles a node it did not create.
 *
 * ARROWS FADE, THEY ARE NEVER ANIMATED ALONG THEIR PATHS. The SVG layer drops to
 * opacity 0 in 80ms, is already routed to the final geometry, and fades back in
 * over 120ms when the last bar lands.
 *
 * REDUCED MOTION: no translation and no arrow fade; the ghosts still appear and
 * fade, because a fade is a state, not movement.
 */

import type { RefObject } from 'react';
import { useTimelinesEvents } from '@/features/timelines/state';
import { barSelector, prefersReducedMotion } from './dom';
import { markGeometry } from './geometry';
import type { PaneCtx } from './paneModel';
import { rowEntry } from './paneModel';
import {
  ARROWS_IN_MS,
  ARROWS_OUT_MS,
  GHOST_FADE_MS,
  GHOST_HOLD_MS,
  RIPPLE_EASE,
  RIPPLE_MOVE_MS,
  ripplePlan,
} from './ripple';

type Moved = readonly {
  id: string;
  from: readonly [string | null, string | null];
  depth: number;
}[];

export function playRipple(root: HTMLElement | null, c: PaneCtx | null, rows: Moved): void {
  if (!root || !c || rows.length === 0) return;
  const reduced = prefersReducedMotion();
  const plan = ripplePlan(rows);
  const from = new Map(rows.map((r) => [r.id, r.from] as const));
  const layer = root.querySelector<HTMLElement>('.tl-gantt__ghosts');
  let moved = false;

  for (const item of plan.items) {
    const entry = rowEntry(c.model, item.id);
    const bar = root.querySelector<HTMLElement>(barSelector(item.id));
    const before = from.get(item.id);
    if (!entry || !bar || !before) continue;
    const shape = {
      leaf: entry.leaf,
      level: entry.level,
      milestone: entry.leaf && entry.row.milestone,
    };
    const old = markGeometry(
      { start: before[0], end: before[1], ...shape },
      c.axis,
      entry.height,
      c.baselineShown,
    );
    const now = markGeometry(
      { start: entry.d.start, end: entry.d.end, ...shape },
      c.axis,
      entry.height,
      c.baselineShown,
    );
    if (!old || !now) continue;

    if (layer) {
      const ghost = document.createElement('div');
      ghost.className = shape.milestone ? 'tl-ghost tl-ghost--ms' : 'tl-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.left = `${old.x}px`;
      ghost.style.top = `${entry.top + old.top}px`;
      ghost.style.width = `${old.w}px`;
      ghost.style.height = `${old.h}px`;
      layer.append(ghost);
      const fade =
        typeof ghost.animate === 'function'
          ? ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: GHOST_FADE_MS,
              delay: GHOST_HOLD_MS,
              easing: 'ease-in',
              fill: 'forwards',
            })
          : null;
      if (fade) fade.onfinish = () => ghost.remove();
      else setTimeout(() => ghost.remove(), GHOST_HOLD_MS + GHOST_FADE_MS);
    }

    const dx = old.x - now.x;
    if (!reduced && dx !== 0 && typeof bar.animate === 'function') {
      bar.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], {
        duration: RIPPLE_MOVE_MS,
        delay: item.delay,
        easing: RIPPLE_EASE,
        fill: 'backwards',
      });
      moved = true;
    }
  }

  const svg = root.querySelector<SVGSVGElement>('.tl-gantt__arrows');
  if (moved && svg && typeof svg.animate === 'function') {
    const total = plan.total + ARROWS_IN_MS;
    svg.animate(
      [
        { opacity: 1, offset: 0 },
        { opacity: 0, offset: ARROWS_OUT_MS / total },
        { opacity: 0, offset: plan.total / total },
        { opacity: 1, offset: 1 },
      ],
      { duration: total },
    );
  }
}

export function useRipple(
  pane: RefObject<HTMLDivElement | null>,
  ctx: RefObject<PaneCtx | null>,
): void {
  useTimelinesEvents((e) => {
    if (e.kind !== 'cascade' || e.rows.length === 0) return;
    const rows = e.rows;
    const run = (): void => playRipple(pane.current, ctx.current, rows);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else run();
  });
}
