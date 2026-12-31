// Every TimelinesEvent kind maps to its §11.5 sentence, tone and action, and the
// queue's rules (dedupe by key, error throttle, three visible) hold.

import { describe, expect, it, vi } from 'vitest';
import type { TimelinesEvent } from '@/features/timelines/state';
import {
  DEFAULT_ERROR_MESSAGE,
  EMPTY_TOAST_QUEUE,
  ERROR_THROTTLE_MS,
  dismissToast,
  pushToast,
  toastFor,
  visibleToasts,
} from './toastModel';
import type { ToastContext } from './toastModel';

const retry = vi.fn();
const signIn = vi.fn();
const ctx: ToastContext = { retry, signIn, formatDate: (iso) => `<${iso}>` };

// One sample of every kind. The `satisfies` keeps this list honest: adding a kind
// to TimelinesEvent without a sample here is a type error in the exhaustive record.
const undo = vi.fn();
const restore = vi.fn();
const samples = {
  conflict: { kind: 'conflict', field: 'end', rowName: 'Quay wall', retry: vi.fn() },
  'deleted-elsewhere': { kind: 'deleted-elsewhere', rowName: 'Quay wall', restore },
  rejected: { kind: 'rejected', reason: 'An item cannot depend on itself.' },
  cascade: { kind: 'cascade', moved: 3, rows: [], undo },
  'end-shifted': { kind: 'end-shifted', rowName: 'Quay wall', end: '2027-03-12', days: 4, undo },
  'deps-removed': { kind: 'deps-removed', count: 2 },
  deleted: { kind: 'deleted', count: 1, undo },
  undone: { kind: 'undone', label: 'Change status of \u201cQuay wall\u201d', redo: vi.fn() },
  redone: { kind: 'redone', label: 'Change status of \u201cQuay wall\u201d', undo },
  'not-undone': {
    kind: 'not-undone',
    itemName: '\u201cQuay wall\u201d',
    person: 'Bea Remote',
    redo: false,
  },
  saved: { kind: 'saved' },
  offline: { kind: 'offline', pending: 3 },
  'signed-out': { kind: 'signed-out' },
  'permission-changed': { kind: 'permission-changed', level: 'read' },
  'board-gone': { kind: 'board-gone', archived: true },
  error: { kind: 'error', message: 'Disk is full.' },
} satisfies { [K in TimelinesEvent['kind']]: Extract<TimelinesEvent, { kind: K }> };

