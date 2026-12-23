// The Gantt pane over a real board store and a fake server: bars render from
// the row model, a reader gets no edit affordance in the DOM, the keyboard
// nudge writes through setDates, and Escape cancels a drag with no write.
// Names are invented.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onAnnounce } from '@/lib/announce';
import type { TlAccess } from '@/domain/timelines';
import {
  BoardProvider,
  WorkspaceProvider,
  createWorkspaceStore,
  defaultViewPrefs,
} from '@/features/timelines/state';
import type { ViewPrefs } from '@/features/timelines/state';
import { dep, leaf, loadedStore, row, wd } from '@/features/timelines/state/testkit';
import type { Harness } from '@/features/timelines/state/testkit';
import { useRowModel } from '../board/useRowModel';
import type { GanttApi } from './ganttApi';
import { GanttPane } from './GanttPane';

const READ: TlAccess = {
  level: 'read',
  cockpit: false,
  admin: false,
  settings: false,
  sub: 'u1',
};

const rows = () => [
  row({ id: 'g', level: 1, num: 1, name: 'Discovery' }),
  leaf('a', 'g', 0, 4, { num: 2, name: 'Quay wall' }),
  leaf('b', 'g', 5, 7, { num: 3, name: 'Harbour intake' }),
];

interface PaneHarnessProps {
  canEdit: boolean;
  setPrefs(patch: Partial<ViewPrefs>): void;
  onOpenItem(id: string): void;
  apiRef: { current: GanttApi | null };
  over?: Partial<ViewPrefs>;
}

function PaneHarness({ canEdit, setPrefs, onOpenItem, apiRef, over }: PaneHarnessProps) {
  const prefs = useMemo(() => ({ ...defaultViewPrefs(), ...over }), [over]);
  const model = useRowModel(prefs, canEdit);
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <div ref={scroller}>
      <GanttPane
        model={model}
        prefs={prefs}
        setPrefs={setPrefs}
        canEdit={canEdit}
        scroller={scroller}
        tableWidth={0}
        onOpenItem={onOpenItem}
        apiRef={apiRef}
      />
    </div>
  );
}

async function mount(h: Harness, canEdit: boolean, over?: Partial<ViewPrefs>) {
  const ws = createWorkspaceStore({ api: h.server.api, bus: h.bus });
  await ws.getState().load();
  const setPrefs = vi.fn();
  const onOpenItem = vi.fn();
  const apiRef: { current: GanttApi | null } = { current: null };
  const view = render(
    <WorkspaceProvider store={ws}>
      <BoardProvider boardId="b1" store={h.store} sync={false}>
        <PaneHarness
          canEdit={canEdit}
          setPrefs={setPrefs}
          onOpenItem={onOpenItem}
          apiRef={apiRef}
          over={over}
        />
      </BoardProvider>
    </WorkspaceProvider>,
  );
  return { ...view, setPrefs, onOpenItem, apiRef };
}

/** A pointer event jsdom can carry: a MouseEvent under a pointer type name. */
function pointer(target: Element, type: string, clientX: number, clientY = 10) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  Object.defineProperty(e, 'isPrimary', { value: true });
  act(() => {
    target.dispatchEvent(e);
  });
}

