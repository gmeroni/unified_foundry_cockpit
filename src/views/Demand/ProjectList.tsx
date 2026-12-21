// A column of project cards, and nothing else.
//
// THE SMALLEST PIECE OF THE SPLIT, AND IT EARNS ITS FILE BY BEING RENDERED
// THREE TIMES: under a section heading, as the flat list a narrow filter
// produces, and on the archived shelf. Those three were three copies of the
// same five-prop `.map()` in the old index.tsx, and the shelf's copy had
// already diverged — it passes no merge handlers, which is correct, but it
// also passed `collapsed` with the opposite polarity and nothing said so.
//
// THE COLUMN IS ONE FLEX STACK AND EVERY CARD IS A STRETCH ITEM OF IT.
// projectSections.css carries the argument: `--pc-cols` sizes the collapsed
// row with `fr` tracks and an `fr` resolves against its own grid's content
// box, so cards line up across sections only while every list has the same
// width. Give one of these a different padding and the rows drift apart
// ACROSS sections while still aligning within each, which reads as a bug in
// one column rather than in the layout.
//
// REORDERING IS SCOPED TO ONE LIST, and this component is where that is true.
// The drag state lives here, so a card dragged out of one section finds no
// drop target in another: the other list's `dragId` is null and it never calls
// `preventDefault` on dragover. Moving a project into another section would be
// a claim about its contract status, which a drag cannot change. The move
// itself is the page's (`onMove`), because it is applied to the global order
// and not to this list; manualOrder.ts says why.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { ID, Project } from '@/domain/types';
import { announce } from '@/components/announce';
import { ProjectCard, type CardReorder } from './ProjectCard';
import { edgeAt, stepTarget, type DropEdge } from './manualOrder';

/** More cards than this flipping in one commit is a bulk change: it snaps. */
const BULK_MIN = 6;
/** A few new cards are an add or a duplicate; more is a filter or a quarter change. */
const ENTER_MAX = 3;
/** Longer than <Collapse>'s slowest backstop (310ms), so every state has settled. */
const SETTLE_MS = 400;

export interface ProjectListProps {
  projects: ReadonlyArray<Project>;
  /** True for the ids that are collapsed. The shelf inverts this; see below. */
  isCollapsed: (id: string) => boolean;
  onToggleCollapsed: (id: string) => void;
  /** Omit both to render a list with no merge affordance — the shelf does. */
  isMergeSelected?: (id: string) => boolean;
  onToggleMerge?: (id: string) => void;
  /**
   * Move `movingId` to just before or after `targetId`. Returns false when that
   * changed nothing. Omit to render a list with no move controls — the shelf.
   */
  onMove?: (movingId: ID, targetId: ID, edge: DropEdge) => boolean;
  id?: string;
}

