/**
 * The row's context menu items (design.md sections 6.8 and 11.4), as data. The
 * pane supplies the actions; this decides which items a row gets: readers get
 * Open and Copy only, groups get the group menu, items and sub-items the row menu.
 */

import type { RowEntry } from '../board/rowModel';
import type { ContextMenuItem } from '../ui/ContextMenu';

export interface RowMenuActions {
  open(): void;
  rename(): void;
  /** Groups only: opens the colour list in place of this menu. */
  changeColour(): void;
  addBelow(): void;
  addInside(): void;
  duplicate(): void;
  copy(): void;
  cut(): void;
  paste(): void;
  indent(): void;
  outdent(): void;
  moveUp(): void;
  moveDown(): void;
  toggleMilestone(): void;
  collapseAll(): void;
  remove(): void;
}

const item = (
  key: string,
  label: string,
  onSelect: () => void,
  more: { hint?: string; danger?: boolean; disabled?: boolean } = {},
): ContextMenuItem => ({ kind: 'item', key, label, onSelect, ...more });
const sep = (key: string): ContextMenuItem => ({ kind: 'separator', key });

export function rowMenuItems(
  entry: RowEntry,
  canEdit: boolean,
  a: RowMenuActions,
  o: { canPaste: boolean },
): ContextMenuItem[] {
  if (!canEdit) {
    return [
      item('open', 'Open details', a.open, { hint: 'Enter' }),
      item('copy', 'Copy', a.copy, { hint: 'Ctrl+C' }),
    ];
  }
  if (entry.level === 1) {
    return [
      item('open', 'Open details', a.open),
      item('rename', 'Rename', a.rename, { hint: 'F2' }),
      item('colour', 'Change colour\u2026', a.changeColour),
      sep('s1'),
      item('add-inside', 'Add item', a.addInside),
      item('duplicate', 'Duplicate group', a.duplicate, { hint: 'Ctrl+D' }),
      item('copy', 'Copy', a.copy, { hint: 'Ctrl+C' }),
      item('cut', 'Cut', a.cut, { hint: 'Ctrl+X' }),
      item('paste', 'Paste below', a.paste, { hint: 'Ctrl+V', disabled: !o.canPaste }),
      sep('s2'),
      item('up', 'Move up', a.moveUp, { hint: 'Alt+\u2191' }),
      item('down', 'Move down', a.moveDown, { hint: 'Alt+\u2193' }),
      item('collapse-all', 'Collapse all groups', a.collapseAll, { hint: 'Ctrl+G' }),
      sep('s3'),
      item('delete', 'Delete group\u2026', a.remove, { danger: true, hint: 'Del' }),
    ];
  }
  const out: ContextMenuItem[] = [
    item('open', 'Open details', a.open),
    sep('s1'),
    item('add-below', 'Add item below', a.addBelow),
  ];
  if (entry.level < 3) out.push(item('add-inside', 'Add sub-item', a.addInside));
  out.push(
    item('duplicate', 'Duplicate', a.duplicate, { hint: 'Ctrl+D' }),
    item('copy', 'Copy', a.copy, { hint: 'Ctrl+C' }),
    item('cut', 'Cut', a.cut, { hint: 'Ctrl+X' }),
    item('paste', 'Paste below', a.paste, { hint: 'Ctrl+V', disabled: !o.canPaste }),
    sep('s2'),
    item('indent', 'Indent', a.indent, { hint: 'Alt+Shift+\u2192', disabled: entry.level >= 3 }),
    item('outdent', 'Outdent', a.outdent, { hint: 'Alt+Shift+\u2190' }),
    item('up', 'Move up', a.moveUp, { hint: 'Alt+\u2191' }),
    item('down', 'Move down', a.moveDown, { hint: 'Alt+\u2193' }),
  );
  if (entry.leaf) {
    out.push(
      item(
        'milestone',
        entry.row.milestone ? 'Remove milestone' : 'Mark as milestone',
        a.toggleMilestone,
      ),
    );
  }
  out.push(sep('s3'), item('delete', 'Delete', a.remove, { danger: true, hint: 'Del' }));
  return out;
}
