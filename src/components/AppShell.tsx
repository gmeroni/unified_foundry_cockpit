import { NavLink, Outlet } from 'react-router-dom';
import { PeriodSelector, type PeriodOption } from './PeriodSelector';
import './AppShell.css';

export const APP_NAME = 'Resource & Budget Cockpit';

export interface NavItem {
  label: string;
  to: string;
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Team Management', to: '/team' },
  { label: 'Project Estimation', to: '/estimation' },
  { label: 'Cross-Reference', to: '/cross-reference' },
  { label: 'Projects & SOW', to: '/projects' },
  { label: 'Quarter Financials', to: '/financials' },
  { label: 'Admin', to: '/admin' },
];

export interface AppShellProps {
  /** Quarter options for the global period selector (wired later). */
  periodOptions?: PeriodOption[];
  /** Content for the data-status slot in the top bar. */
  statusSlot?: React.ReactNode;
}

export function AppShell({ periodOptions, statusSlot }: AppShellProps) {
  return (
    <div className="shell">
      <aside className="shell__sidebar">
        <div className="shell__brand">
          <span className="shell__brand-name">{APP_NAME}</span>
          <span className="shell__brand-sub">Capacity &amp; Budget</span>
        </div>
        <nav className="shell__nav" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                'shell__nav-link' + (isActive ? ' is-active' : '')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="shell__main">
        <header className="shell__topbar">
          <PeriodSelector options={periodOptions} />
          <div className="shell__topbar-spacer" />
          <div className="shell__status" data-testid="status-slot">
            {statusSlot}
          </div>
        </header>
        <main className="shell__content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AppShell;
