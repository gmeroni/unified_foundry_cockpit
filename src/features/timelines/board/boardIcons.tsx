// The toolbar's small drawn icons, one stroke weight (1.5 on a 16 grid). The house
// icon set has no undo, zoom, fit or today glyph and none is borrowed from a
// library, so the few the board frame needs are drawn here. All are decorative:
// every button that holds one carries its own accessible name.

import type { ReactNode } from 'react';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export const UndoIcon = () => (
  <Svg>
    <path d="M6 3 3 6l3 3" />
    <path d="M3 6h6a4 4 0 0 1 0 8H6" />
  </Svg>
);
export const RedoIcon = () => (
  <Svg>
    <path d="m10 3 3 3-3 3" />
    <path d="M13 6H7a4 4 0 0 0 0 8h3" />
  </Svg>
);
export const ZoomOutIcon = () => (
  <Svg>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M5 7h4M10.5 10.5 14 14" />
  </Svg>
);
export const ZoomInIcon = () => (
  <Svg>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M5 7h4M7 5v4M10.5 10.5 14 14" />
  </Svg>
);
export const FitIcon = () => (
  <Svg>
    <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
  </Svg>
);
export const PlusIcon = () => (
  <Svg>
    <path d="M8 3v10M3 8h10" />
  </Svg>
);
export const FilterIcon = () => (
  <Svg>
    <path d="M2 3.5h12L9.5 9v4l-3-1.5V9z" />
  </Svg>
);
export const ColumnsIcon = () => (
  <Svg>
    <path d="M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10" />
  </Svg>
);
export const LinkIcon = () => (
  <Svg>
    <path d="M6.5 9.5a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.7.7" />
    <path d="M9.5 6.5a2.5 2.5 0 0 0-3.5 0l-2 2a2.5 2.5 0 0 0 3.5 3.5l.7-.7" />
  </Svg>
);
