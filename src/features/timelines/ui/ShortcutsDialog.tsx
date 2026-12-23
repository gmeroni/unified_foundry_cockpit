'use client';

// The `?` dialog (design.md §6.11): the keyboard map in two columns of grouped
// tables, keys as <kbd>. Content is shortcutList.ts, which is §9.3.
//
// A HOUSE MODAL, so focus is trapped, Esc closes and focus returns to the
// invoker. Its body is wrapped in a `.tl-root` element because the Modal portals
// to <body>, outside the page's own `.tl-root`, and every Timelines rule is
// scoped under that class.

import { Modal } from '@/components/ui';
import { SHORTCUT_GROUPS } from './shortcutList';

export interface ShortcutsDialogProps {
  open: boolean;
  onClose(): void;
}

function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const mod = isMac() ? 'Cmd' : 'Ctrl';
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts">
      <div className="tl-root tl-shortcuts">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="tl-shortcuts__group">
            <h3 className="tl-shortcuts__title">{group.title}</h3>
            <table className="tl-shortcuts__table">
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.action}>
                    <th scope="row" className="tl-shortcuts__action">
                      {row.action}
                    </th>
                    <td className="tl-shortcuts__keys">
                      {row.keys.map((combo, i) => (
                        <span key={combo.join('+')} className="tl-shortcuts__combo">
                          {i > 0 ? <span className="tl-shortcuts__or"> or </span> : null}
                          {combo.map((k, j) => (
                            <span key={`${k}-${j}`}>
                              {j > 0 ? '+' : ''}
                              <kbd>{k === 'Mod' ? mod : k}</kbd>
                            </span>
                          ))}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </Modal>
  );
}