export function ProjectList({
  projects,
  isCollapsed,
  onToggleCollapsed,
  isMergeSelected,
  onToggleMerge,
  onMove,
  id,
}: ProjectListProps) {
  const [dragId, setDragId] = useState<ID | null>(null);
  const [over, setOver] = useState<{ id: ID; edge: DropEdge } | null>(null);

  // FOCUS FOLLOWS THE MOVED CARD. React reorders keyed siblings by moving DOM
  // nodes, and a focused node that is moved is blurred — so without this a
  // keyboard user pressing "Move down" twice lands on <body> after the first.
  // Restored to the same direction while it is still enabled, and to the other
  // one at the end of the list, where the pressed button has just disabled
  // itself.
  // WHAT CHANGED SINCE THE LAST RENDER, derived during render (the "adjust state
  // when a prop changes" pattern, as <Collapse> does) so the first frame of the
  // change already carries its class.
  //
  //   bulk     more than BULK_MIN cards flipped collapsed/expanded in this
  //            commit (Expand all / Collapse all). `.pc-bulk` (projectSections.css)
  //            turns the transitions off so they snap instead of forty heights
  //            animating at once; <Collapse>'s timer backstop still completes
  //            each one. Held for SETTLE_MS, then dropped.
  //   entering ids that did not exist on the previous render, at most
  //            ENTER_MAX of them: a card that was just added or duplicated
  //            plays `.ui-enter` once. The first render seeds `seen`, so a page
  //            load enters nothing.
  const [seen, setSeen] = useState(
    () => new Map(projects.map((p) => [p.id, isCollapsed(p.id)] as const)),
  );
  const [bulk, setBulk] = useState(false);
  const [entering, setEntering] = useState<ReadonlySet<ID>>(new Set());
  {
    let flipped = 0;
    let added: ID[] = [];
    let changed = seen.size !== projects.length;
    const next = new Map<ID, boolean>();
    for (const p of projects) {
      const c = isCollapsed(p.id);
      next.set(p.id, c);
      const was = seen.get(p.id);
      if (was === undefined) added = [...added, p.id];
      else if (was !== c) flipped += 1;
      if (was !== c) changed = true;
    }
    if (changed) {
      setSeen(next);
      if (flipped > BULK_MIN) setBulk(true);
      setEntering(added.length > 0 && added.length <= ENTER_MAX ? new Set(added) : new Set());
    }
  }
  useEffect(() => {
    if (!bulk && entering.size === 0) return;
    const t = setTimeout(() => {
      setBulk(false);
      setEntering(new Set());
    }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [bulk, entering]);

  const refocus = useRef<{ id: ID; dir: 'up' | 'down' } | null>(null);
  useLayoutEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    const card = document.getElementById(`project-card-${want.id}`);
    const pick = (dir: string) =>
      card?.querySelector<HTMLButtonElement>(`.pc-move__btn[data-dir="${dir}"]:not(:disabled)`);
    (pick(want.dir) ?? pick(want.dir === 'up' ? 'down' : 'up'))?.focus();
  });

  const ids = useMemo(() => projects.map((p) => p.id), [projects]);
  const nameOf = (pid: ID) => projects.find((p) => p.id === pid)?.name ?? '';

  const clearDrag = () => {
    setDragId(null);
    setOver(null);
  };

  const reorderFor = (project: Project, index: number): CardReorder | undefined => {
    if (!onMove) return undefined;
    return {
      canUp: index > 0,
      canDown: index < projects.length - 1,
      onStep: (delta) => {
        const step = stepTarget(ids, project.id, delta);
        if (!step || !onMove(project.id, step.targetId, step.edge)) return;
        refocus.current = { id: project.id, dir: delta < 0 ? 'up' : 'down' };
        announce(
          `Moved ${project.name} ${delta < 0 ? 'above' : 'below'} ${nameOf(step.targetId)}.`,
        );
      },
      onDragStart: (e: DragEvent<HTMLElement>) => {
        setDragId(project.id);
        // Firefox starts no drag without data; the id is also the honest payload.
        e.dataTransfer?.setData('text/plain', project.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        // The whole card as the ghost, not the 15px grip the drag started on.
        const card = e.currentTarget.closest('.project-card');
        if (card && e.dataTransfer?.setDragImage) e.dataTransfer.setDragImage(card, 24, 24);
      },
      onDragEnd: clearDrag,
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (dragId === null || dragId === project.id) return;
        e.preventDefault(); // this is what makes the card a drop target
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const edge = edgeAt(e.clientY, e.currentTarget.getBoundingClientRect());
        if (over?.id !== project.id || over.edge !== edge) setOver({ id: project.id, edge });
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (dragId === null) return;
        e.preventDefault();
        const moving = dragId;
        const edge = over?.id === project.id ? over.edge : 'before';
        clearDrag();
        if (moving === project.id) return;
        if (onMove(moving, project.id, edge)) {
          announce(
            `Moved ${nameOf(moving)} ${edge === 'before' ? 'above' : 'below'} ${project.name}.`,
          );
        }
      },
      dragging: dragId === project.id,
      dropEdge: over?.id === project.id ? over.edge : null,
    };
  };

  return (
    <div className={bulk ? 'dm-list pc-bulk' : 'dm-list'} id={id}>
      {projects.map((project, index) => (
        <ProjectCard
          key={project.id}
          project={project}
          collapsed={isCollapsed(project.id)}
          onToggleCollapsed={() => onToggleCollapsed(project.id)}
          {...(onToggleMerge
            ? {
                mergeSelected: isMergeSelected?.(project.id) ?? false,
                onToggleMerge: () => onToggleMerge(project.id),
              }
            : {})}
          reorder={reorderFor(project, index)}
          entering={entering.has(project.id)}
        />
      ))}
    </div>
  );
}

export default ProjectList;
