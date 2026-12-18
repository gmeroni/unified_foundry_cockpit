'use client';

// Nothing imported yet: a compact hero and a band with the drop zone(s): the
// DevOps extract, and the plan export too while planning is on (plansFeatures.ts).
// Rendered by the shell instead of the hero and the views, so this is the whole
// page. The band is the "Plan sources" region e2e/fixtures.ts waits on (the
// live hero holds the same name; see PlansHero). A viewer cannot import, so
// they get the explanation of each export and a line saying who can.

import type { NameRef, TagRule } from '@/domain/plan';
import { PageHero, SectionHead } from '@/components/ui';
import type { PlanSourcesState } from '@/state/planSources';
import { ImportDrop } from './ImportDrop';
import { IMPORT_COPY } from './importModel';
import { PLANNING_ENABLED } from './plansFeatures';

export interface PlansEmptyProps {
  canEdit: boolean;
  importSource: PlanSourcesState['importSource'];
  names: readonly NameRef[];
  rules?: readonly TagRule[];
  /** Offer the plan export too. Defaults to the build's flag. */
  planning?: boolean;
}

export function PlansEmpty({
  canEdit,
  importSource,
  names,
  rules = [],
  planning = PLANNING_ENABLED,
}: PlansEmptyProps) {
  const kinds = planning ? (['plan', 'devops'] as const) : (['devops'] as const);
  return (
    <>
      <PageHero
        register="compact"
        headline={
          planning
            ? 'Two imports turn quotations into a burn forecast.'
            : 'One import turns quotations into a burn.'
        }
        lede={
          planning
            ? 'Quotations say what was sold. The two exports say how delivery is going.'
            : 'Quotations say what was sold. The DevOps extract says how much of it is done.'
        }
      />

      <section className="pl-empty page-inset" aria-label="Plan sources">
        <SectionHead
          title="Nothing is imported, so nothing burns yet"
          note={
            planning
              ? 'Drop both files. Either one alone gives half the answer.'
              : 'Drop the DevOps extract and every project gets its burn.'
          }
        />
        {canEdit ? (
          <div className="pl-drops">
            {kinds.map((kind) => (
              <ImportDrop
                key={kind}
                kind={kind}
                importSource={importSource}
                names={names}
                rules={rules}
              />
            ))}
          </div>
        ) : (
          <>
            <div className="pl-drops">
              {kinds.map((kind) => (
                <div className="pl-drop pl-drop--static" key={kind}>
                  <h3 className="pl-drop__t">{IMPORT_COPY[kind].title}</h3>
                  <p className="pl-drop__d">{IMPORT_COPY[kind].says}</p>
                </div>
              ))}
            </div>
            <p className="pl-empty__foot">
              {planning
                ? 'An editor imports these files. Ask one to add them.'
                : 'An editor imports this file. Ask one to add it.'}
            </p>
          </>
        )}
      </section>
    </>
  );
}
