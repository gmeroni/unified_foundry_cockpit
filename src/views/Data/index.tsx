// Data & Settings view: the admin surface for the Q3.26 cockpit — skill
// profiles, the rate card, business-day overrides, the SOW registry, and
// whole-dataset import/export/reset. Each section is a self-contained
// `.card.glass` panel; this file only composes them in a single stack.

import './data.css';
import { SkillProfilesPanel } from './SkillProfilesPanel';
import { RateConfigPanel } from './RateConfigPanel';
import { BusinessDaysPanel } from './BusinessDaysPanel';
import { SowRegistryPanel } from './SowRegistryPanel';
import { DataToolbar } from './DataToolbar';

export function Data() {
  return (
    <div className="data-view">
      <header className="data-view__header">
        <h1>Data &amp; Settings</h1>
        <p className="data-view__hint">
          Configure the skills, rate card, calendar, and contracts behind the
          Q3.26 cockpit, or manage the underlying dataset.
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
