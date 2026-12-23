'use client';

// The two Planning settings pages, as one row of links: Project Planning
// (/timelines/settings: people, areas, budget groups) and Delivery Monitor
// (/plans/settings: the story-point conversion). The workspace bar's single
// "Settings" link lands on one of them (workspaces.ts, `planningSettingsHref`);
// this row is how a person who may open both reaches the other.
//
// LINKS IN A <nav>, NOT A TABLIST, although it borrows the segmented pill. Each
// option is a different PAGE in a different route group (one under the cockpit
// shell, one under the Project Planning shell), so choosing one navigates and the
// arrow-key tab pattern SegSwitch implements would promise panels that are not
// there. The current page carries `aria-current="page"`; `is-active` rides beside
// it only because the forced-colors rule in styles/recipes.css keys on the class.
//
// A BAR OF ONE IS NOT RENDERED. A person who may open only one of the two pages
// is already on it, and a lone pill pointing at the page you are reading is a
// control that does nothing.
//
// WHO SEES WHICH TAB IS A HINT, like every NavPerms value (navPerms.tsx). Both
// pages re-check on the server: /timelines/settings needs Planning settings
// edit, /plans/settings Delivery Monitor view.
//
// NOT IMPORTED BY EITHER VIEW. The route pages compose it (a `tabs` slot on
// PeoplePage, a child of PlansSettings), because a view may not reach into
// another view (eslint.config.js, import/no-restricted-paths).

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useNavPerms } from '@/components/topnav/navPerms';
import { opensPage } from '@/domain/pages';
import {
  DELIVERY_MONITOR_SETTINGS,
  PROJECT_PLANNING_SETTINGS,
} from '@/components/topnav/workspaces';

export function SettingsTabs({ className }: { className?: string }) {
  const perms = useNavPerms();
  const pathname = usePathname() ?? '';

  const tabs: { href: string; label: string }[] = [];
  if (opensPage(perms.pages, 'planning_settings')) {
    tabs.push({ href: PROJECT_PLANNING_SETTINGS, label: 'Project Planning' });
  }
  if (opensPage(perms.pages, 'delivery_monitor')) {
    tabs.push({ href: DELIVERY_MONITOR_SETTINGS, label: 'Delivery Monitor' });
  }
  if (tabs.length < 2) return null;

  return (
    <nav
      className={`seg-switch seg-switch--nav${className ? ` ${className}` : ''}`}
      aria-label="Planning settings"
    >
      {tabs.map((t) => {
        const current = pathname === t.href || pathname.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`seg-switch__opt${current ? ' is-active' : ''}`}
            aria-current={current ? 'page' : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default SettingsTabs;
