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
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.4" y="3.2" width="11.2" height="10.4" rx="2" />
        <path d="M2.4 6.2h11.2M5.4 1.8v2.6M10.6 1.8v2.6" />
      </g>
    </svg>
  );
}

/** Copy / duplicate — two offset sheets. */
export function CopyIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <rect x="5.6" y="5.6" width="8" height="8" rx="1.6" />
        <path d="M10.4 5.6V4A1.6 1.6 0 0 0 8.8 2.4H4A1.6 1.6 0 0 0 2.4 4v4.8A1.6 1.6 0 0 0 4 10.4h1.6" />
      </g>
    </svg>
  );
}

/** Note / description — a sheet with text lines. Filled variant marks a project
 * that already has a description. */
export function NoteIcon({ size = 15, filled = false }: { size?: number; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill={filled ? 'currentColor' : 'none'}
        fillOpacity={filled ? 0.14 : undefined}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="2.2" width="10" height="11.6" rx="1.8" />
        <path d="M5.5 5.4h5M5.5 8h5M5.5 10.6h3" />
      </g>
    </svg>
  );
}

/** Download / export — a tray with a down arrow into it. */
export function DownloadIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 2.4v6.9" />
        <path d="M5.2 6.8L8 9.6l2.8-2.8" />
        <path d="M2.8 11.2v1.2a1.2 1.2 0 0 0 1.2 1.2h8a1.2 1.2 0 0 0 1.2-1.2v-1.2" />
      </g>
    </svg>
  );
}

/** Print — a printer: paper in, tray out. */
export function PrintIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4.6 5.4V2.6h6.8v2.8" />
        <path d="M4.6 11.4H3.2a1 1 0 0 1-1-1V6.4a1 1 0 0 1 1-1h9.6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-1.4" />
        <path d="M4.6 9.2h6.8v4.2H4.6z" />
      </g>
    </svg>
  );
}

/** Trash — delete/remove. */
export function TrashIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2.8 4.3h10.4" />
        <path d="M6.3 4.3V3.1a1 1 0 0 1 1-1h1.4a1 1 0 0 1 1 1v1.2" />
        <path d="M4.2 4.3l.55 8.1a1.4 1.4 0 0 0 1.4 1.3h3.7a1.4 1.4 0 0 0 1.4-1.3l.55-8.1" />
        <path d="M6.7 6.7v4.4M9.3 6.7v4.4" />
      </g>
    </svg>
  );
}

/* THE GEAR IS DELETED, not left here unused. It was the top nav's only entry to
   Data & Settings — an unlabelled 32px square at the far right, which is where
   an application puts something it would rather you did not open. Data &
   Settings is a section of this product (it holds the rate card, the SOW
   registry and the business-day calendar, all of which change what every other
   screen computes), so it is a section link now. An icon kept "in case" is a
   second answer to a question that already has one. */

/** The search field's leading mark — a lens, not a magnifier with a fat handle:
 * at 14px a thick handle merges with the ring and reads as a lollipop. */
export function SearchIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.25" />
        <path d="M10.2 10.2L14 14" />
      </g>
    </svg>
  );
}

/**
 * Dismiss / close. One rendition replacing five: the same `M4 4l8 8M12 4l-8 8`
 * path was inlined in Modal, Toast, WeeklyCapacityGrid and ProjectHorizonBar at
 * three different stroke weights, plus a literal `✕` in ProjectEstimateGrid.
 * `strokeWidth` scales with `size` so small buttons keep their optical weight.
 */
export function CloseIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M4 4l8 8M12 4l-8 8"
        stroke="currentColor"
        strokeWidth={size <= 10 ? 2 : 1.75}
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Archive — a lidded box. Deliberately NOT a bin: the whole point of archiving
 * is that it is not deleting, and the two actions sit side by side in the
 * project card's action row where a second bin-shaped glyph would read as a
 * second way to destroy the thing.
 */
export function ArchiveIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <rect x="2" y="2.6" width="12" height="3" rx="0.8" />
        <path d="M3.2 5.6v6.6a1.2 1.2 0 0 0 1.2 1.2h7.2a1.2 1.2 0 0 0 1.2-1.2V5.6" />
        <path d="M6.4 8.4h3.2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * Shift in time — a calendar with an arrow leaving its right edge. Shares the
 * CalendarIcon frame on purpose, because the thing being moved is the months,
 * not the project.
 */
