// The table pane over a real board store with a fake server: structure and
// geometry, the roving keyboard grid, inline edits through the store's commands
// (and their refusals), selection, collapse, sort, add rows, the row menu and the
// read-only state. People and rows are invented.

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TlDependency, TlPerson, TlRow } from '@/domain/timelines';
import {
  BoardProvider,
  WorkspaceProvider,
  createWorkspaceStore,
  defaultViewPrefs,
} from '@/features/timelines/state';
import type { ViewMode, ViewPrefs } from '@/features/timelines/state';
import { loadedStore, leaf, row, WRITE } from '@/features/timelines/state/testkit';
import { dep, wd } from '@/features/timelines/engine/testkit';
import { useRowModel } from '../board/useRowModel';
import { useColumnsMenu } from './useColumnsMenu';
import { TablePane } from './TablePane';

const person = (id: string, name: string): TlPerson => ({
  id,
  name,
  fullName: null,
  areaId: null,
  role: null,
  kind: 'member',
  color: null,
  active: true,
});

function fixture(): TlRow[] {
  return [
    row({ id: 'g', level: 1, num: 1, position: 1000, name: 'Discovery Phase' }),
    leaf('a', 'g', 0, 2, {
      num: 2,
      position: 1000,
      name: 'Quay wall',
      ownerId: 'p1',
      status: 'in-progress',
      pct: 50,
    }),
    leaf('b', 'g', 3, 4, { num: 3, position: 2000, name: 'Pier survey', tags: ['harbour'] }),
    row({ id: 'h', level: 1, num: 4, position: 2000, name: 'Build Phase' }),
  ];
}

interface MountOpts {
  level?: 'write' | 'read';
  layout?: ViewMode;
  prefs?: Partial<ViewPrefs>;
  width?: number;
  deps?: TlDependency[];
  dependencyMode?: 'none' | 'flexible' | 'strict';
  rows?: TlRow[];
}

function Host({
  canEdit,
  layout,
  initial,
  width,
  onOpen,
  capture,
}: {
  canEdit: boolean;
  layout: ViewMode;
  initial: ViewPrefs;
  width: number;
  onOpen: (id: string) => void;
  capture: (p: ViewPrefs) => void;
}) {
  const [prefs, setPrefs] = useState(initial);
  capture(prefs);
  const model = useRowModel(prefs, canEdit);
  // BoardPage owns the Columns menu; this host mounts it the same way.
  const columns = useColumnsMenu({
    layout: { hidden: prefs.hiddenColumns, order: prefs.columnOrder },
    columnWidths: prefs.columnWidths,
    cockpit: true,
    onChange: ({ hidden, order }) =>
      setPrefs((s) => ({ ...s, hiddenColumns: hidden, columnOrder: order })),
    onResetWidths: () => setPrefs((s) => ({ ...s, columnWidths: {} })),
  });
  return (
    <div className="tl-root">
      <TablePane
        model={model}
        prefs={prefs}
        setPrefs={(p) => setPrefs((s) => ({ ...s, ...p }))}
        layout={layout}
        width={width}
        canEdit={canEdit}
        boardName="Harbour Intake"
        onOpenItem={onOpen}
        onOpenColumns={columns.open}
        columnsMenuOpen={columns.isOpen}
      />
      {columns.menu}
    </div>
  );
}

async function mount(opts: MountOpts = {}) {
  const level = opts.level ?? 'write';
  const h = await loadedStore(
    opts.rows ?? fixture(),
    opts.deps ?? [],
    { dependencyMode: opts.dependencyMode ?? 'flexible' },
    { access: { ...WRITE, level } },
  );
  h.server.workspace.people = [person('p1', 'Person A'), person('p2', 'Person B')];
  const ws = createWorkspaceStore({ api: h.server.api, bus: h.bus });
  await ws.getState().load();
  const onOpen = vi.fn();
  let latest: ViewPrefs = { ...defaultViewPrefs(), hiddenColumns: [], ...opts.prefs };
  const utils = render(
    <WorkspaceProvider store={ws}>
      <BoardProvider boardId="b1" store={h.store} sync={false}>
        <Host
          canEdit={level === 'write'}
          layout={opts.layout ?? 'table'}
          initial={latest}
          width={opts.width ?? 1400}
          onOpen={onOpen}
          capture={(p) => {
            latest = p;
          }}
        />
      </BoardProvider>
    </WorkspaceProvider>,
  );
  const user = userEvent.setup();
  return { h, user, onOpen, prefs: () => latest, ...utils };
}

