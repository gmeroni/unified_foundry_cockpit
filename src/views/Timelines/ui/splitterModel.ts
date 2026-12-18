// The splitter's numbers and keys as pure functions (design.md §6.9 and §13 #4).
//
// DEFAULTS BY VIEWPORT, CAPS BY VIEWPORT. The table pane defaults to 400 below
// 1280, 536 from 1280 and 720 from 2560. It may grow to 640, or 960 from 2560,
// where a 640 cap would leave the table a quarter of a board while the Gantt has
// 1800 px. The floor is 160 everywhere.
//
// THE STORE'S "UNSET" IS ITS DEFAULT. ViewPrefs has no null for splitWidth; the
// state layer's default is 480. A stored 480 therefore reads as "never moved" and
// takes the viewport default, so a fresh board looks the way the design says.

export const SPLIT_FLOOR = 160;
export const STORE_DEFAULT_SPLIT = 480;

export function splitDefault(viewportWidth: number): number {
  if (viewportWidth >= 2560) return 720;
  if (viewportWidth >= 1280) return 536;
  return 400;
}

export function splitCeiling(viewportWidth: number): number {
  return viewportWidth >= 2560 ? 960 : 640;
}

/** The table pane width to draw for a stored preference. */
export function effectiveSplit(stored: number, viewportWidth: number): number {
  const base = stored === STORE_DEFAULT_SPLIT ? splitDefault(viewportWidth) : stored;
  return Math.min(Math.max(base, SPLIT_FLOOR), splitCeiling(viewportWidth));
}

export interface SplitKeyInput {
  key: string;
  shiftKey: boolean;
  value: number;
  min: number;
  max: number;
  fallback: number;
}

/** The width a key press asks for, or null when the key is not the splitter's. */
export function splitterKey(input: SplitKeyInput): number | null {
  const { key, shiftKey, value, min, max, fallback } = input;
  const step = shiftKey ? 64 : 16;
  const clamp = (n: number): number => Math.min(Math.max(n, min), max);
  switch (key) {
    case 'ArrowLeft':
      return clamp(value - step);
    case 'ArrowRight':
      return clamp(value + step);
    case 'Home':
      return min;
    case 'End':
      return max;
    case 'Enter':
      return clamp(fallback);
    default:
      return null;
  }
}