export function ShiftIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8.8 13.4H3.4A1.4 1.4 0 0 1 2 12V4.6a1.4 1.4 0 0 1 1.4-1.4h7.2A1.4 1.4 0 0 1 12 4.6v2.2" />
        <path d="M2 6.4h10M5 2v2.4M9 2v2.4" />
        <path d="M9.8 11h4.4m-1.8-1.8L14.2 11l-1.8 1.8" />
      </g>
    </svg>
  );
}

/**
 * More actions — a vertical kebab, for the button that opens a menu.
 *
 * THE ONLY FILLED MARK IN THIS SET, which the header's "stroked" claim does not
 * cover, so: at 15px a 1.4-width stroked ring of radius 1.35 renders as three
 * grey smudges rather than three dots. Solid discs are the only way this reads.
 *
 * VERTICAL AND NOT HORIZONTAL. A horizontal ellipsis reads as truncated text,
 * and this one sits at the end of a header row that is full of text.
 */
export function MoreIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <circle cx="8" cy="3.4" r="1.35" />
        <circle cx="8" cy="8" r="1.35" />
        <circle cx="8" cy="12.6" r="1.35" />
      </g>
    </svg>
  );
}

/**
 * Drag grip — two columns of three dots, the platform's "this can be picked
 * up" mark. Filled for the reason MoreIcon gives: stroked rings this small
 * render as smudges. Two columns, not one, so it does not read as MoreIcon.
 */
export function GripIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <circle cx="5.75" cy="3.4" r="1.25" />
        <circle cx="10.25" cy="3.4" r="1.25" />
        <circle cx="5.75" cy="8" r="1.25" />
        <circle cx="10.25" cy="8" r="1.25" />
        <circle cx="5.75" cy="12.6" r="1.25" />
        <circle cx="10.25" cy="12.6" r="1.25" />
      </g>
    </svg>
  );
}

/*
 * THE TOP BAR'S TOOLS: theme, administration, sign out.
 *
 * ICONS HERE, WORDS EVERYWHERE ELSE, and the exception is argued in
 * src/components/topnav/TopNav.tsx: these three are pressed rarely, carry a
 * tooltip and an accessible name each, and their words were pushing the bar's
 * section links into a second row once the workspace switcher arrived. The
 * "unlabelled square" objection above (the gear) was about a SECTION hidden
 * behind an icon; none of these is a section.
 */

/** Sun: the theme button while the page is dark (pressing it goes light). */
export function SunIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <circle cx="8" cy="8" r="2.9" />
        <path d="M8 1.6v1.3M8 13.1v1.3M1.6 8h1.3M13.1 8h1.3M3.5 3.5l.9.9M11.6 11.6l.9.9M3.5 12.5l.9-.9M11.6 4.4l.9-.9" />
      </g>
    </svg>
  );
}

/** Moon: the theme button while the page is light (pressing it goes dark). */
export function MoonIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M13.4 9.6A5.6 5.6 0 0 1 6.4 2.6a5.6 5.6 0 1 0 7 7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Shield with a key line: administration, who may open what. */
export function ShieldIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 1.8 13 3.6v4c0 3.1-2.1 5.4-5 6.6-2.9-1.2-5-3.5-5-6.6v-4Z" />
        <path d="M5.9 8l1.5 1.5 2.8-2.9" />
      </g>
    </svg>
  );
}

/** A door with an arrow leaving it: sign out. */
export function SignOutIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6.4 2.4H3.8a1.4 1.4 0 0 0-1.4 1.4v8.4a1.4 1.4 0 0 0 1.4 1.4h2.6" />
        <path d="M10.4 5.2 13.2 8l-2.8 2.8M13.2 8H6.2" />
      </g>
    </svg>
  );
}

/** Curved arrow back: Undo. RedoIcon is its mirror. */
export function UndoIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M5.5 3.5 2.5 6.5l3 3M2.8 6.5h6.7a3.5 3.5 0 0 1 0 7H7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Curved arrow forward: Redo. */
export function RedoIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M10.5 3.5l3 3-3 3M13.2 6.5H6.5a3.5 3.5 0 0 0 0 7H9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
