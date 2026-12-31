// The board-wide keyboard shortcuts of design.md §9.3 as a pure resolver: a key
// event in, the action it asks for out. useBoardShortcuts.ts runs it on the real
// document; the tests run it on plain objects.
//
// ONLY WHAT THE FRAME OWNS. Arrow movement, Enter, F2, Space, Alt+arrows and the
// row menu belong to the table and Gantt panes; they handle their own keys. The
// frame handles the keys that mean the same wherever focus is on the board:
// undo, redo, the clipboard commands on the selection, Delete, Ctrl+G, Alt+G, `/`
// and `?`.
//
// NEVER WHILE TYPING. A key from an input, select, textarea or contenteditable is
// the control's own, so Ctrl+Z undoes text there and `/` types a slash. The
// resolver is told, not asked: `typing` comes from the caller's look at the target.
//
// SELECTION-SCOPED KEYS NEED A SELECTION. Copy, cut, duplicate and Delete with
// nothing selected resolve to null so the browser's own Ctrl+C on selected text
// still works.

export type ShortcutAction =
  | 'undo'
  | 'redo'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'collapse-all'
  | 'gantt-only'
  | 'search'
  | 'find'
  | 'help';

export interface KeyInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** The event target is an input, select, textarea or contenteditable. */
  typing: boolean;
  /** Another handler already used this event. */
  defaultPrevented?: boolean;
  /** A dialog, drawer or menu is open: the board behind it is not the target. */
  layered?: boolean;
  /** The person has highlighted text: Ctrl+C / Ctrl+X belong to the browser. */
  textSelected?: boolean;
}

export interface ShortcutContext {
  hasSelection: boolean;
  /** Writers only: paste, cut, duplicate and delete change the board. */
  canEdit: boolean;
}

export function resolveShortcut(k: KeyInput, ctx: ShortcutContext): ShortcutAction | null {
  if (k.typing || k.defaultPrevented || k.layered) return null;
  const mod = k.ctrlKey || k.metaKey;
  const key = k.key.length === 1 ? k.key.toLowerCase() : k.key;

  if (mod && !k.altKey) {
    if (key === 'z') return k.shiftKey ? 'redo' : 'undo';
    if (key === 'y' && !k.shiftKey) return 'redo';
    if (key === 'g' && !k.shiftKey) return 'collapse-all';
    if (key === 'f' && !k.shiftKey) return 'find';
    if (key === 'c' && !k.shiftKey) return ctx.hasSelection && !k.textSelected ? 'copy' : null;
    if (key === 'x' && !k.shiftKey) {
      return ctx.hasSelection && ctx.canEdit && !k.textSelected ? 'cut' : null;
    }
    if (key === 'v' && !k.shiftKey) return ctx.canEdit ? 'paste' : null;
    if (key === 'd' && !k.shiftKey) return ctx.hasSelection && ctx.canEdit ? 'duplicate' : null;
    return null;
  }
  if (k.altKey && !mod && !k.shiftKey && (key === 'g' || k.code === 'KeyG')) return 'gantt-only';
  if (mod || k.altKey) return null;
  if (k.key === 'Delete') return ctx.hasSelection && ctx.canEdit ? 'delete' : null;
  if (k.key === '/' && !k.shiftKey) return 'search';
  if (k.key === '?') return 'help';
  return null;
}

/**
 * True while something layered over the board owns the keyboard: an open dialog
 * (the item drawer and every Modal are <dialog>), or a target inside a menu.
 * Delete or Ctrl+Z pressed there must never reach the rows behind it.
 */
export function isLayered(target: EventTarget | null, doc: Document): boolean {
  if (doc.querySelector('dialog[open]') !== null) return true;
  if (!(target instanceof Element)) return false;
  return (
    target.closest('[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]') !== null
  );
}

/** True for a target whose keys belong to itself. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(type);
  }
  return false;
}
