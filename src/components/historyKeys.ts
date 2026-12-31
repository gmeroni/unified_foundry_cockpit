// Which keydown is an Undo / Redo shortcut, for UndoRedo.tsx. Its own module so
// the component file exports only the component (react-refresh) and the rule
// is testable without rendering.
//
// Editable fields keep Ctrl+Z for their own text undo; so does anything inside
// a dialog, an IME composition, and a key someone else already handled.

const NOT_TEXT = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** True when `el` keeps Ctrl+Z for itself. */
export function isEditable(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !NOT_TEXT.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/** Which history command, if any, a keydown asks for. */
export function historyCommand(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (event.defaultPrevented || event.isComposing || event.altKey) return null;
  if (!(event.ctrlKey || event.metaKey)) return null;
  const target = event.target instanceof Element ? event.target : null;
  if (isEditable(target) || target?.closest('dialog') != null) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && event.ctrlKey && !event.shiftKey) return 'redo';
  return null;
}
