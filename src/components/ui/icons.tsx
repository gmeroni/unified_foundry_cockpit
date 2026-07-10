// Tiny shared SVG icons — stroked, 16px viewBox, currentColor. Used instead of
// glyph characters (‹ › ↑ ↓ ×) so they render identically across fonts/OS.

export type ChevronDir = 'up' | 'down' | 'left' | 'right';

const CHEVRON_PATH: Record<ChevronDir, string> = {
  up: 'M3.5 10L8 5.5 12.5 10',
  down: 'M3.5 6L8 10.5 12.5 6',
  left: 'M10 3.5L5.5 8 10 12.5',
  right: 'M6 3.5L10.5 8 6 12.5',
};

export function ChevronIcon({ dir, size = 14 }: { dir: ChevronDir; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d={CHEVRON_PATH[dir]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Calendar mark — leads the quarter picker in the top nav. */
export function CalendarIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2.4" y="3.2" width="11.2" height="10.4" rx="2" />
        <path d="M2.4 6.2h11.2M5.4 1.8v2.6M10.6 1.8v2.6" />
      </g>
    </svg>
  );
}

/** Admin / settings cog — the entry point to Data & Settings from the top nav.
 * A rim ring + a hollow hub + eight teeth OUTSIDE the rim, so it reads as a gear
 * (not a sun) next to the theme toggle. */
export function GearIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <circle cx="8" cy="8" r="4.9" />
        <circle cx="8" cy="8" r="1.8" />
        <path d="M12.9 8h1.5M1.6 8h1.5M8 12.9v1.5M8 1.6v1.5M11.46 11.46l1.06 1.06M3.48 3.48l1.06 1.06M4.54 11.46l-1.06 1.06M12.52 3.48l-1.06 1.06" />
      </g>
    </svg>
  );
}
