'use client';

// The Plans hero: one claim computed from the projects on screen, three figures,
// and the page's imports (DevOps only while planning is off). heroModel.ts holds every decision; this file lays
// them out.
//
// THE LEDE IS TWO SHORT SENTENCES AT MOST, and the instrument starts right
// under the hero: the "Plan sources" strip is one line, not a band.
//
// THE e2e LANDMARK. e2e/fixtures.ts waits for a region named exactly "Plan
// sources", live and empty. It is the <section> below, which holds the imports
// line and the Import control. PlansEmpty carries the same name for its zones;
// the two never render together (the shell returns one or the other), so the
// page always has exactly one. Do not rename it.
//
// IT SITS UNDER THE <header>, NOT INSIDE IT: PageHero takes figures and two
// actions, not children, and a Menu does not fit a `primary` that is a label.
// Both are direct children of <main>, as the shell requires.

import { PageHero } from '@/components/ui';
import type { PlanSourcesState } from '@/state/planSources';
import { heroClaim, heroEyebrow, heroFigures, heroLede, importLines } from './heroModel';
import { ImportMenu } from './ImportMenu';
import { plansWithoutQuotation } from './linksModel';
import type { PlansModel } from './plansModel';
import type { PlansView } from './plansView';

export interface PlansHeroProps {
  model: PlansModel;
  canEdit: boolean;
  importSource: PlanSourcesState['importSource'];
  onViewChange: (view: PlansView) => void;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function PlansHero({ model, canEdit, importSource, onViewChange }: PlansHeroProps) {
  // The match-a-plan shortcut exists only while plans do.
  const unlinked = model.planning ? plansWithoutQuotation(model) : 0;
  const stale = model.staleLinks.length;
  const match =
    model.planning && canEdit && (unlinked > 0 || stale > 0)
      ? {
          label:
            unlinked > 0
              ? `Match ${count(unlinked, 'unlinked plan')} →`
              : `Review ${count(stale, 'stale link')} →`,
          onClick: () => onViewChange('links'),
        }
      : undefined;

  return (
    <>
      <PageHero
        register="compact"
        eyebrow={heroEyebrow(model)}
        headline={heroClaim(model)}
        lede={heroLede(model)}
        secondary={match}
        figures={heroFigures(model)}
      />

      <section className="pl-sources page-inset" aria-label="Plan sources">
        <p className="pl-sources__line num">
          {importLines(model).map((line, i) => (
            <span className="pl-sources__item" key={line.key}>
              {i > 0 ? <span aria-hidden="true"> · </span> : null}
              {line.label}{' '}
              {line.date ? (
                <>
                  <strong>{line.date}</strong>
                  <span className="pl-sources__file"> ({line.source})</span>
                </>
              ) : (
                <span className="pl-sources__none">not imported</span>
              )}
            </span>
          ))}
        </p>
        {canEdit ? (
          <ImportMenu
            importSource={importSource}
            names={model.names}
            rules={model.rules}
            planning={model.planning}
          />
        ) : null}
      </section>
    </>
  );
}