function bar(container: HTMLElement, id: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-bar-id="${id}"]`);
  if (!el) throw new Error(`no bar for ${id}`);
  return el;
}

/** Let the store's send queue post and settle inside act (it is promise-driven). */
async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

afterEach(() => {
  cleanup();
});

describe('GanttPane: rendering', () => {
  it('draws a bar per dated leaf, a summary bracket for the group, and the arrow between them', async () => {
    const h = await loadedStore(rows(), [dep('a', 'b')]);
    const { container } = await mount(h, true);
    expect(screen.getByRole('group', { name: 'Harbour Intake timeline' })).toBeInTheDocument();
    const a = screen.getByRole('button', { name: /^#2 Quay wall\./ });
    expect(a).toHaveClass('tl-bar', 'tl-bar--todo');
    expect(a).toHaveAttribute('aria-roledescription', 'task bar');
    expect(screen.getByRole('button', { name: /^#3 Harbour intake\./ })).toHaveClass('tl-bar');
    expect(bar(container, 'g')).toHaveClass('tl-bracket', 'tl-bracket--group');
    expect(container.querySelectorAll('.tl-gantt__arrows [data-link]')).toHaveLength(1);
    expect(container.querySelector('.tl-gantt__head')).toBeInTheDocument();
  });

  it('gives exactly one bar the roving tab stop', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const stops = [...container.querySelectorAll('[data-bar-id]')].filter(
      (el) => el.getAttribute('tabindex') === '0',
    );
    expect(stops).toHaveLength(1);
  });

  it('a writer gets resize and link handles on leaves, none on the group bracket', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    expect(bar(container, 'a').querySelectorAll('[data-handle]')).toHaveLength(3);
    expect(bar(container, 'a')).toHaveAttribute('data-editable');
    expect(bar(container, 'g').querySelector('[data-handle]')).toBeNull();
    expect(bar(container, 'g')).not.toHaveAttribute('data-editable');
  });

  it('a reader gets bars and no edit affordance in the DOM', async () => {
    const h = await loadedStore(rows(), [], {}, { access: READ });
    const { container } = await mount(h, false);
    expect(container.querySelectorAll('[data-bar-id]')).toHaveLength(3);
    expect(container.querySelector('[data-handle]')).toBeNull();
    expect(container.querySelector('[data-editable]')).toBeNull();
    expect(container.querySelector('p.tl-gantt__sr')).toBeNull();
    expect(bar(container, 'a')).not.toHaveAttribute('aria-describedby');
  });
});

describe('GanttPane: colour by (RQ-0006)', () => {
  const coloured = () => [
    row({ id: 'g', level: 1, num: 1, name: 'Discovery', color: 'tl-group-3' }),
    leaf('a', 'g', 0, 4, { num: 2, name: 'Quay wall', status: 'done', pct: 100 }),
    leaf('b', 'g', 5, 7, { num: 3, name: 'Harbour intake', status: 'in-progress', pct: 40 }),
    leaf('c', 'g', 8, 9, { num: 4, name: 'Breakwater', status: 'on-hold', pct: 10 }),
    leaf('d', 'g', 10, 12, { num: 5, name: 'Crane rail' }),
  ];
  const rowBox = (container: HTMLElement, id: string) =>
    container.querySelector<HTMLElement>(`.tl-gantt__row[data-row-id="${id}"]`);

  it('Status (the default): each row carries its status hue and no group attribute', async () => {
    const h = await loadedStore(coloured());
    const { container } = await mount(h, true);
    expect(rowBox(container, 'a')).toHaveAttribute('data-hue', 'status-done');
    expect(rowBox(container, 'b')).toHaveAttribute('data-hue', 'status-prog');
    expect(rowBox(container, 'c')).toHaveAttribute('data-hue', 'status-hold');
    expect(rowBox(container, 'd')).toHaveAttribute('data-hue', 'status-todo');
    // The container wears its derived (Auto) status: mixed leaves roll up to In progress.
    expect(rowBox(container, 'g')).toHaveAttribute('data-hue', 'status-prog');
    expect(rowBox(container, 'a')).not.toHaveAttribute('data-group');
    // The shape still carries the status.
    expect(bar(container, 'a')).toHaveClass('tl-bar--done');
  });

  it('Group: the data-group output is what it always was, and no data-hue', async () => {
    const h = await loadedStore(coloured());
    const { container } = await mount(h, true, { colourBy: 'group' });
    for (const id of ['g', 'a', 'b', 'c', 'd']) {
      expect(rowBox(container, id)).toHaveAttribute('data-group', '3');
      expect(rowBox(container, id)).not.toHaveAttribute('data-hue');
    }
  });

  it('Group with an uncoloured group, and None: slate (group 8)', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true, { colourBy: 'group' });
    expect(rowBox(container, 'a')).toHaveAttribute('data-group', '8');
    cleanup();
    const h2 = await loadedStore(coloured());
    const none = await mount(h2, true, { colourBy: 'none' });
    for (const id of ['g', 'a', 'b']) {
      expect(rowBox(none.container, id)).toHaveAttribute('data-group', '8');
      expect(rowBox(none.container, id)).not.toHaveAttribute('data-hue');
    }
  });
});

describe('GanttPane: keyboard', () => {
  it('ArrowRight moves the focused bar one working day through setDates and says so', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const said: string[] = [];
    const off = onAnnounce((m) => said.push(m));
    const a = bar(container, 'a');
    act(() => a.focus());
    fireEvent.keyDown(a, { key: 'ArrowRight' });
    off();
    await settle();
    const r = h.store.getState().rows.get('a');
    expect(r?.start).toBe(wd(1));
    expect(r?.end).toBe(wd(5));
    expect(said).toContainEqual(expect.stringMatching(/^Moved #2 to /));
  });

  it('Shift+ArrowLeft shortens the end by a working day', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    fireEvent.keyDown(bar(container, 'a'), { key: 'ArrowLeft', shiftKey: true });
    await settle();
    const r = h.store.getState().rows.get('a');
    expect(r?.start).toBe(wd(0));
    expect(r?.end).toBe(wd(3));
  });

  it('Enter opens the item; a reader’s arrows write nothing', async () => {
    const h = await loadedStore(rows(), [], {}, { access: READ });
    const { container, onOpenItem } = await mount(h, false);
    fireEvent.keyDown(bar(container, 'a'), { key: 'Enter' });
    expect(onOpenItem).toHaveBeenCalledWith('a');
    fireEvent.keyDown(bar(container, 'a'), { key: 'ArrowRight' });
    expect(h.store.getState().rows.get('a')?.start).toBe(wd(0));
  });
});

describe('GanttPane: drag', () => {
  it('Escape cancels a drag: the bar goes back, nothing is written, dragging is cleared', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const a = bar(container, 'a');
    const before = { left: a.style.left, width: a.style.width };
    pointer(a, 'pointerdown', 100);
    pointer(a, 'pointermove', 160);
    expect(h.store.getState().dragging).toBe(true);
    expect(a).toHaveAttribute('data-dragging');
    expect(a.style.left).not.toBe(before.left);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(a.style.left).toBe(before.left);
    expect(a.style.width).toBe(before.width);
    expect(a).not.toHaveAttribute('data-dragging');
    expect(h.store.getState().dragging).toBe(false);
    expect(h.store.getState().rows.get('a')?.start).toBe(wd(0));
    expect(h.server.posted).toHaveLength(0);
    // The release after a cancel commits nothing either.
    pointer(a, 'pointerup', 160);
    expect(h.store.getState().rows.get('a')?.start).toBe(wd(0));
  });

  it('a drag released past the threshold commits the snapped dates', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const a = bar(container, 'a');
    pointer(a, 'pointerdown', 100);
    pointer(a, 'pointermove', 170); // 70px at 10px a day: 7 calendar days
    pointer(a, 'pointerup', 170);
    await settle();
    const r = h.store.getState().rows.get('a');
    expect(r?.start).toBe(wd(5));
    expect(r?.end).toBe(wd(9));
    expect(h.store.getState().dragging).toBe(false);
  });

  it('a press that never passes 4px is a click, not a move', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const a = bar(container, 'a');
    pointer(a, 'pointerdown', 100);
    pointer(a, 'pointermove', 102);
    pointer(a, 'pointerup', 102);
    expect(h.store.getState().dragging).toBe(false);
    expect(h.store.getState().rows.get('a')?.start).toBe(wd(0));
  });
});

describe('GanttPane: api', () => {
  it('exposes the five GanttApi calls on apiRef', async () => {
    const h = await loadedStore(rows());
    const { apiRef } = await mount(h, true);
    expect(apiRef.current).not.toBeNull();
    for (const k of ['scrollToToday', 'goToDate', 'fit', 'zoomIn', 'zoomOut'] as const) {
      expect(typeof apiRef.current?.[k]).toBe('function');
    }
  });
});

describe('GanttPane: grab to pan', () => {
  function press(
    target: Element,
    type: string,
    x: number,
    y: number,
    opts: { button?: number; pointerType?: string } = {},
  ) {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: opts.button ?? 0,
    });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    Object.defineProperty(e, 'isPrimary', { value: true });
    Object.defineProperty(e, 'pointerType', { value: opts.pointerType ?? 'mouse' });
    act(() => {
      target.dispatchEvent(e);
    });
  }
  const bodyOf = (c: HTMLElement) => {
    const el = c.querySelector<HTMLElement>('.tl-gantt__body');
    if (!el) throw new Error('no body');
    return el;
  };
  /** The harness scroller is the pane's parent. */
  const scrollerOf = (c: HTMLElement) =>
    c.querySelector<HTMLElement>('.tl-gantt')?.parentElement as HTMLElement;

  it('dragging empty body scrolls both axes, writes nothing and never pauses polling', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 300;
    sc.scrollTop = 50;
    const empty = bodyOf(container);
    press(empty, 'pointerdown', 200, 200);
    press(empty, 'pointermove', 202, 201); // under the 4px threshold
    expect(sc.scrollLeft).toBe(300);
    expect(container.querySelector('.tl-gantt')).not.toHaveClass('is-panning');
    press(empty, 'pointermove', 210, 200); // crosses: anchors here
    expect(container.querySelector('.tl-gantt')).toHaveClass('is-panning');
    press(empty, 'pointermove', 250, 230);
    expect(sc.scrollLeft).toBe(260);
    expect(sc.scrollTop).toBe(20);
    expect(h.store.getState().dragging).toBe(false);
    press(empty, 'pointerup', 250, 230);
    expect(container.querySelector('.tl-gantt')).not.toHaveClass('is-panning');
    expect(h.server.posted).toHaveLength(0);
  });

  it('pans inside a focusable page: an ancestor with tabindex is not a control', async () => {
    // The real shell renders the board inside <main tabindex="-1">. A blocker
    // check that walked out of the chart matched it and no press ever panned.
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    container.setAttribute('tabindex', '-1');
    const sc = scrollerOf(container);
    sc.scrollLeft = 300;
    const empty = bodyOf(container);
    press(empty, 'pointerdown', 200, 200);
    press(empty, 'pointermove', 210, 200);
    press(empty, 'pointermove', 250, 200);
    expect(sc.scrollLeft).toBe(260);
    press(empty, 'pointerup', 250, 200);
  });

  it('Escape ends the pan', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 300;
    const empty = bodyOf(container);
    press(empty, 'pointerdown', 200, 200);
    press(empty, 'pointermove', 220, 200);
    press(empty, 'pointermove', 240, 200);
    expect(sc.scrollLeft).toBe(280);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(container.querySelector('.tl-gantt')).not.toHaveClass('is-panning');
    press(empty, 'pointermove', 400, 200);
    expect(sc.scrollLeft).toBe(280);
  });

  it('a primary drag on an editable bar moves the bar, it does not pan', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 300;
    const a = bar(container, 'a');
    press(a, 'pointerdown', 100, 10);
    press(a, 'pointermove', 160, 10);
    expect(sc.scrollLeft).toBe(300);
    expect(container.querySelector('.tl-gantt')).not.toHaveClass('is-panning');
    expect(a).toHaveAttribute('data-dragging');
    press(a, 'pointerup', 160, 10);
  });

  it('a middle-button drag pans from over a bar', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 300;
    const a = bar(container, 'a');
    press(a, 'pointerdown', 100, 10, { button: 1 });
    press(a, 'pointermove', 120, 10, { button: 1 });
    press(a, 'pointermove', 150, 10, { button: 1 });
    expect(sc.scrollLeft).toBe(270);
    expect(a).not.toHaveAttribute('data-dragging');
    press(a, 'pointerup', 150, 10, { button: 1 });
  });

  it('touch is left to native scrolling', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 300;
    const empty = bodyOf(container);
    press(empty, 'pointerdown', 200, 200, { pointerType: 'touch' });
    press(empty, 'pointermove', 260, 200, { pointerType: 'touch' });
    expect(sc.scrollLeft).toBe(300);
  });
});

describe('GanttPane: its own horizontal bar (RQ-0011)', () => {
  /** The harness scroller is the pane's parent. */
  const scrollerOf = (c: HTMLElement) =>
    c.querySelector<HTMLElement>('.tl-gantt')?.parentElement as HTMLElement;
  const proxyOf = (c: HTMLElement) => {
    const el = c.querySelector<HTMLElement>('.tl-gantt__hscroll');
    if (!el) throw new Error('no Gantt proxy bar');
    return el;
  };
  /** Fire a scroll event and let the rAF-throttled listener run. */
  async function scrolled(el: HTMLElement) {
    await act(async () => {
      el.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, 40));
    });
  }

  it('renders after the body, hidden from assistive tech, with a pane-wide spacer', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const pane = container.querySelector<HTMLElement>('.tl-gantt') as HTMLElement;
    const bar = proxyOf(container);
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar).toHaveAttribute('tabindex', '-1');
    expect(bar.previousElementSibling).toHaveClass('tl-gantt__body');
    const spacer = bar.querySelector<HTMLElement>('.tl-gantt__hscroll-spacer');
    expect(spacer?.style.width).toBe(pane.style.width);
    expect(parseFloat(pane.style.width)).toBeGreaterThan(0);
  });

  it('moving the bar moves the scroller, and moving the scroller moves the bar', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    const bar = proxyOf(container);

    bar.scrollLeft = 240;
    await scrolled(bar);
    expect(sc.scrollLeft).toBe(240);
    // The scroller's echo of that write does not drag the bar anywhere.
    bar.scrollLeft = 260;
    await scrolled(sc);
    expect(bar.scrollLeft).toBe(260);

    sc.scrollLeft = 90;
    await scrolled(sc);
    expect(bar.scrollLeft).toBe(90);
  });

  it('unmount removes both scroll listeners', async () => {
    const h = await loadedStore(rows());
    const { container, unmount } = await mount(h, true);
    const sc = scrollerOf(container);
    const bar = proxyOf(container);
    const offSc = vi.spyOn(sc, 'removeEventListener');
    const offBar = vi.spyOn(bar, 'removeEventListener');
    unmount();
    expect(offSc).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(offBar).toHaveBeenCalledWith('scroll', expect.any(Function));
  });
});

describe('GanttPane: sideways wheel (RQ-0011)', () => {
  const scrollerOf = (c: HTMLElement) =>
    c.querySelector<HTMLElement>('.tl-gantt')?.parentElement as HTMLElement;
  function wheel(target: Element, init: WheelEventInit): WheelEvent {
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    act(() => {
      target.dispatchEvent(e);
    });
    return e;
  }

  it('Shift+wheel moves the scroller sideways and cancels the browser scroll', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 50;
    const body = container.querySelector('.tl-gantt__body') as HTMLElement;
    const e = wheel(body, { deltaY: 100, shiftKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(sc.scrollLeft).toBe(150);
  });

  it('a vertical wheel is left to the shared scroller', async () => {
    const h = await loadedStore(rows());
    const { container } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 50;
    const body = container.querySelector('.tl-gantt__body') as HTMLElement;
    const e = wheel(body, { deltaY: 100 });
    expect(e.defaultPrevented).toBe(false);
    expect(sc.scrollLeft).toBe(50);
  });

  it('Ctrl+wheel still zooms and does not scroll', async () => {
    const h = await loadedStore(rows());
    const { container, setPrefs } = await mount(h, true);
    const sc = scrollerOf(container);
    sc.scrollLeft = 50;
    const body = container.querySelector('.tl-gantt__body') as HTMLElement;
    const e = wheel(body, { deltaY: -100, deltaX: 40, ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(setPrefs).toHaveBeenCalledWith(expect.objectContaining({ zoom: expect.any(Number) }));
    expect(sc.scrollLeft).toBe(50);
  });
});
