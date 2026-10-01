'use client';

// Data & Settings view: the admin surface for the Q3.26 cockpit — skill
// profiles, the rate card, business-day overrides, the SOW registry, and
// whole-dataset import/export/reset. Each section is a self-contained
// `.card.panel` panel; this file only composes them in a single stack.

import { SkillProfilesPanel } from './SkillProfilesPanel';
import { RateConfigPanel } from './RateConfigPanel';
import { BusinessDaysPanel } from './BusinessDaysPanel';
import { SowRegistryPanel } from './SowRegistryPanel';
import { DataToolbar } from './DataToolbar';

export function Data() {
  return (
    // `.meas` is the shared 1240 measure for a page of reference tables and
    // forms (styles/app.css). It replaces the 880 this view used to cap itself
    // at, which was a number only this sheet knew about.
    <div className="data-view meas">
      <header className="data-view__header">
        <h1>Data &amp; Settings</h1>
        <p className="data-view__hint">
          Configure the skills, rate card, calendar, and contracts behind the cockpit, or manage the
          underlying dataset.
        </p>
      </header>
      <div className="data-view__stack">
        <SkillProfilesPanel />
        <RateConfigPanel />
        <BusinessDaysPanel />
        <SowRegistryPanel />
        <DataToolbar />
      </div>
    </div>
  );
}

export default Data;
