// The Gantt proxy bar's numbers (RQ-0011): its width, spacer and range match the
// board scroller's, and only sideways wheel gestures yield a delta.

import { describe, expect, it } from 'vitest';
import { ganttProxy, wheelDx } from './hscroll';
import type { WheelLike } from './hscroll';

describe('ganttProxy', () => {
  it('spans the scroller right of the table and the splitter, with a pane-wide spacer', () => {
    expect(ganttProxy({ clientWidth: 1200, tableWidth: 576, paneWidth: 2000 })).toEqual({
      width: 623,
      spacer: 2000,
      range: 1377,
    });
  });

  it('scrolls exactly as far as the scroller does', () => {
    const clientWidth = 1240;
    const tableWidth = 640;
    const paneWidth = 3100;
    const scrollerRange = tableWidth + 1 + paneWidth - clientWidth;
    expect(ganttProxy({ clientWidth, tableWidth, paneWidth }).range).toBe(scrollerRange);
  });

  it('clamps at zero: no negative width, spacer or range', () => {
    expect(ganttProxy({ clientWidth: 300, tableWidth: 576, paneWidth: -5 })).toEqual({
      width: 0,
      spacer: 0,
      range: 0,
    });
    expect(ganttProxy({ clientWidth: 1200, tableWidth: 576, paneWidth: 400 }).range).toBe(0);
  });
});

describe('wheelDx', () => {
  const wheel = (p: Partial<WheelLike>): WheelLike => ({
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    ...p,
  });

  it('reads pixels, lines and pages', () => {
    expect(wheelDx(wheel({ deltaX: 40 }), 800)).toBe(40);
    expect(wheelDx(wheel({ deltaX: 3, deltaMode: 1 }), 800)).toBe(48);
    expect(wheelDx(wheel({ deltaX: -1, deltaMode: 2 }), 800)).toBe(-800);
  });

  it('a sideways-dominant gesture is sideways, even with some vertical in it', () => {
    expect(wheelDx(wheel({ deltaX: 30, deltaY: 10 }), 800)).toBe(30);
  });

  it('Shift turns a vertical-only wheel sideways', () => {
    expect(wheelDx(wheel({ deltaY: 100, shiftKey: true }), 800)).toBe(100);
    expect(wheelDx(wheel({ deltaY: 2, deltaMode: 1, shiftKey: true }), 800)).toBe(32);
  });

  it('a vertical wheel is not sideways', () => {
    expect(wheelDx(wheel({ deltaY: 100 }), 800)).toBe(0);
    expect(wheelDx(wheel({ deltaX: 5, deltaY: 100 }), 800)).toBe(0);
  });

  it('Ctrl or Meta is zoom, never a scroll', () => {
    expect(wheelDx(wheel({ deltaX: 100, ctrlKey: true }), 800)).toBe(0);
    expect(wheelDx(wheel({ deltaY: 100, shiftKey: true, metaKey: true }), 800)).toBe(0);
  });
});
