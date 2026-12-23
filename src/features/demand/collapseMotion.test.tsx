// The project cards open and close through <Collapse>.
//
// jsdom has no getAnimations, so Collapse snaps: the phase goes straight to
// open/closed in the same commit. That is what lets these assert the END state
// synchronously. What they defend is the wiring, not the easing: the toggle's
// aria-controls must resolve in both states (the id lives on Collapse's wrapper,
// which outlives the close), and a bulk change must leave every card in its
// final state with the `.pc-bulk` snap class on the list.

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@/domain/types';
import { useStore } from '@/state/store';
import { ProjectCard } from './ProjectCard';
import { ProjectList } from './ProjectList';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

describe('a card disclosure', () => {
  it('keeps aria-controls resolving whether the card is open or closed', () => {
    const project = s().data.projects[0]!;
    const { rerender } = render(
      <ProjectCard project={project} collapsed={false} onToggleCollapsed={() => {}} />,
    );
    const toggle = screen.getByRole('button', { name: `Details for ${project.name}` });
    const id = toggle.getAttribute('aria-controls') as string;

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const open = document.getElementById(id);
    expect(open).not.toBeNull();
    expect(open!.querySelector('.stat-strip')).not.toBeNull();

    rerender(<ProjectCard project={project} collapsed onToggleCollapsed={() => {}} />);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const closed = document.getElementById(id);
    expect(closed).not.toBeNull();
    expect(closed!.getAttribute('data-state')).toBe('closed');
    expect(document.querySelector('.stat-strip')).toBeNull();
  });
});

describe('a bulk collapse', () => {
  it('snaps every card closed and marks the list as bulk', () => {
    const base = s().data.projects[0]!;
    const projects: Project[] = Array.from({ length: 9 }, (_, i) => ({
      ...base,
      id: `bulk-${i}`,
      name: `Bulk ${i}`,
    }));
    const props = { projects, onToggleCollapsed: () => {} };
    const { container, rerender } = render(<ProjectList {...props} isCollapsed={() => false} />);
    expect(container.querySelectorAll('.ui-collapse[data-state="open"]')).toHaveLength(9);
    expect(container.querySelector('.pc-bulk')).toBeNull();

    rerender(<ProjectList {...props} isCollapsed={() => true} />);

    expect(container.querySelector('.dm-list')).toHaveClass('pc-bulk');
    expect(container.querySelectorAll('.ui-collapse[data-state="closed"]')).toHaveLength(9);
    expect(container.querySelector('.stat-strip')).toBeNull();
  });

  it('does not mark a single toggle as bulk', () => {
    const base = s().data.projects[0]!;
    const projects: Project[] = Array.from({ length: 9 }, (_, i) => ({
      ...base,
      id: `one-${i}`,
      name: `One ${i}`,
    }));
    const props = { projects, onToggleCollapsed: () => {} };
    const { container, rerender } = render(<ProjectList {...props} isCollapsed={() => false} />);
    rerender(<ProjectList {...props} isCollapsed={(id) => id === 'one-0'} />);
    expect(container.querySelector('.pc-bulk')).toBeNull();
  });
});
