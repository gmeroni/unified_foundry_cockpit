// The board-wide keyboard shortcuts of §9.3 as the pure resolver sees them.

import { describe, expect, it } from 'vitest';
import { resolveShortcut } from './shortcuts';
import type { KeyInput, ShortcutContext } from './shortcuts';

const key = (k: string, over: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  typing: false,
  ...over,
});
const writer: ShortcutContext = { hasSelection: true, canEdit: true };

describe('resolveShortcut', () => {
  it('undo and redo, with Ctrl or Cmd', () => {
    expect(resolveShortcut(key('z', { ctrlKey: true }), writer)).toBe('undo');
    expect(resolveShortcut(key('z', { metaKey: true }), writer)).toBe('undo');
    expect(resolveShortcut(key('Z', { ctrlKey: true, shiftKey: true }), writer)).toBe('redo');
    expect(resolveShortcut(key('y', { ctrlKey: true }), writer)).toBe('redo');
  });

  it('clipboard and duplicate need a selection', () => {
    expect(resolveShortcut(key('c', { ctrlKey: true }), writer)).toBe('copy');
    expect(resolveShortcut(key('x', { ctrlKey: true }), writer)).toBe('cut');
    expect(resolveShortcut(key('d', { ctrlKey: true }), writer)).toBe('duplicate');
    const none = { hasSelection: false, canEdit: true };
    expect(resolveShortcut(key('c', { ctrlKey: true }), none)).toBeNull();
    expect(resolveShortcut(key('x', { ctrlKey: true }), none)).toBeNull();
    expect(resolveShortcut(key('d', { ctrlKey: true }), none)).toBeNull();
    expect(resolveShortcut(key('v', { ctrlKey: true }), none)).toBe('paste');
  });

  it('a reader can copy but not cut, paste, duplicate or delete', () => {
    const reader = { hasSelection: true, canEdit: false };
    expect(resolveShortcut(key('c', { ctrlKey: true }), reader)).toBe('copy');
    expect(resolveShortcut(key('x', { ctrlKey: true }), reader)).toBeNull();
    expect(resolveShortcut(key('v', { ctrlKey: true }), reader)).toBeNull();
    expect(resolveShortcut(key('d', { ctrlKey: true }), reader)).toBeNull();
    expect(resolveShortcut(key('Delete'), reader)).toBeNull();
  });

  it('Delete deletes the selection, Backspace never does', () => {
    expect(resolveShortcut(key('Delete'), writer)).toBe('delete');
    expect(resolveShortcut(key('Backspace'), writer)).toBeNull();
  });

  it('Ctrl+G collapses, Alt+G toggles Gantt only', () => {
    expect(resolveShortcut(key('g', { ctrlKey: true }), writer)).toBe('collapse-all');
    expect(resolveShortcut(key('g', { altKey: true }), writer)).toBe('gantt-only');
    expect(resolveShortcut(key('\u00a9', { altKey: true, code: 'KeyG' }), writer)).toBe(
      'gantt-only',
    );
    expect(resolveShortcut(key('g'), writer)).toBeNull();
  });

  it('/ searches and ? opens help', () => {
    expect(resolveShortcut(key('/'), writer)).toBe('search');
    expect(resolveShortcut(key('?', { shiftKey: true }), writer)).toBe('help');
  });

  it('never fires while typing or when another handler used the key', () => {
    for (const k of ['z', 'c', 'v', 'g']) {
      expect(resolveShortcut(key(k, { ctrlKey: true, typing: true }), writer)).toBeNull();
    }
    expect(resolveShortcut(key('/', { typing: true }), writer)).toBeNull();
    expect(resolveShortcut(key('?', { typing: true }), writer)).toBeNull();
    expect(resolveShortcut(key('Delete', { typing: true }), writer)).toBeNull();
    expect(resolveShortcut(key('z', { ctrlKey: true, defaultPrevented: true }), writer)).toBeNull();
  });

  it('ignores unrelated and modified keys', () => {
    expect(resolveShortcut(key('a'), writer)).toBeNull();
    expect(resolveShortcut(key('/', { ctrlKey: true }), writer)).toBeNull();
    expect(resolveShortcut(key('z', { ctrlKey: true, altKey: true }), writer)).toBeNull();
  });
});

describe('layers and text selection', () => {
  it('ignores every shortcut while a dialog or menu owns the keyboard', () => {
    expect(resolveShortcut(key('Delete', { layered: true }), writer)).toBeNull();
    expect(resolveShortcut(key('z', { ctrlKey: true, layered: true }), writer)).toBeNull();
  });

  it('leaves Ctrl+C and Ctrl+X to the browser when text is highlighted', () => {
    expect(resolveShortcut(key('c', { ctrlKey: true, textSelected: true }), writer)).toBeNull();
    expect(resolveShortcut(key('x', { ctrlKey: true, textSelected: true }), writer)).toBeNull();
    expect(resolveShortcut(key('c', { ctrlKey: true }), writer)).toBe('copy');
  });
});
