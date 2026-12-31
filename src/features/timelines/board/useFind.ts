'use client';

/**
 * In-app find's state and its two side effects (findModel.ts has the rules).
 *
 * THE INDEX IS BUILT PER BOARD CHANGE, NOT PER KEYSTROKE: one folded string per
 * row, rebuilt when the rows, the people or the filter change. A keystroke is then
 * one `includes` per row (1,000 rows measure well under a millisecond), so the
 * count updates on every key. Only the JUMP to the first match and the screen
 * reader announcement wait for a pause in typing.
 *
 * GOING TO A MATCH never touches the selection, the focus, the filter or the URL.
 * It (1) removes the match's collapsed ancestors from the board's collapsed list
 * (the one view preference it changes: the group has to open for the row to
 * exist) and (2) scrolls the board's one scroller, so the table and the Gantt move
 * together, to put the row in the middle. The row window follows the scroll
 * (useRowWindow.ts); the highlight is drawn by the rows once they render
 * (findContext.ts). The scroll waits for the row model that contains the row: a
 * just-expanded group is not in `model` until the next render.
 *
 * ESC RETURNS FOCUS to the element that had it when the bar opened.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announce } from '@/lib/announce';
import type { TlPerson } from '@/domain/timelines';
import type { TlTree } from '@/features/timelines/engine';
import { buildFindIndex, collapsedAncestors, findMatches, firstFrom, stepMatch } from './findModel';
import { boardRows } from './rowModel';
import type { RowModel, RowModelInput } from './rowModel';

/** Quiet time after the last keystroke before the view jumps and the count is read out. */
export const FIND_PAUSE_MS = 150;

export interface FindState {
  open: boolean;
  query: string;
  matches: string[];
  /** 0-based position of the current match among `matches`, or -1. */
  cursor: number;
  currentId: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  show(): void;
  close(): void;
  setQuery(q: string): void;
  step(dir: 1 | -1): void;
}

interface Inputs {
  /** What the row model is built from; `collapsed` is ignored (find reaches collapsed rows). */
  rowsInput: RowModelInput;
  people: ReadonlyMap<string, TlPerson>;
  tree: TlTree;
  collapsed: readonly string[];
  setCollapsed(next: string[]): void;
  model: RowModel;
  scroller: HTMLElement | null;
}

/** Scroll `scroller` so entry `index` sits in the middle of the rows' visible area. */
function scrollToEntry(scroller: HTMLElement, model: RowModel, index: number): void {
  const entry = model.entries[index];
  if (!entry) return;
  const body = scroller.querySelector<HTMLElement>('.tl-tbody');
  const sRect = scroller.getBoundingClientRect();
  // The sticky headers sit above the body: the rows' area starts where the body does.
  const bodyTop = body ? body.getBoundingClientRect().top - sRect.top + scroller.scrollTop : 0;
  const head = Math.max(0, bodyTop);
  const rowTop = head + entry.top;
  const visibleTop = scroller.scrollTop + head;
  const visibleBottom = scroller.scrollTop + scroller.clientHeight;
  // Already comfortably in view: leave the board where it is.
  if (rowTop >= visibleTop + entry.height && rowTop + entry.height * 2 <= visibleBottom) return;
  const area = scroller.clientHeight - head;
  scroller.scrollTop = Math.max(0, rowTop + entry.height / 2 - head - area / 2);
}

export function useFind(inputs: Inputs): FindState {
  const { rowsInput, people, tree, collapsed, setCollapsed, model, scroller } = inputs;
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState('');
  const [settled, setSettled] = useState('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [scrollNonce, setScrollNonce] = useState(0);
  const pending = useRef<string | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Built only while the bar is open, so a board nobody searches pays nothing.
  const index = useMemo(
    () => (open ? buildFindIndex(boardRows(rowsInput), people) : null),
    [open, rowsInput, people],
  );
  const matches = useMemo(() => (index ? findMatches(index, query) : []), [index, query]);
  const cursor = currentId === null ? -1 : matches.indexOf(currentId);

  const goTo = useCallback(
    (id: string) => {
      setCurrentId(id);
      pending.current = id;
      const hidden = collapsedAncestors(id, tree.byId, new Set(collapsed));
      if (hidden.length > 0) setCollapsed(collapsed.filter((c) => !hidden.includes(c)));
      setScrollNonce((n) => n + 1);
    },
    [tree, collapsed, setCollapsed],
  );

  // Scroll once the row model holds the row.
  useEffect(() => {
    const id = pending.current;
    if (id === null || !scroller) return;
    const at = model.indexOf.get(id);
    if (at === undefined) return;
    pending.current = null;
    scrollToEntry(scroller, model, at);
  }, [scrollNonce, model, scroller]);

  // Typing settles: jump to the first match at or after where the person was.
  // Only a settled query moves the view; stepping or an edit elsewhere must not.
  const latest = useRef({ index, matches, currentId, goTo });
  useEffect(() => {
    latest.current = { index, matches, currentId, goTo };
  });
  useEffect(() => {
    if (!open || query.trim() === '') return;
    const t = window.setTimeout(() => {
      const l = latest.current;
      if (l.index !== null) {
        const id = l.matches[firstFrom(l.index, l.matches, l.currentId)];
        if (id !== undefined && id !== l.currentId) l.goTo(id);
      }
      setSettled(query);
    }, FIND_PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [open, query]);

  // The count, read out politely after the same pause.
  useEffect(() => {
    if (!open || settled === '' || settled !== query) return;
    const text =
      matches.length === 0
        ? 'No matches'
        : cursor >= 0
          ? `${cursor + 1} of ${matches.length} matches`
          : `${matches.length} matches`;
    announce(text);
  }, [open, settled, query, matches.length, cursor]);

  const show = useCallback(() => {
    if (!open) {
      const el = document.activeElement;
      returnTo.current = el instanceof HTMLElement && el !== document.body ? el : null;
      setOpen(true);
      return;
    }
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    setCurrentId(null);
    setSettled('');
    pending.current = null;
    const back = returnTo.current;
    returnTo.current = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }, []);

  const setQuery = useCallback((q: string) => {
    setQueryState(q);
    if (q.trim() === '') {
      setCurrentId(null);
      setSettled('');
    }
  }, []);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (matches.length === 0) return;
      const next = stepMatch(cursor, matches.length, dir);
      const id = matches[next];
      if (id !== undefined) goTo(id);
    },
    [matches, cursor, goTo],
  );

  return { open, query, matches, cursor, currentId, inputRef, show, close, setQuery, step };
}