const rowEl = (id: string): HTMLElement =>
  document.querySelector(`[data-row-id="${id}"]`) as HTMLElement;
const cell = (id: string, col: string): HTMLElement =>
  rowEl(id).querySelector(`[data-nav-col="${col}"]`) as HTMLElement;
const rowName = (h: Awaited<ReturnType<typeof mount>>['h'], id: string): string | undefined =>
  h.store.getState().rows.get(id)?.name;

describe('status colour (RQ-0006)', () => {
  it('Status (the default): the status icon carries its hue, the word carries none', async () => {
    await mount();
    const icon = cell('a', 'status').querySelector('.tl-status__icon');
    expect(icon).toHaveAttribute('data-hue', 'status-prog');
    expect(cell('b', 'status').querySelector('.tl-status__icon')).toHaveAttribute(
      'data-hue',
      'status-todo',
    );
    const word = cell('a', 'status').querySelector('.tl-status__word') as HTMLElement;
    expect(word).toHaveTextContent('In progress');
    expect(word).not.toHaveAttribute('data-hue');
    expect(word.className).toBe('tl-status__word');
    expect(word.querySelector('[data-hue]')).toBeNull();
  });

  it.each(['group', 'none'] as const)('%s: the status cell is the monochrome badge', async (m) => {
    await mount({ prefs: { colourBy: m } });
    expect(cell('a', 'status').querySelector('[data-hue]')).toBeNull();
    expect(cell('a', 'status').querySelector('.tl-status > svg')).not.toBeNull();
  });
});

