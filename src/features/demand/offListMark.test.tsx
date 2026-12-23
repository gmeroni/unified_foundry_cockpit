// The off-list mark on a project card, in both states, and the name input's
// suggestions. The seed puts seven of its eight project names on the list and
// leaves "Harbour Onboarding" off, so both sides are on the committed data.
//
// jsdom applies no stylesheet: this proves what is rendered and what it says,
// not how it paints. The paint is in the PR's screenshots, light and dark.

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@/domain/types';
import { useStore } from '@/state/store';
import { ProjectCard } from './ProjectCard';
import { PROJECT_NAME_LIST_ID } from './offListNote';

const s = () => useStore.getState();
const byName = (name: string): Project => s().data.projects.find((p) => p.name === name)!;

beforeEach(() => {
  s().resetToSeed();
});

describe('the off-list mark', () => {
  it('marks the collapsed card whose name is off the list, with the reason in words', () => {
    render(
      <ProjectCard project={byName('Harbour Onboarding')} collapsed onToggleCollapsed={() => {}} />,
    );
    const heading = document.querySelector('.pc-sum__name') as HTMLElement;
    const mark = heading.querySelector('.offlist-mark') as HTMLElement;
    expect(mark).toBeTruthy();
    expect(mark.getAttribute('title')).toMatch(/^Not a standard project name\./);
    expect(screen.getByText(/^Not a standard project name\./).className).toBe('dm-sr');
  });

  it('leaves a card on a standard name unmarked', () => {
    render(
      <ProjectCard
        project={byName('Atlas Consolidation')}
        collapsed
        onToggleCollapsed={() => {}}
      />,
    );
    expect(document.querySelector('.offlist-mark')).toBeNull();
  });

  it('suggests the standard name a tranche-suffixed one starts with', () => {
    const atlas = byName('Atlas Consolidation');
    s().updateProject(atlas.id, { name: 'Atlas Consolidation - Q4.26' });
    render(
      <ProjectCard
        project={byName('Atlas Consolidation - Q4.26')}
        collapsed
        onToggleCollapsed={() => {}}
      />,
    );
    expect(document.querySelector('.offlist-mark')?.getAttribute('title')).toBe(
      'Not a standard project name. The standard name is probably “Atlas Consolidation”.',
    );
  });

  it('marks nothing while the list is empty', () => {
    for (const n of s().data.projectNames) s().removeProjectName(n.id);
    render(
      <ProjectCard project={byName('Harbour Onboarding')} collapsed onToggleCollapsed={() => {}} />,
    );
    expect(document.querySelector('.offlist-mark')).toBeNull();
  });

  it('marks the expanded header too, and points the name input at the shared list', () => {
    render(
      <ProjectCard
        project={byName('Harbour Onboarding')}
        collapsed={false}
        onToggleCollapsed={() => {}}
      />,
    );
    const title = document.querySelector('.attr-bar__title') as HTMLElement;
    expect(title.querySelector('.offlist-mark')).toBeTruthy();
    const input = title.querySelector('.attr-bar__name') as HTMLInputElement;
    expect(input.getAttribute('list')).toBe(PROJECT_NAME_LIST_ID);
    expect(input.getAttribute('autocomplete')).toBe('off');
  });
});
