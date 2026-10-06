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

import type { Project } from '@/domain/types';
import { ProjectCard } from './ProjectCard';

export interface ProjectListProps {
  projects: ReadonlyArray<Project>;
  /** True for the ids that are collapsed. The shelf inverts this; see below. */
  isCollapsed: (id: string) => boolean;
  onToggleCollapsed: (id: string) => void;
  /** Omit both to render a list with no merge affordance — the shelf does. */
  isMergeSelected?: (id: string) => boolean;
  onToggleMerge?: (id: string) => void;
  id?: string;
}

export function ProjectList({
  projects,
  isCollapsed,
  onToggleCollapsed,
  isMergeSelected,
  onToggleMerge,
  id,
}: ProjectListProps) {
  return (
    <div className="dm-list" id={id}>
      {projects.map((project) => (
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
        />
      ))}
    </div>
  );
}

export default ProjectList;
