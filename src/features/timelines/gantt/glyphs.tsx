/**
 * The Gantt's own glyph: the late flag (design.md §4.4, §6.0 "Flag"). Drawn
 * here rather than taken from ui/icons.tsx because the legend and the bars
 * must share one shape and the shared icon file belongs to another agent;
 * 12×12, 1.5px stroke, currentColor, aria-hidden, like every house icon.
 */

export function FlagGlyph() {
  return (
    <svg
      className="tl-flag"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 11V1.5M2.5 2h6.5l-1.5 2.25L9 6.5H2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