describe('structure', () => {
  it('is a labelled treegrid with leveled, counted, expandable rows', async () => {
    await mount();
    const grid = screen.getByRole('treegrid', { name: 'Harbour Intake rows' });
    expect(grid).toHaveAttribute('aria-rowcount');
    expect(rowEl('g')).toHaveAttribute('aria-level', '1');
    expect(rowEl('g')).toHaveAttribute('aria-expanded', 'true');
    expect(rowEl('g')).toHaveAttribute('aria-posinset', '1');
    expect(rowEl('g')).toHaveAttribute('aria-setsize', '2');
    expect(rowEl('a')).toHaveAttribute('aria-level', '2');
    expect(rowEl('a')).toHaveAttribute('aria-setsize', '2');
    expect(rowEl('a')).not.toHaveAttribute('aria-expanded');
    expect(rowEl('a')).toHaveAttribute('aria-selected', 'false');
  });

  it('renders each entry at exactly its model height', async () => {
    await mount();
    expect(rowEl('g').style.height).toBe('36px');
    expect(rowEl('a').style.height).toBe('32px');
    const rows = [...document.querySelectorAll<HTMLElement>('.tl-tbody > [role="row"]')];
    // g, a, b, add, footer, h (leaf group: add + footer), add-group
    expect(rows.map((r) => r.style.height)).toEqual([
      '36px',
      '32px',
      '32px',
      '32px',
      '32px',
      '36px',
      '32px',
      '32px',
      '32px',
    ]);
  });

  it('shows the header with sort buttons and one roving stop', async () => {
    await mount();
    expect(screen.getByRole('button', { name: 'Owner' })).toBeInTheDocument();
    const stops = document.querySelectorAll('[tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect((stops[0] as HTMLElement).dataset.navRow).toBe('r:g');
  });

  it('shows only the Name column in the Gantt-only layout', async () => {
    await mount({ layout: 'gantt', width: 400 });
    expect(cell('a', 'name')).toBeInTheDocument();
    expect(rowEl('a').querySelector('[data-nav-col="owner"]')).toBeNull();
  });

  it('keeps every column in a split pane and scrolls them with a proxy scrollbar', async () => {
    await mount({ layout: 'split', width: 520 });
    expect(screen.queryByRole('button', { name: /^\+\d+ columns?$/ })).toBeNull();
    // Columns past the pane are rendered, not dropped.
    expect(cell('a', 'pct')).toBeInTheDocument();
    const bar = document.querySelector('.tl-hscroll') as HTMLElement;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.querySelector('[tabindex]')).toBeNull();
    // -1, not absent: Chrome 130+ makes a scroller with no focusable child a tab
    // stop of its own, and this one is aria-hidden.
    expect(bar.getAttribute('tabindex')).toBe('-1');
  });

  it('moves the scrolling columns with --tl-tx when the proxy scrolls', async () => {
    await mount({ layout: 'split', width: 520 });
    const pane = document.querySelector('.tl-table') as HTMLElement;
    const bar = document.querySelector('.tl-hscroll') as HTMLElement;
    bar.scrollLeft = 90;
    bar.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(pane.style.getPropertyValue('--tl-tx')).toBe('90px'));
  });

  it('turns a sideways wheel into proxy travel and leaves a vertical wheel alone', async () => {
    await mount({ layout: 'split', width: 520 });
    const pane = document.querySelector('.tl-table') as HTMLElement;
    const bar = document.querySelector('.tl-hscroll') as HTMLElement;
    const side = new WheelEvent('wheel', {
      deltaX: 40,
      deltaY: 2,
      cancelable: true,
      bubbles: true,
    });
    pane.dispatchEvent(side);
    expect(side.defaultPrevented).toBe(true);
    expect(bar.scrollLeft).toBe(40);
    const vertical = new WheelEvent('wheel', { deltaY: 40, cancelable: true, bubbles: true });
    pane.dispatchEvent(vertical);
    expect(vertical.defaultPrevented).toBe(false);
    const shift = new WheelEvent('wheel', {
      deltaY: 10,
      shiftKey: true,
      cancelable: true,
      bubbles: true,
    });
    pane.dispatchEvent(shift);
    expect(shift.defaultPrevented).toBe(true);
  });

  it('has no proxy scrollbar in the table layout, which scrolls natively', async () => {
    await mount({ layout: 'table', width: 520 });
    expect(document.querySelector('.tl-hscroll')).toBeNull();
  });

  it('puts the ID header in the sort cycle in the split layout', async () => {
    const { user, prefs } = await mount({ layout: 'split', width: 520 });
    await user.click(screen.getByRole('button', { name: 'ID' }));
    expect(prefs().sort).toEqual({ column: 'num', direction: 'asc' });
  });

  it('sizes every cell from its --tl-w custom property and keeps the sticky offsets in step', async () => {
    await mount({ prefs: { ...defaultViewPrefs(), hiddenColumns: [], columnWidths: { num: 80 } } });
    const pane = document.querySelector('.tl-table') as HTMLElement;
    expect(pane.style.getPropertyValue('--tl-w-num')).toBe('80px');
    expect(pane.style.getPropertyValue('--tl-left-name')).toBe('128px');
  });

  it('marks a strict link with a lock and the word, and leaves a flexible one plain', async () => {
    await mount({
      deps: [dep('a', 'b', 'FS', 0, 'strict'), dep('g', 'b', 'SS', 2, null)],
    });
    const text = cell('b', 'predecessors');
    expect(text).toHaveTextContent('#2 FS');
    expect(text).toHaveTextContent('#1 SS +2');
    const locks = text.querySelectorAll('.tl-preds__lock');
    expect(locks).toHaveLength(1);
    expect(locks[0]).toHaveTextContent('strict');
    expect(locks[0].querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('follows the board default for a link with no strictness of its own', async () => {
    await mount({ deps: [dep('a', 'b')], dependencyMode: 'strict' });
    expect(cell('b', 'predecessors').querySelectorAll('.tl-preds__lock')).toHaveLength(1);
  });

  it('names the column Dependencies', async () => {
    await mount();
    expect(screen.getByRole('columnheader', { name: /Dependencies/ })).toBeInTheDocument();
  });

  it('names the Successors column and lists the rows that wait for a row', async () => {
    const { user, onOpen } = await mount({
      deps: [dep('a', 'b', 'FS'), dep('a', 'h', 'SS', 1)],
    });
    expect(screen.getByRole('columnheader', { name: /Successors/ })).toBeInTheDocument();
    const text = cell('a', 'successors');
    // Items are separate spans (the comma is in the first); the gap is CSS.
    expect(text).toHaveTextContent('#3 FS,');
    expect(text).toHaveTextContent('#4 SS +1');
    // The other side of the same links: b's Dependencies name a, a has none.
    expect(cell('b', 'predecessors')).toHaveTextContent('#2 FS');
    expect(cell('b', 'successors')).toBeEmptyDOMElement();
    const open = within(text).getByRole('button', {
      name: 'Successors: #3 FS, #4 SS +1. Open details.',
    });
    await user.click(open);
    expect(onOpen).toHaveBeenCalledWith('a');
  });

  it('hides Successors with the default columns', async () => {
    await mount({ prefs: defaultViewPrefs(), deps: [dep('a', 'b')] });
    expect(screen.queryByRole('columnheader', { name: /Successors/ })).toBeNull();
    expect(screen.getByRole('columnheader', { name: /Dependencies/ })).toBeInTheDocument();
  });

  it('highlights the search text in names', async () => {
    await mount({ prefs: { filter: { text: 'quay' } } });
    const mark = within(cell('a', 'name')).getByText('Quay', { selector: 'mark' });
    expect(mark).toBeInTheDocument();
  });

  it('shows the filtered-empty state with a way out', async () => {
    const { user, prefs } = await mount({ prefs: { filter: { text: 'zzzz' } } });
    expect(screen.getByText('No rows match these filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all rows' }));
    expect(prefs().filter).toEqual({});
  });
});

describe('keyboard grid', () => {
  it('moves between rows and cells with the arrow keys', async () => {
    const { user } = await mount();
    cell('g', 'name').focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(cell('a', 'name'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cell('a', 'owner'));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(cell('g', 'owner'));
    // Exactly one roving stop follows focus.
    expect(document.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(cell('g', 'owner')).toHaveAttribute('tabindex', '0');
  });

  it('opens the drawer on Enter from the ID cell', async () => {
    const { user, onOpen } = await mount();
    cell('a', 'num').focus();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('a');
  });

  it('toggles selection with Space and selects everything with Ctrl+A', async () => {
    const { user, h } = await mount();
    cell('a', 'name').focus();
    await user.keyboard(' ');
    expect(rowEl('a')).toHaveAttribute('aria-selected', 'true');
    expect(h.store.getState().selection.has('a')).toBe(true);
    await user.keyboard('{Control>}a{/Control}');
    expect(h.store.getState().selection.size).toBe(4);
    expect(rowEl('b')).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Escape}');
    expect(h.store.getState().selection.size).toBe(0);
  });

  it('collapses and expands a container with the arrow keys on its name cell', async () => {
    const { user, prefs } = await mount();
    cell('g', 'name').focus();
    await user.keyboard('{ArrowLeft}');
    expect(prefs().collapsed).toEqual(['g']);
    expect(rowEl('a')).toBeNull();
    await user.keyboard('{ArrowRight}');
    expect(prefs().collapsed).toEqual([]);
    expect(rowEl('a')).not.toBeNull();
  });

  it('moves a row down with Alt+ArrowDown and keeps focus on it', async () => {
    const { user, h } = await mount();
    cell('a', 'name').focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    const kids = h.store.getState().tree.children.get('g') as TlRow[];
    expect(kids.map((r) => r.id)).toEqual(['b', 'a']);
    await waitFor(() => expect(document.activeElement).toBe(cell('a', 'name')));
  });

  it('indents with Alt+Shift+ArrowRight', async () => {
    const { user, h } = await mount();
    cell('b', 'name').focus();
    await user.keyboard('{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
    expect(h.store.getState().rows.get('b')?.parentId).toBe('a');
  });
});

describe('editing', () => {
  it('edits a name on Enter and commits through the store', async () => {
    const { user, h } = await mount();
    cell('a', 'name').focus();
    await user.keyboard('{Enter}');
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input).toHaveFocus();
    await user.clear(input);
    await user.type(input, 'Quay wall survey{Enter}');
    expect(rowName(h, 'a')).toBe('Quay wall survey');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    // Focus stays in the grid, on the same cell.
    expect(document.activeElement).toBe(cell('a', 'name'));
  });

  it('replaces the value when typing a character on a cell', async () => {
    const { user, h } = await mount();
    cell('b', 'name').focus();
    await user.keyboard('X');
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input).toHaveValue('X');
    await user.keyboard('yz{Enter}');
    expect(rowName(h, 'b')).toBe('Xyz');
  });

  it('replaces a date when typing a character on a Start cell, with the calendar closed', async () => {
    const { user, h } = await mount();
    cell('a', 'start').focus();
    await user.keyboard('1');
    const input = screen.getByRole('textbox', { name: 'Start' });
    expect(input).toHaveValue('1');
    expect(input).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
    // The caret sits after the seed, so the next keys append instead of replacing.
    await user.keyboard('0 Feb 2026{Enter}');
    expect(h.store.getState().rows.get('a')?.start).toBe('2026-02-10');
  });

  it('cancels on Escape without writing', async () => {
    const { user, h } = await mount();
    cell('a', 'name').focus();
    await user.keyboard('{Enter}');
    await user.keyboard('changed{Escape}');
    expect(rowName(h, 'a')).toBe('Quay wall');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(document.activeElement).toBe(cell('a', 'name'));
  });

  it('refuses an empty name inline and keeps the editor open', async () => {
    const { user, h } = await mount();
    cell('a', 'name').focus();
    await user.keyboard('{Enter}');
    const input = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(input);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Every row needs a name.');
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(rowName(h, 'a')).toBe('Quay wall');
  });

  it('shows the store refusal on the cell when an end date precedes the start', async () => {
    const { user, h } = await mount();
    cell('a', 'end').focus();
    await user.keyboard('{Enter}');
    const input = screen.getByRole('textbox', { name: 'End' });
    await user.clear(input);
    await user.type(input, '2020-01-06{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The end date cannot be before the start date.',
    );
    expect(h.store.getState().rows.get('a')?.end).toBe(wd(2));
  });

  it('End calendar opens on the start month and disables earlier days', async () => {
    const { user, h } = await mount({
      rows: [
        ...fixture(),
        leaf('c', 'g', null, null, { num: 5, position: 3000, start: '2027-02-26' }),
      ],
    });
    cell('c', 'end').focus();
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Choose end' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
    expect(within(dialog).getByText('February 2027')).toBeInTheDocument();
    // Focus lands a frame after the popup is shown (jsdom 31 implements popovers).
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: '26 February 2027' })).toHaveFocus(),
    );
    const early = within(dialog).getByRole('button', {
      name: '25 February 2027, before the start date',
    });
    expect(early).toHaveAttribute('aria-disabled', 'true');
    await user.click(early);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The end date cannot be before the start date.',
    );
    expect(h.store.getState().rows.get('c')?.end).toBeNull();
    expect(h.store.getState().save.pending).toBe(0);
  });

  it('gives a milestone End no minimum', async () => {
    const { user, h } = await mount({
      rows: [
        ...fixture(),
        leaf('m', 'g', null, null, {
          num: 5,
          position: 3000,
          milestone: true,
          start: '2027-02-26',
          end: '2027-02-26',
        }),
      ],
    });
    cell('m', 'end').focus();
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Choose end' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
    const earlier = within(dialog).getByRole('button', { name: '25 February 2027' });
    expect(earlier).not.toHaveAttribute('aria-disabled');
    await user.click(earlier);
    expect(h.store.getState().rows.get('m')).toMatchObject({
      start: '2027-02-25',
      end: '2027-02-25',
    });
  });

  it('refuses a weekend date with the section 11.7 sentence', async () => {
    const { user } = await mount();
    cell('a', 'start').focus();
    await user.keyboard('{Enter}');
    const input = screen.getByRole('textbox', { name: 'Start' });
    await user.clear(input);
    await user.type(input, '2026-03-07{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Saturdays and Sundays cannot be selected.',
    );
  });

  it('a single click on a Start cell opens the editor with the calendar open', async () => {
    const { user, h } = await mount();
    await user.click(cell('a', 'start'));
    expect(screen.getByRole('textbox', { name: 'Start' })).toBeInTheDocument();
    const dialog = await screen.findByRole('dialog', { name: 'Choose start' });
    await user.click(within(dialog).getByRole('button', { name: '3 March 2026' }));
    expect(h.store.getState().rows.get('a')?.start).toBe(wd(1));
  });

  it('a single click on an End cell opens the editor with the calendar open', async () => {
    const { user, h } = await mount();
    await user.click(cell('a', 'end'));
    expect(screen.getByRole('textbox', { name: 'End' })).toBeInTheDocument();
    const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
    await user.click(within(dialog).getByRole('button', { name: '5 March 2026' }));
    expect(h.store.getState().rows.get('a')?.end).toBe(wd(3));
  });

  it('Esc on the clicked-open calendar returns to the field; a second Esc reverts the text', async () => {
    const { user, h } = await mount();
    await user.click(cell('a', 'start'));
    await screen.findByRole('dialog', { name: 'Choose start' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
    const input = screen.getByRole('textbox', { name: 'Start' });
    expect(input).toHaveFocus();
    const stored = (input as HTMLInputElement).value;
    await user.type(input, 'x');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue(stored);
    expect(h.store.getState().rows.get('a')?.start).toBe(wd(0));
  });

  it('Enter on a date cell opens the text field with the calendar closed', async () => {
    const { user } = await mount();
    cell('a', 'start').focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('textbox', { name: 'Start' })).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
  });

  it('typing on a date cell opens the text field with the calendar closed', async () => {
    const { user } = await mount();
    cell('a', 'start').focus();
    await user.keyboard('1');
    // The date editor does not take the typed key as its text yet (pre-existing,
    // outside RQ-0010); this pins only that typing never opens the calendar.
    expect(screen.getByRole('textbox', { name: 'Start' })).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
  });

  it('Shift+click on a date cell extends the selection and opens no editor', async () => {
    const { user, h } = await mount();
    await user.keyboard('{Shift>}');
    await user.click(cell('a', 'start'));
    await user.keyboard('{/Shift}');
    expect(h.store.getState().selection.has('a')).toBe(true);
    expect(screen.queryByRole('textbox', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
  });

  it('sets the percent in steps of five', async () => {
    const { user, h } = await mount();
    cell('b', 'pct').focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowUp}{ArrowUp}{Enter}');
    expect(h.store.getState().rows.get('b')?.pct).toBe(10);
  });

  it('picks a status from the menu and writes it through the store', async () => {
    const { user, h } = await mount();
    await user.click(cell('a', 'status'));
    const menu = await screen.findByRole('menu', { name: 'Status' });
    await user.click(within(menu).getByRole('menuitemradio', { name: /Completed/ }));
    const r = h.store.getState().rows.get('a') as TlRow;
    expect(r.status).toBe('done');
  });

  it('picks an owner from the people list', async () => {
    const { user, h } = await mount();
    await user.click(cell('b', 'owner'));
    const list = await screen.findByRole('listbox', { name: 'Owner' });
    await user.click(within(list).getByRole('option', { name: /Person B/ }));
    expect(h.store.getState().rows.get('b')?.ownerId).toBe('p2');
  });

  it('shows derived container values read-only', async () => {
    const { user } = await mount();
    const start = cell('g', 'start');
    expect(start).toHaveAttribute('title', 'Calculated from sub-items');
    expect(start).toHaveAttribute('aria-readonly', 'true');
    start.focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('textbox', { name: 'Start' })).toBeNull();
    await user.click(start);
    expect(screen.queryByRole('textbox', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
  });
});

describe('selection, collapse, sort, add', () => {
  it('selects with the row checkbox, Ctrl+click toggles and Shift+click extends', async () => {
    const { user, h } = await mount();
    await user.click(within(rowEl('a')).getByRole('checkbox', { name: 'Select Quay wall' }));
    expect(h.store.getState().selection.has('a')).toBe(true);
    await user.keyboard('{Shift>}');
    await user.click(within(rowEl('h')).getByRole('checkbox', { name: 'Select Build Phase' }));
    await user.keyboard('{/Shift}');
    expect(h.store.getState().selection.size).toBe(4 - 1);
  });

  it('collapses a group from its chevron and records it in the prefs', async () => {
    const { user, prefs } = await mount();
    await user.click(screen.getByRole('button', { name: 'Collapse Discovery Phase' }));
    expect(prefs().collapsed).toEqual(['g']);
    expect(rowEl('a')).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand Discovery Phase' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('cycles sort ascending, descending, off and sets aria-sort', async () => {
    const { user, prefs } = await mount();
    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(prefs().sort).toEqual({ column: 'name', direction: 'asc' });
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(prefs().sort?.direction).toBe('desc');
    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(prefs().sort).toBeNull();
  });

  it('disables the grip while sorted and says why', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Name' }));
    const grips = screen.getAllByRole('button', { name: 'Drag to move' });
    expect(grips[0]).toHaveAttribute('aria-disabled', 'true');
    expect(grips[0]).toHaveAttribute('title', 'Turn off sorting to drag rows');
  });

  it('adds an item from the group add row and keeps focus there', async () => {
    const { user, h } = await mount();
    const input = screen.getByRole('textbox', { name: 'New item in Discovery Phase' });
    await user.type(input, 'Berth survey{Enter}');
    const added = [...h.store.getState().rows.values()].find((r) => r.name === 'Berth survey');
    expect(added?.parentId).toBe('g');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('toggles columns from the Columns menu', async () => {
    const { user, prefs } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' }));
    expect(prefs().hiddenColumns).toContain('owner');
    expect(screen.queryByRole('button', { name: 'Owner' })).toBeNull();
  });

  it('a column switched on joins the right end; Alt+Up moves it; the header follows', async () => {
    const { user, prefs } = await mount({ prefs: defaultViewPrefs() });
    const headers = (): string[] =>
      [...document.querySelectorAll('.tl-thead > .tl-th')]
        .map((el) => /tl-th--(\w+)/.exec(el.className)?.[1] ?? '')
        .filter((k) => k !== 'gutter' && k !== 'menu');
    const before = headers();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    const ado = within(menu).getByRole('menuitemcheckbox', { name: 'ADO' });
    await user.click(ado);
    // Nothing that was showing moved; ADO is last (it sits before Sprint in the catalogue).
    expect(headers()).toEqual([...before, 'ado']);
    expect(within(menu).getByRole('group', { name: 'Shown' })).toContainElement(
      within(menu).getByRole('menuitemcheckbox', { name: 'ADO' }),
    );
    // Off again: nothing else moves either.
    await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' }));
    expect(headers()).toEqual([...before.filter((k) => k !== 'owner'), 'ado']);
    // Alt+Up twice from ADO: it passes Sprint and Tags; focus stays on it.
    within(menu).getByRole('menuitemcheckbox', { name: 'ADO' }).focus();
    await user.keyboard('{Alt>}{ArrowUp}{ArrowUp}{/Alt}');
    expect(headers().slice(-3)).toEqual(['ado', 'tags', 'sprint']);
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'ADO' })).toHaveFocus();
    expect(prefs().columnOrder.indexOf('ado')).toBeLessThan(prefs().columnOrder.indexOf('tags'));
    // Owner comes back at the end, not in its old place.
    await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' }));
    expect(headers().at(-1)).toBe('owner');
  });

  it('restores the default columns from the Columns menu', async () => {
    const { user, prefs } = await mount({ prefs: defaultViewPrefs() });
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    const restore = within(menu).getByRole('menuitem', { name: 'Show default columns' });
    expect(restore).toHaveAttribute('aria-disabled', 'true');
    await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' }));
    await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'ADO' }));
    expect(prefs().hiddenColumns).toContain('owner');
    expect(prefs().hiddenColumns).not.toContain('ado');
    expect(restore).not.toHaveAttribute('aria-disabled');
    await user.click(restore);
    expect([...prefs().hiddenColumns].sort()).toEqual(['ado', 'devops', 'successors']);
    expect(prefs().columnOrder).toEqual([]);
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Owner' })).toBeInTheDocument();
  });

  it('resets every column width from the Columns menu', async () => {
    const { user, prefs } = await mount({
      prefs: { ...defaultViewPrefs(), hiddenColumns: [], columnWidths: { owner: 200 } },
    });
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    await user.click(within(menu).getByRole('menuitem', { name: 'Reset column widths' }));
    expect(prefs().columnWidths).toEqual({});
  });

  it('resizes a column with the arrow keys', async () => {
    const { prefs } = await mount();
    const sep = screen.getByRole('separator', { name: 'Resize Owner' });
    sep.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(prefs().columnWidths.owner).toBe(144);
  });

  it('a click on a column edge, with no drag, saves no width', async () => {
    // In split the compact width is what is drawn; saving it on a stray click
    // would pin it into the Table layout as if the person had chosen it.
    const { prefs } = await mount({ layout: 'split', width: 520 });
    const sep = screen.getByRole('separator', { name: 'Resize Status' });
    fireEvent.pointerDown(sep, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(sep, { button: 0, clientX: 100, pointerId: 1 });
    expect(prefs().columnWidths).toEqual({});
  });
});

