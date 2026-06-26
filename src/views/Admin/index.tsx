import { ToastProvider } from '../../components/ui';
import SkillProfilesSection from './SkillProfilesSection';
import RateCardSection from './RateCardSection';
import FiscalConfigSection from './FiscalConfigSection';
import BusinessDayOverridesSection from './BusinessDayOverridesSection';
import DataSection from './DataSection';
import './admin.css';

export default function Admin() {
  return (
    // Self-contained ToastProvider keeps the view usable both inside the app
    // shell (where an outer provider also exists — nesting is harmless) and when
    // mounted standalone in tests.
    <ToastProvider>
      <section className="admin">
        <h2>Admin</h2>
        <p className="admin__intro">
          Reference data and configuration for the cockpit: skill profiles, rate card, fiscal
          calendar, business-day overrides, and backup / restore.
        </p>

        <SkillProfilesSection />
        <RateCardSection />
        <FiscalConfigSection />
        <BusinessDayOverridesSection />
        <DataSection />
      </section>
    </ToastProvider>
  );
}
