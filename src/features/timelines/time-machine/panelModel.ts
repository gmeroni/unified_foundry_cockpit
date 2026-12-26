// The time machine panel's layout numbers and URL, as pure functions.
//
// OPEN STATE LIVES IN THE URL (`?panel=time-machine`) so a reload, a shared link and the
// old /time-machine address (a redirect) all land on the open panel. Collapsed or
// expanded is the person's preference (UserPrefs.timeMachineExpanded), not the URL's.
//
// EXPAND IS OFFERED ONLY WHEN THE BOARD KEEPS 960 px beside the 720 px panel and the
// 12 px gap, measured on the board body (the grid that holds scroller and panel), not
// on the viewport.

export const PANEL_WIDTH = { collapsed: 360, expanded: 720 } as const;
export const PANEL_GAP = 12;
/** The least width the board keeps beside an expanded panel. */
export const BOARD_MIN_WIDTH = 960;

const PANEL_VALUE = 'time-machine';

export function canExpand(bodyWidth: number): boolean {
  return bodyWidth - PANEL_WIDTH.expanded - PANEL_GAP >= BOARD_MIN_WIDTH;
}

export function isPanelOpen(search: URLSearchParams): boolean {
  return search.get('panel') === PANEL_VALUE;
}

/** The query string (no leading "?") with the panel opened or closed and everything else kept. */
export function panelQuery(search: URLSearchParams, open: boolean): string {
  const next = new URLSearchParams(search.toString());
  if (open) next.set('panel', PANEL_VALUE);
  else next.delete('panel');
  return next.toString();
}
