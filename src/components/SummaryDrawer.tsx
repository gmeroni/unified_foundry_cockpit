// SummaryDrawer — a summary panel docked to the bottom of a view. It's sticky,
// so it stays pinned to the viewport bottom (always visible, no scrolling to
// find it) while sitting in the normal flow — which keeps it aligned to the
// content column (e.g. the project cards) above it. Collapsed it's a slim,
// accent-toned handle showing a teaser total; clicking slides the body up.

import { useId, useState, type ReactNode } from 'react';
import { ChevronIcon } from './ui';
import './SummaryDrawer.css';

export interface SummaryDrawerProps {
  title: string;
  subtitle?: string;
  /** Compact teaser shown on the handle when collapsed (e.g. a grand total). */
  teaser?: ReactNode;
  children: ReactNode;
}

export function SummaryDrawer({ title, subtitle, teaser, children }: SummaryDrawerProps) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();

  return (
    <aside className={'summary-drawer' + (open ? ' is-open' : '')} aria-label={title}>
      <div className="summary-drawer__body" id={bodyId} inert={open ? undefined : true}>
        <div className="summary-drawer__inner">{children}</div>
      </div>
      <button
        type="button"
        className="summary-drawer__handle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="summary-drawer__titles">
          <span className="summary-drawer__title">{title}</span>
          {subtitle && <span className="summary-drawer__sub">{subtitle}</span>}
        </span>
        {teaser != null && <span className="summary-drawer__teaser num">{teaser}</span>}
        <ChevronIcon dir={open ? 'down' : 'up'} />
      </button>
    </aside>
  );
}

export default SummaryDrawer;
