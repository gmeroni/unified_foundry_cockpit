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
