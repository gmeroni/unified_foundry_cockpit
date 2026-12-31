// What a toast says, for every TimelinesEvent kind (design.md §11.5), as pure data.
//
// A PURE MAP, NOT A COMPONENT. The copy deck is the part reviewers change, so it
// lives where a test can walk every event kind and assert the sentence, the tone
// and the action without mounting a region. TlToasts.tsx renders the result.
//
// NULL MEANS NO TOAST. `saved` never toasts ("saving is a record, not a toast"),
// `board-gone` is a Banner, and `permission-changed` to none routes to the
// refusal page; the caller reacts to those two itself.
//
// KEYS DEDUPE. A toast pushed with the key of one already showing replaces it, so
// one offline episode or one conflict burst is one toast, not a stack.

import type { TimelinesEvent } from '@/features/timelines/state';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastSpec {
  key: string;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
}

export interface ToastContext {
  /** "Retry now": re-reads the board and resumes the save queue. */
  retry: () => void;
  /** "Sign in": opens the login page in a new tab. */
  signIn: () => void;
  /** The viewer's date format; the ISO date is shown when absent. */
  formatDate?: (iso: string) => string;
}

export const DEFAULT_ERROR_MESSAGE =
  'Changes are not saving. They are kept on this device and retried every 30 seconds.';

/** `plural(1, 'item')` is "1 item"; `plural(2, 'dependency', 'dependencies')` is "2 dependencies". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function fieldLabel(field: string): string {
  const spaced = field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function toastFor(event: TimelinesEvent, ctx: ToastContext): ToastSpec | null {
  switch (event.kind) {
    case 'cascade':
      return {
        key: 'cascade',
        tone: 'info',
        message: `${plural(event.moved, 'item')} moved to keep their dependencies.`,
        action: { label: 'Undo', run: event.undo },
      };
    case 'deleted':
      return {
        key: 'deleted',
        tone: 'info',
        message: `Deleted ${plural(event.count, 'row')}.`,
        action: { label: 'Undo', run: event.undo },
      };
    // One key for the three history toasts, so a run of Ctrl+Z replaces the
    // toast instead of stacking one per step.
    case 'undone':
      return {
        key: 'history',
        tone: 'info',
        message: event.label !== null ? `Undone: ${event.label}` : 'Undone.',
        action: { label: 'Redo', run: event.redo },
      };
    case 'redone':
      return {
        key: 'history',
        tone: 'info',
        message: event.label !== null ? `Redone: ${event.label}` : 'Redone.',
        action: { label: 'Undo', run: event.undo },
      };
    case 'not-undone':
      return {
        key: 'history',
        tone: 'info',
        message: `${event.redo ? 'Not redone' : 'Not undone'}: ${event.itemName} was changed by ${event.person ?? 'someone else'} since.`,
      };
    case 'deps-removed':
      return {
        key: 'deps-removed',
        tone: 'info',
        message: `Removed ${plural(event.count, 'dependency', 'dependencies')} that no longer connected valid rows.`,
      };
    case 'rejected':
      return { key: `rejected:${event.reason}`, tone: 'info', message: event.reason };
    case 'conflict': {
      const message =
        event.field !== null && event.rowName !== null
          ? `${fieldLabel(event.field)} on \u201c${event.rowName}\u201d was changed by someone else. Their value is shown now.`
          : 'Someone else changed this row. Their values are shown now.';
      return {
        key: 'conflict',
        tone: 'info',
        message,
        action: event.retry ? { label: 'Use mine', run: event.retry } : undefined,
      };
    }
    case 'deleted-elsewhere':
      return {
        key: 'deleted-elsewhere',
        tone: 'error',
        message:
          event.rowName !== null
            ? `\u201c${event.rowName}\u201d was deleted by someone else, so your change was not saved.`
            : 'A row was deleted by someone else, so your change was not saved.',
        action: { label: 'Restore', run: event.restore },
      };
    case 'end-shifted':
      return {
        key: 'end-shifted',
        tone: 'info',
        message: `End moved to ${ctx.formatDate?.(event.end) ?? event.end} to keep ${plural(event.days, 'working day')}.`,
        action: { label: 'Undo', run: event.undo },
      };
    case 'saved':
      return null;
    case 'offline':
      return {
        key: 'offline',
        tone: 'info',
        message: `You are offline. ${plural(event.pending, 'change')} ${event.pending === 1 ? 'is' : 'are'} kept on this device and save when the connection returns.`,
      };
    case 'signed-out':
      return {
        key: 'signed-out',
        tone: 'error',
        message: 'Your session ended. Your changes are kept on this device; sign in to save them.',
        action: { label: 'Sign in', run: ctx.signIn },
      };
    case 'permission-changed':
      if (event.level === 'read') {
        return {
          key: 'permission',
          tone: 'info',
          message:
            'Your access to Project Planning is now view only. Changes already saved are kept; anything still unsaved was not.',
        };
      }
      if (event.level === 'write') {
        return { key: 'permission', tone: 'success', message: 'You can edit this board again.' };
      }
      return null;
    case 'board-gone':
      return null;
    case 'error':
      return {
        key: 'error',
        tone: 'error',
        message: event.message.trim() === '' ? DEFAULT_ERROR_MESSAGE : event.message,
        action: { label: 'Retry now', run: ctx.retry },
      };
  }
}

/** Info and success toasts leave after 8 seconds; errors stay until dismissed. */
export const TOAST_LIFETIME_MS = 8000;
/** Error toasts of the same key are throttled to one per 30 seconds. */
export const ERROR_THROTTLE_MS = 30_000;
/** Newest at the bottom; the oldest beyond three are dropped from view. */
export const MAX_VISIBLE_TOASTS = 3;

export interface QueuedToast extends ToastSpec {
  id: number;
}

export interface ToastQueueState {
  toasts: QueuedToast[];
  /** key -> time an error toast of that key last showed. */
  lastError: Record<string, number>;
  nextId: number;
}

export const EMPTY_TOAST_QUEUE: ToastQueueState = { toasts: [], lastError: {}, nextId: 1 };

/** Pushes `spec`: same key replaces, an error inside its 30 s window is dropped. */
export function pushToast(state: ToastQueueState, spec: ToastSpec, now: number): ToastQueueState {
  if (spec.tone === 'error') {
    const last = state.lastError[spec.key];
    if (last !== undefined && now - last < ERROR_THROTTLE_MS) return state;
  }
  const rest = state.toasts.filter((t) => t.key !== spec.key);
  const toasts = [...rest, { ...spec, id: state.nextId }];
  return {
    toasts,
    lastError: spec.tone === 'error' ? { ...state.lastError, [spec.key]: now } : state.lastError,
    nextId: state.nextId + 1,
  };
}

export function dismissToast(state: ToastQueueState, id: number): ToastQueueState {
  return { ...state, toasts: state.toasts.filter((t) => t.id !== id) };
}

/** The toasts on screen: the newest three. */
export function visibleToasts(state: ToastQueueState): QueuedToast[] {
  return state.toasts.slice(-MAX_VISIBLE_TOASTS);
}
