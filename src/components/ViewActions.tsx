// The row of file actions under a page hero: Export CSV, Print. Out of the
// printed page (print.css hides `.view-actions`).
//
// `printScale` is how much of the screen layout fits on the view's one printed
// page (print.css: `.view-actions--scale-60` zooms the page to 60%). The row
// carries it because it is the one element every printable view already renders.

import type { ReactNode } from 'react';

export function ViewActions({
  children,
  printScale,
}: {
  children: ReactNode;
  printScale?: 55 | 60 | 72;
}) {
  const scale = printScale === undefined ? '' : ` view-actions--scale-${printScale}`;
  return <div className={`view-actions page-inset${scale}`}>{children}</div>;
}
