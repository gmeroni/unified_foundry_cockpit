'use client';

// Nothing imported yet: a compact hero and a band with the two drop zones.
// Rendered by the shell instead of the hero and the views, so this is the whole
// page. The band is the "Plan sources" region e2e/fixtures.ts waits on (the
// live hero holds the same name; see PlansHero). A viewer cannot import, so
// they get the explanation of each export and a line saying who can.

import type { NameRef, TagRule } from '@/domain/plan';
import { PageHero, SectionHead } from '@/components/ui';
import type { PlanSourcesState } from '@/state/planSources';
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
        headline="Two imports turn quotations into a burn forecast."
        lede="Quotations say what was sold. The two exports say how delivery is going."
      />

      <section className="pl-empty page-inset" aria-label="Plan sources">
        <SectionHead
          title="Nothing is imported, so nothing burns yet"
          note="Drop both files. Either one alone gives half the answer."
        />
        {canEdit ? (
          <div className="pl-drops">
            <ImportDrop kind="plan" importSource={importSource} names={names} rules={rules} />
            <ImportDrop kind="devops" importSource={importSource} names={names} rules={rules} />
          </div>
        ) : (
          <>
            <div className="pl-drops">
              {(['plan', 'devops'] as const).map((kind) => (
                <div className="pl-drop pl-drop--static" key={kind}>
                  <h3 className="pl-drop__t">{IMPORT_COPY[kind].title}</h3>
                  <p className="pl-drop__d">{IMPORT_COPY[kind].says}</p>
                </div>
              ))}
            </div>
            <p className="pl-empty__foot">An editor imports these files. Ask one to add them.</p>
          </>
        )}
      </section>
    </>
  );
}