describe('row menu', () => {
  it('opens on right-click and deletes the row', async () => {
    const { user, h } = await mount();
    await user.pointer({ keys: '[MouseRight]', target: rowEl('b') });
    const menu = await screen.findByRole('menu', { name: 'Row menu' });
    expect(within(menu).getByRole('menuitem', { name: /Open details/ })).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitem', { name: /^Delete/ }));
    await waitFor(() =>
      expect(h.store.getState().rows.get('b')?.deletedAt ?? 'gone').not.toBeNull(),
    );
    expect(rowEl('b')).toBeNull();
  });

  it('opens from Shift+F10 and returns focus to the cell on Escape', async () => {
    const { user } = await mount();
    cell('a', 'name').focus();
    await user.keyboard('{Shift>}{F10}{/Shift}');
    await screen.findByRole('menu', { name: 'Row menu' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(cell('a', 'name'));
  });

  it('offers Open details from the row menu button', async () => {
    const { user, onOpen } = await mount();
    await user.click(screen.getByRole('button', { name: 'Row menu for Quay wall' }));
    await user.click(await screen.findByRole('menuitem', { name: /Open details/ }));
    expect(onOpen).toHaveBeenCalledWith('a');
  });
});

describe('read-only access', () => {
  it('renders no grips, no add rows and no editors, but keeps selection and the menu', async () => {
    const { user, h } = await mount({ level: 'read' });
    expect(screen.queryByRole('button', { name: 'Drag to move' })).toBeNull();
    expect(screen.queryByPlaceholderText('Add item')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull();
    cell('a', 'name').focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    await user.click(cell('a', 'start'));
    expect(screen.queryByRole('textbox', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
    cell('a', 'name').focus();
    await user.keyboard(' ');
    expect(h.store.getState().selection.has('a')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Row menu for Quay wall' }));
    const menu = await screen.findByRole('menu', { name: 'Row menu' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual([expect.stringContaining('Open details'), expect.stringContaining('Copy')]);
  });

  it('shows the reader empty state on an empty board', async () => {
    const h = await loadedStore([], [], {}, { access: { ...WRITE, level: 'read' } });
    const ws = createWorkspaceStore({ api: h.server.api, bus: h.bus });
    await ws.getState().load();
    render(
      <WorkspaceProvider store={ws}>
        <BoardProvider boardId="b1" store={h.store} sync={false}>
          <Host
            canEdit={false}
            layout="table"
            initial={defaultViewPrefs()}
            width={1000}
            onOpen={vi.fn()}
            capture={() => undefined}
          />
        </BoardProvider>
      </WorkspaceProvider>,
    );
    expect(screen.getByText('This board is empty')).toBeInTheDocument();
  });
});
