// The keyboard map shown by `?` (design.md §9.3), as data. `Mod` is Ctrl, or Cmd
// on macOS; the dialog swaps it at render time. Grouped as the design groups it.

export interface ShortcutRow {
  keys: string[][];
  action: string;
}

export interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Move',
    rows: [
      { keys: [['\u2191'], ['\u2193'], ['\u2190'], ['\u2192']], action: 'Move between cells' },
      { keys: [['Home'], ['End']], action: 'Row start or end' },
      {
        keys: [
          ['Mod', 'Home'],
          ['Mod', 'End'],
        ],
        action: 'First or last cell',
      },
      { keys: [['PageUp'], ['PageDown']], action: 'Up or down 10 rows' },
      { keys: [['Tab'], ['Shift', 'Tab']], action: 'Next or previous cell' },
    ],
  },
  {
    title: 'Edit',
    rows: [
      { keys: [['Enter'], ['F2']], action: 'Edit the cell, or open details on the ID cell' },
      { keys: [['Esc']], action: 'Close the top layer, then clear the selection' },
      { keys: [['Mod', 'Z']], action: 'Undo' },
      {
        keys: [
          ['Mod', 'Shift', 'Z'],
          ['Mod', 'Y'],
        ],
        action: 'Redo',
      },
    ],
  },
  {
    title: 'Rows',
    rows: [
      { keys: [['Space']], action: 'Select or deselect the row' },
      {
        keys: [
          ['Shift', '\u2191'],
          ['Shift', '\u2193'],
        ],
        action: 'Extend the selection',
      },
      { keys: [['Mod', 'A']], action: 'Select all rows' },
      {
        keys: [
          ['Mod', 'C'],
          ['Mod', 'X'],
          ['Mod', 'V'],
        ],
        action: 'Copy, cut or paste below',
      },
      { keys: [['Mod', 'D']], action: 'Duplicate' },
      { keys: [['Delete']], action: 'Delete the selection' },
      {
        keys: [
          ['Alt', '\u2191'],
          ['Alt', '\u2193'],
        ],
        action: 'Move the row within its parent',
      },
      {
        keys: [
          ['Alt', 'Shift', '\u2192'],
          ['Alt', 'Shift', '\u2190'],
        ],
        action: 'Indent or outdent',
      },
      { keys: [['Shift', 'F10'], ['Menu']], action: 'Row menu' },
    ],
  },
  {
    title: 'View',
    rows: [
      { keys: [['Mod', 'G']], action: 'Collapse or expand all groups' },
      { keys: [['Alt', 'G']], action: 'Toggle Gantt only' },
      { keys: [['/']], action: 'Search this board' },
      { keys: [['?']], action: 'Keyboard shortcuts' },
    ],
  },
  {
    title: 'Gantt bars',
    rows: [
      { keys: [['\u2191'], ['\u2193']], action: 'Previous or next bar' },
      { keys: [['\u2190'], ['\u2192']], action: 'Move one working day (writers, items)' },
      {
        keys: [
          ['Shift', '\u2190'],
          ['Shift', '\u2192'],
        ],
        action: 'End one working day earlier or later',
      },
      { keys: [['Enter']], action: 'Open details' },
      { keys: [['\u2212'], ['=']], action: 'Zoom out or in' },
      { keys: [['T']], action: 'Scroll to today' },
    ],
  },
];