describe('toastFor', () => {
  it('covers every event kind', () => {
    for (const event of Object.values(samples)) {
      expect(() => toastFor(event, ctx)).not.toThrow();
    }
  });

  it('cascade: info, plural, Undo', () => {
    const t = toastFor(samples.cascade, ctx);
    expect(t?.message).toBe('3 items moved to keep their dependencies.');
    expect(t?.tone).toBe('info');
    t?.action?.run();
    expect(undo).toHaveBeenCalled();
    expect(toastFor({ ...samples.cascade, moved: 1 }, ctx)?.message).toBe(
      '1 item moved to keep their dependencies.',
    );
  });

  it('undone and redone name the step and offer the other one, under one key', () => {
    const u = toastFor(samples.undone, ctx);
    expect(u).toMatchObject({
      key: 'history',
      tone: 'info',
      message: 'Undone: Change status of \u201cQuay wall\u201d',
    });
    u?.action?.run();
    expect(samples.undone.redo).toHaveBeenCalled();
    expect(u?.action?.label).toBe('Redo');
    const r = toastFor(samples.redone, ctx);
    expect(r).toMatchObject({
      key: 'history',
      message: 'Redone: Change status of \u201cQuay wall\u201d',
    });
    expect(r?.action?.label).toBe('Undo');
    expect(toastFor({ ...samples.undone, label: null }, ctx)?.message).toBe('Undone.');
  });

  it('not-undone names the item and the person, or someone else', () => {
    expect(toastFor(samples['not-undone'], ctx)).toMatchObject({
      key: 'history',
      message: 'Not undone: \u201cQuay wall\u201d was changed by Bea Remote since.',
    });
    expect(toastFor(samples['not-undone'], ctx)?.action).toBeUndefined();
    expect(toastFor({ ...samples['not-undone'], person: null, redo: true }, ctx)?.message).toBe(
      'Not redone: \u201cQuay wall\u201d was changed by someone else since.',
    );
  });

  it('deleted: info with Undo', () => {
    const t = toastFor(samples.deleted, ctx);
    expect(t?.message).toBe('Deleted 1 row.');
    expect(t?.action?.label).toBe('Undo');
  });

  it('deps-removed and rejected carry no action', () => {
    expect(toastFor(samples['deps-removed'], ctx)).toMatchObject({
      message: 'Removed 2 dependencies that no longer connected valid rows.',
      tone: 'info',
    });
    const rejected = toastFor(samples.rejected, ctx);
    expect(rejected?.message).toBe('An item cannot depend on itself.');
    expect(rejected?.action).toBeUndefined();
    expect(toastFor(samples['deps-removed'], ctx)?.action).toBeUndefined();
  });

  it('conflict: names the field and row, and offers Use mine only with a retry', () => {
    const t = toastFor(samples.conflict, ctx);
    expect(t?.message).toBe(
      'End on \u201cQuay wall\u201d was changed by someone else. Their value is shown now.',
    );
    expect(t?.action?.label).toBe('Use mine');
    const bare = toastFor({ kind: 'conflict', field: null, rowName: null }, ctx);
    expect(bare?.message).toBe('Someone else changed this row. Their values are shown now.');
    expect(bare?.action).toBeUndefined();
  });

  it('deleted-elsewhere: an error with Restore', () => {
    const t = toastFor(samples['deleted-elsewhere'], ctx);
    expect(t?.tone).toBe('error');
    expect(t?.message).toBe(
      '\u201cQuay wall\u201d was deleted by someone else, so your change was not saved.',
    );
    t?.action?.run();
    expect(restore).toHaveBeenCalled();
  });

  it('end-shifted formats the date with the viewer\u2019s format', () => {
    expect(toastFor(samples['end-shifted'], ctx)?.message).toBe(
      'End moved to <2027-03-12> to keep 4 working days.',
    );
  });

  it('saved never toasts', () => {
    expect(toastFor(samples.saved, ctx)).toBeNull();
  });

  it('offline: plural and singular', () => {
    expect(toastFor(samples.offline, ctx)?.message).toBe(
      'You are offline. 3 changes are kept on this device and save when the connection returns.',
    );
    expect(toastFor({ kind: 'offline', pending: 1 }, ctx)?.message).toContain('1 change is kept');
  });

  it('signed-out: error with Sign in', () => {
    const t = toastFor(samples['signed-out'], ctx);
    expect(t?.tone).toBe('error');
    expect(t?.action?.label).toBe('Sign in');
    t?.action?.run();
    expect(signIn).toHaveBeenCalled();
  });

  it('permission-changed: read info, write success, none no toast', () => {
    expect(toastFor({ kind: 'permission-changed', level: 'read' }, ctx)).toMatchObject({
      tone: 'info',
      message:
        'Your access to Project Planning is now view only. Changes already saved are kept; anything still unsaved was not.',
    });
    expect(toastFor({ kind: 'permission-changed', level: 'write' }, ctx)).toMatchObject({
      tone: 'success',
      message: 'You can edit this board again.',
    });
    expect(toastFor({ kind: 'permission-changed', level: 'none' }, ctx)).toBeNull();
  });

  it('board-gone is a banner, not a toast', () => {
    expect(toastFor(samples['board-gone'], ctx)).toBeNull();
  });

  it('error: the message or the default, with Retry now', () => {
    const t = toastFor(samples.error, ctx);
    expect(t?.message).toBe('Disk is full.');
    t?.action?.run();
    expect(retry).toHaveBeenCalled();
    expect(toastFor({ kind: 'error', message: '  ' }, ctx)?.message).toBe(DEFAULT_ERROR_MESSAGE);
  });
});

describe('the toast queue', () => {
  const info = (key: string) => ({ key, tone: 'info' as const, message: key });
  const error = (key: string) => ({ key, tone: 'error' as const, message: key });

  it('replaces a toast with the same key instead of stacking', () => {
    let s = pushToast(EMPTY_TOAST_QUEUE, info('cascade'), 0);
    s = pushToast(s, info('cascade'), 1);
    expect(s.toasts).toHaveLength(1);
  });

  it('shows the newest three', () => {
    let s = EMPTY_TOAST_QUEUE;
    for (const k of ['a', 'b', 'c', 'd']) s = pushToast(s, info(k), 0);
    expect(visibleToasts(s).map((t) => t.key)).toEqual(['b', 'c', 'd']);
  });

  it('throttles an error of the same key to one per 30 seconds', () => {
    let s = pushToast(EMPTY_TOAST_QUEUE, error('error'), 1000);
    const dismissed = dismissToast(s, s.toasts[0].id);
    s = pushToast(dismissed, error('error'), 1000 + ERROR_THROTTLE_MS - 1);
    expect(s.toasts).toHaveLength(0);
    s = pushToast(s, error('error'), 1000 + ERROR_THROTTLE_MS);
    expect(s.toasts).toHaveLength(1);
  });

  it('does not throttle info toasts', () => {
    let s = pushToast(EMPTY_TOAST_QUEUE, info('x'), 0);
    s = dismissToast(s, s.toasts[0].id);
    expect(pushToast(s, info('x'), 1).toasts).toHaveLength(1);
  });
});
