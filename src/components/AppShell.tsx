import { useEffect, useMemo } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { PeriodSelector, type PeriodOption } from './PeriodSelector';
import { usePeriod } from './PeriodProvider';
import { useData, useOrderedQuarters } from '../state/hooks';
import { quarterKeyOf, quarterLabel } from '../engine';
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
  /** Override the computed quarter options (mainly for tests). */
  periodOptions?: PeriodOption[];
  /** Content for the data-status slot in the top bar. */
  statusSlot?: React.ReactNode;
}

export function AppShell({ periodOptions, statusSlot }: AppShellProps) {
  const data = useData();
  const orderedQuarters = useOrderedQuarters();
  const { selectedQuarterKey, setSelectedQuarterKey } = usePeriod();

  const options = useMemo<PeriodOption[]>(
    () =>
      periodOptions ??
      orderedQuarters.map((qk) => ({ key: qk, label: quarterLabel(qk, data.fiscalConfig) })),
    [periodOptions, orderedQuarters, data.fiscalConfig],
  );

  // Default the global quarter: prefer today's quarter if present, else the first.
  useEffect(() => {
    if (options.length === 0) return;
    const keys = options.map((o) => o.key);
    if (selectedQuarterKey && keys.includes(selectedQuarterKey)) return;
    const now = new Date();
    const thisQuarter = quarterKeyOf(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
      data.fiscalConfig,
    );
    setSelectedQuarterKey(keys.includes(thisQuarter) ? thisQuarter : keys[0]);
  }, [options, selectedQuarterKey, setSelectedQuarterKey, data.fiscalConfig]);

  const savedAt = new Date(data.meta.updatedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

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
          <PeriodSelector options={options} />
          <div className="shell__topbar-spacer" />
          <div className="shell__status" data-testid="status-slot">
            {statusSlot ?? (
              <span className="shell__saved" title="Autosaved to this browser">
                Autosaved · {savedAt}
              </span>
            )}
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
