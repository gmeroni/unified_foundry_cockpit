// Reordering a project's estimate rows by the grip at the start of each Role
// cell: a drag onto another row, Alt+Up/Down from the focused grip, and the one
// thing the grid must never do — let a row drag reach the project card's drop
// handler around it, which would read as a card move.

import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onAnnounce } from '@/components/announce';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { ProjectEstimateGrid } from './ProjectEstimateGrid';

const s = () => useStore.getState();

let announced: string[] = [];
let unsubscribe: () => void = () => {};
let projectId = '';

beforeEach(() => {
  s().resetToSeed();
  announced = [];
  unsubscribe = onAnnounce((m) => announced.push(m));
  const skill = s().data.skillProfiles[0]!.id;
  projectId = s().addProject('Reorder rows').id;
  for (const label of ['Alpha', 'Bravo', 'Charlie']) s().addEstimateRow(projectId, label, skill);
});
afterEach(() => {
  unsubscribe();
  cleanup();
});

function renderGrid(onCardDrop?: () => void) {
  const project = () => s().data.projects.find((p) => p.id === projectId)!;
  function Live() {
    // Re-read the project from the store on each render, as the card does.
    useStore((st) => st.data);
    return (
      // The card's own drop target, as ProjectCard wires it.
      <section
        onDragOver={(e) => {
          if (onCardDrop) e.preventDefault();
        }}
        onDrop={onCardDrop}
      >
        <ProjectEstimateGrid project={project()} />
      </section>
    );
  }
  return render(
    <SelectedQuarterProvider>
      <Live />
    </SelectedQuarterProvider>,
  );
}

const labels = () =>
  screen.getAllByRole('textbox', { name: /^Role label/ }).map((i) => (i as HTMLInputElement).value);
const grip = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^Reorder ${label} in .* \\(Alt`) });
const rowOf = (label: string) => grip(label).closest('tr')!;

/** jsdom has no DragEvent; clientY is defined on the event by hand. */
function fireDrag(kind: 'dragOver' | 'drop', el: Element, clientY: number) {
  const event = createEvent[kind](el);
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(el, event);
}

describe('estimate row reorder', () => {
  it('drops a dragged row before the row it is released over (upper half)', () => {
    renderGrid();
    expect(labels()).toEqual(['Alpha', 'Bravo', 'Charlie']);

    act(() => {
      fireEvent.dragStart(grip('Charlie'));
    });
    // jsdom rects are zero-sized at 0: clientY < 0 is the upper half.
    fireDrag('dragOver', rowOf('Alpha'), -1);
    expect(rowOf('Alpha').className).toMatch(/estimate-row--drop-before/);
    fireDrag('drop', rowOf('Alpha'), -1);

    expect(labels()).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(announced).toContain('Moved Charlie above Alpha.');
  });

  it('moves a row with Alt+Up / Alt+Down and keeps focus on its grip', () => {
    renderGrid();
    const g = grip('Bravo');
    g.focus();
    fireEvent.keyDown(g, { key: 'ArrowUp', altKey: true });
    expect(labels()).toEqual(['Bravo', 'Alpha', 'Charlie']);
    expect(document.activeElement).toBe(grip('Bravo'));

    fireEvent.keyDown(grip('Bravo'), { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(grip('Bravo'), { key: 'ArrowDown', altKey: true });
    expect(labels()).toEqual(['Alpha', 'Charlie', 'Bravo']);

    // Plain arrows stay the grid's roving navigation, not a move.
    fireEvent.keyDown(grip('Bravo'), { key: 'ArrowUp' });
    expect(labels()).toEqual(['Alpha', 'Charlie', 'Bravo']);
  });

  it("never lets a row drop reach the project card's drop handler", () => {
    const cardDrop = vi.fn();
    renderGrid(cardDrop);

    act(() => {
      fireEvent.dragStart(grip('Alpha'));
    });
    fireDrag('dragOver', rowOf('Charlie'), 1);
    fireDrag('drop', rowOf('Charlie'), 1);

    expect(labels()).toEqual(['Bravo', 'Charlie', 'Alpha']);
    expect(cardDrop).not.toHaveBeenCalled();
  });
});
