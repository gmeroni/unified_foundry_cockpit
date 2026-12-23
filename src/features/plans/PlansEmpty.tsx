'use client';

// Nothing imported yet: a compact hero and a band with the drop zone for the
// DevOps extract. Rendered by the shell instead of the hero and the views, so this is the whole
// page. The band is the "Plan sources" region e2e/fixtures.ts waits on (the
// live hero holds the same name; see PlansHero). A viewer cannot import, so
// they get the explanation of each export and a line saying who can.

import type { NameRef, TagRule } from '@/domain/plan';
import { PageHero, SectionHead } from '@/components/ui';
import type { PlanSourcesState } from '@/features/plans/state/planSources';
import { ImportDrop } from './ImportDrop';
import { IMPORT_COPY } from './importModel';

export interface PlansEmptyProps {
  canEdit: boolean;
  importSource: PlanSourcesState['importSource'];
  names: readonly NameRef[];
  rules?: readonly TagRule[];
}

export function PlansEmpty({ canEdit, importSource, names, rules = [] }: PlansEmptyProps) {
  return (
    <>
      <PageHero
        register="compact"
        headline="One import turns quotations into a burn."
        lede="Quotations say what was sold. The DevOps extract says how much of it is done."
      />

      <section className="pl-empty page-inset" aria-label="Plan sources">
        <SectionHead
          title="Nothing is imported, so nothing burns yet"
          note="Drop the DevOps extract and every project gets its burn."
        />
        {canEdit ? (
          <div className="pl-drops">
            <ImportDrop kind="devops" importSource={importSource} names={names} rules={rules} />
          </div>
        ) : (
          <>
            <div className="pl-drops">
              <div className="pl-drop pl-drop--static">
                <h3 className="pl-drop__t">{IMPORT_COPY.devops.title}</h3>
                <p className="pl-drop__d">{IMPORT_COPY.devops.says}</p>
              </div>
            </div>
            <p className="pl-empty__foot">An editor imports this file. Ask one to add it.</p>
          </>
        )}
      </section>
    </>
  );
}
