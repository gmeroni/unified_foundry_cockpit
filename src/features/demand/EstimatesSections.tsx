// The list, in its three arrangements: grouped, flat, and nothing at all.
//
// SECTIONS ONLY UNDER "ALL PROJECTS", and the reason is that sectioning under a
// narrower filter states two opposite facts about the same card. The Pipeline
// filter admits an uncredited descoped project on purpose — it still reduces
// net pipeline — and filing that project under a "Descoped" heading while the
// dropdown reads "Pipeline (uncontracted)" is the page contradicting its own
// control. A `wo:` filter is a single bucket by definition and would draw three
// empty headings. projectSections.ts carries the partition and the proof it is
// total; this file only decides when to show it.
//
// THE OUT-OF-QUARTER LIST IS NOT COMING BACK. There is no branch here that
// renders a project the quarter scope hid — the model is handed the CONCLUSION
// (`elsewhereJump`) and never the list, so there is nothing for a future edit
// to accidentally map over. quarterScopeEscape.test.tsx is the alarm, and this
// shape is what makes the alarm hard to trip by accident.
//
// THE JUMP IS THE FIRST ACTION, ahead of Clear search, and that ordering is the
// whole point: a search that matched something has not failed, the page is
// merely pointed at the wrong quarter, and the useful move is to go there.
//
// EVERY LIVE LIST CAN BE REORDERED, THE SHELF CANNOT. A move is within the list
// the card is shown in (ProjectList.tsx keeps a drag inside it), and applied to
// the one global order (manualOrder.ts), so a section and the flat list differ
// only in which neighbours a step lands next to.

import { useState } from 'react';
import type { ID, Project } from '@/domain/types';
import { Button, Collapse, EmptyState } from '@/components/ui';
import { ProjectList } from './ProjectList';
import type { ProjectSection } from './projectSections';
import type { DemandModel } from './demandModel';
import type { DropEdge } from './manualOrder';

export interface EstimatesSectionsProps {
  model: DemandModel;
  /** Non-empty only when the page is on "All projects". */
  sections: ReadonlyArray<ProjectSection<Project>>;
  /** Non-empty only when it is not. */
  flatProjects: ReadonlyArray<Project>;
  archivedProjects: ReadonlyArray<Project>;

  isCollapsed: (id: string) => boolean;
  onToggleCollapsed: (id: string) => void;
  isMergeSelected: (id: string) => boolean;
  onToggleMerge: (id: string) => void;
  /** Reorder within a live list. Not offered on the archived shelf. */
  onMove: (movingId: ID, targetId: ID, edge: DropEdge) => boolean;

  /** The three mutually exclusive ways out of an empty page. */
  onJump: (quarter: string) => void;
  onClearSearch: () => void;
  onClearFilter: () => void;
}

export function EstimatesSections(p: EstimatesSectionsProps) {
  const { model } = p;

  // THE SHELF KEEPS ITS OWN EXPANSION SET, and it is the mirror image of the
  // page's: that one lists what is explicitly COLLAPSED (so the default is
  // expanded, seeded shut at mount), this one lists what is explicitly
  // EXPANDED (so the default is collapsed, for ever).
  //
  // Sharing the page's set looked simpler and was wrong. You reach the Archive
  // action by expanding the card, so a just-archived project is by definition
  // NOT in the collapsed set — it would land on the shelf fully open, grid and
  // all, which is the opposite of putting something away.
  const [shelfOpen, setShelfOpen] = useState(false);
  const [shelfExpanded, setShelfExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleShelfExpanded = (id: string) =>
    setShelfExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const jump = model.jumpQuarter;
  const emptyAction = jump ? (
    <Button
      onClick={() => p.onJump(jump)}
      title={`Switch the page to ${jump}, where the match is staffed`}
    >
      Go to {jump}
    </Button>
  ) : model.searching ? (
    <Button variant="secondary" onClick={p.onClearSearch}>
      Clear search
    </Button>
  ) : model.filtered ? (
    <Button variant="secondary" onClick={p.onClearFilter}>
      Clear filter
    </Button>
  ) : undefined;

  return (
    <>
      {model.inView === 0 ? (
        <EmptyState title={model.emptyTitle} hint={model.emptyHint} action={emptyAction} />
      ) : p.sections.length > 0 ? (
        p.sections.map(({ section, label, hint, projects }) => (
          <div key={section} className="dm-sect">
            <div className="dm-sect__h">
              <h3 id={`demand-section-${section}`} className="dm-sect__t">
                {label}
                <span className="dm-sect__c num">{projects.length}</span>
              </h3>
              <p className="dm-sect__d">{hint}</p>
            </div>
            <ProjectList
              projects={projects}
              isCollapsed={p.isCollapsed}
              onToggleCollapsed={p.onToggleCollapsed}
              isMergeSelected={p.isMergeSelected}
              onToggleMerge={p.onToggleMerge}
              onMove={p.onMove}
            />
          </div>
        ))
      ) : (
        <ProjectList
          projects={p.flatProjects}
          isCollapsed={p.isCollapsed}
          onToggleCollapsed={p.onToggleCollapsed}
          isMergeSelected={p.isMergeSelected}
          onToggleMerge={p.onToggleMerge}
          onMove={p.onMove}
        />
      )}

      {/* OUTSIDE the "is the page empty" branch above, on purpose: the shelf
          has to be reachable on a page whose live list is empty, which is
          exactly the page you get after archiving the last of them. */}
      {p.archivedProjects.length > 0 && (
        <div className="dm-sect dm-sect--archived">
          <div className="dm-sect__h">
            <h3 id="demand-section-archived" className="dm-sect__t">
              <button
                type="button"
                className="dm-disclosure"
                aria-expanded={shelfOpen}
                aria-controls="demand-archived-list"
                onClick={() => setShelfOpen((v) => !v)}
              >
                <span
                  className={`dm-disclosure__chevron${shelfOpen ? ' is-open' : ''}`}
                  aria-hidden="true"
                />
                Archived
                <span className="dm-sect__c num">{p.archivedProjects.length}</span>
              </button>
            </h3>
            <p className="dm-sect__d">
              Kept, but out of every figure &mdash; no demand, no cost, no pipeline. Unarchive to
              put one back into the plan.
            </p>
          </div>
          {/* The id is on <Collapse>'s wrapper, which outlives the close, so
              the disclosure's aria-controls resolves in both states. */}
          <Collapse open={shelfOpen} id="demand-archived-list">
            <div className="dm-sect__shelf">
              <ProjectList
                projects={p.archivedProjects}
                isCollapsed={(id) => !shelfExpanded.has(id)}
                onToggleCollapsed={toggleShelfExpanded}
              />
            </div>
          </Collapse>
        </div>
      )}
    </>
  );
}

export default EstimatesSections;
