import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { GearIcon } from './ui';
import { QuarterPicker } from './QuarterPicker';
import { useSelectedQuarter } from '../state/quarter';
import './AppShell.css';

type Theme = 'light' | 'dark';
const THEME_KEY = 'ufrm:theme';

function initialTheme(): Theme {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

// Primary sections only. Data & Settings is intentionally absent here — it's an
// admin surface reached via the gear button on the right of the nav (see below).
const NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Cockpit', end: true },
  { to: '/capacity', label: 'Team Capacity' },
  { to: '/demand', label: 'Project Estimates' },
  { to: '/contract', label: 'Contract & SOW' },
];

// The selected quarter only drives these views; elsewhere the picker is a quiet,
// non-interactive indicator (Contract shows every quarter; Data has no quarter).
const QUARTER_DRIVEN = new Set(['/', '/capacity', '/demand']);

export function AppShell() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();
  const { pathname } = useLocation();
  const quarterActive = QUARTER_DRIVEN.has(pathname);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      {/* One cohesive top bar: brand · sections · quarter · admin · theme. */}
      <header className="topnav glass">
        <div className="topnav__brand">
          <span className="topnav__mark" aria-hidden="true" />
          <div className="topnav__brandtext">
            <strong>Unified Foundry</strong>
            <span>Resource &amp; Contract Cockpit</span>
          </div>
        </div>

        <nav className="topnav__nav" aria-label="Sections">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `topnav__link${isActive ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topnav__tools">
          <QuarterPicker
            value={selectedQuarter}
            options={availableQuarters}
            onChange={setSelectedQuarter}
            disabled={!quarterActive}
          />
          <NavLink
            to="/data"
            className={({ isActive }) => `topnav__admin${isActive ? ' is-active' : ''}`}
            aria-label="Data & Settings"
            title="Data &amp; Settings"
          >
            <GearIcon />
          </NavLink>
          <button
            type="button"
            className="topnav__theme"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      <main className="shell__content" id="main">
        <Outlet />
      </main>
    </div>
  );
}
