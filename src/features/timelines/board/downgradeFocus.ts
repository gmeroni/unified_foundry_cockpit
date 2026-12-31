/**
 * Where focus goes when a permission downgrade (or an archive) removes the
 * control that held it (design.md "Permission downgraded": focus moves to the
 * focused row's ID cell). Without this, focus falls to <body> and a keyboard or
 * screen reader user is thrown back to the top of the page.
 *
 * Order: focus that survived stays; an open modal dialog keeps it (the page
 * behind is inert); else the focused row's ID cell, or its first cell when ID
 * is hidden; else the board heading.
 */

export function refocusAfterDowngrade(
  root: ParentNode,
  focusedRowId: string | null,
  doc: Document = document,
): HTMLElement | null {
  const active = doc.activeElement;
  if (active && active !== doc.body && active.isConnected) return null;
  const modal = doc.querySelector<HTMLDialogElement>('dialog[open]');
  let target: HTMLElement | null = modal;
  if (!target && focusedRowId) {
    const row = root.querySelector(`.tl-trow[data-row-id="${CSS.escape(focusedRowId)}"]`);
    target =
      row?.querySelector<HTMLElement>('[role="gridcell"][data-col="num"]') ??
      row?.querySelector<HTMLElement>('[role="gridcell"][data-col]') ??
      null;
  }
  target ??= doc.querySelector<HTMLElement>('.tl-boardhead__h1');
  target?.focus();
  return target;
}
