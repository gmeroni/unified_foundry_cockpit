// The row of file actions under a page hero: Export CSV, Print. Out of the
// printed page (print.css hides `.view-actions`).

import type { ReactNode } from 'react';

export function ViewActions({ children }: { children: ReactNode }) {
  return <div className="view-actions page-inset">{children}</div>;
}
