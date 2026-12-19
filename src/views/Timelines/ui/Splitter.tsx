'use client';

// The drag handle between the table pane and the Gantt pane (design.md §6.9):
// `role="separator"`, vertical, focusable, with the value in px.
//
// POINTER CAPTURE, NO DOCUMENT LISTENERS. The handle captures the pointer on
// down, so the move and up events keep arriving after the cursor leaves the
// 4 px line and nothing has to be removed afterwards. Arrow keys step 16 px
// (64 with Shift), Home and End jump to the limits, Enter and a double-click
// reset to the viewport default (splitterModel.ts).

/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- a focusable separator is the
   WAI-ARIA window splitter, an interactive widget; the rule's role table predates it. */

import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { splitterKey } from './splitterModel';

export interface SplitterProps {
  value: number;
  min: number;
  max: number;
  /** The width a reset returns to. */
  fallback: number;
  onChange(width: number): void;
}

export function Splitter({ value, min, max, fallback, onChange }: SplitterProps) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const clamp = (n: number): number => Math.min(Math.max(n, min), max);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, width: value };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    onChange(clamp(Math.round(d.width + e.clientX - d.x)));
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = splitterKey({ key: e.key, shiftKey: e.shiftKey, value, min, max, fallback });
    if (next === null) return;
    e.preventDefault();
    onChange(next);
  };

  return (
    // The WAI-ARIA window splitter: a FOCUSABLE separator is an interactive widget
    // (it has a value and arrow-key behaviour), which jsx-a11y's static role table
    // does not know.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the table"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className="tl-splitter"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onChange(clamp(fallback))}
    >
      <span className="tl-splitter__grip" aria-hidden="true" />
    </div>
  );
}
