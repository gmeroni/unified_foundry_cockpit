'use client';

// Delivery Monitor's settings page, /plans/settings: the story-point conversion,
// the one setting the burn reads that is not an import or a tag rule. It was the
// third panel of Data & Settings, which is Financials' page now; the factor is a
// delivery setting, so it moved to the workspace that reads it.
//
// THE H1 IS "Planning settings", NOT A CLAIM, and that is deliberate against
// PageHero's own rule. This page and Project Planning's (/timelines/settings) are
// the two halves of one Settings link, so they share one title and the row of
// tabs under it says which half you are on. The eyebrow names the half for a
// reader who may open only this one, whose row is not rendered.
//
// THIS VIEW IS THE FRAME, NOT THE CONTENTS. The route passes the tabs
// (components/topnav/SettingsTabs.tsx) and the panel
// (features/data/DevopsConversionPanel.tsx) as children, because a view may not
// reach into another view (eslint.config.js, import/no-restricted-paths). The
// panel reads and writes `deliveryConfig.mdPerSp` through Delivery Monitor's feed,
// which app/(monitor)/monitor-root.tsx provides to both Monitor pages.
//
// `.meas` AND `.data-col` FOR THE COLUMN, the Data page's own measure and stack:
// the panel is a `.dpanel` styled by features/data/data.css, and a one-field form
// stretched to the container would put its help line a long way from its input.
// `.meas` is what the hero-to-block rhythm rule (components/ui/page.css) keys on.

import type { ReactNode } from 'react';
import { PageHero } from '@/components/ui';

export interface PlansSettingsProps {
  /** The tabs, then the panels, in page order. Composed by the route. */
  children: ReactNode;
}

export function PlansSettings({ children }: PlansSettingsProps) {
  return (
    <>
      <PageHero
        eyebrow="Delivery Monitor"
        headline="Planning settings"
        lede="Delivery Monitor reads DevOps effort in story points and the quotations in man-days. The factor below is what makes the two compare."
      />
      <div className="meas data-col page-inset">{children}</div>
    </>
  );
}

export default PlansSettings;
