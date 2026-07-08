import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useData } from '../state/hooks';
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

const NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Cockpit', end: true },
  { to: '/capacity', label: 'Team Capacity' },
  { to: '/demand', label: 'Project Estimates' },
  { to: '/contract', label: 'Contract & SOW' },
  { to: '/data', label: 'Data & Settings' },
];

export function AppShell() {
  const period = useData().period;
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="shell__side glass">
        <div className="shell__brand">
          <span className="shell__mark" aria-hidden="true" />
          <div className="shell__brandtext">
            <strong>Unified Foundry</strong>
            <span>Resource &amp; Contract Cockpit</span>
          </div>
        </div>
        <nav className="shell__nav" aria-label="Sections">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `shell__link${isActive ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="shell__side-foot">
          <span className="shell__badge num">{period.label}</span>
        </div>
      </aside>

      <div className="shell__main">
        <header className="shell__topbar glass">
          <span className="shell__quarter num">{period.label}</span>
          <button
            type="button"
            className="shell__theme"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </header>
        <main className="shell__content" id="main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
