'use client';

/**
 * What the rendered rows need of in-app find: the query to mark inside their text
 * and the id of the current match. A context, not props, so the memoised row
 * views of both panes read it without BoardFrame threading it through TablePane,
 * GanttPane and every cell. Outside a board, or with the bar closed, it is blank
 * and a row renders exactly as before.
 */

import { createContext, useContext } from 'react';

export interface FindMarks {
  needle: string;
  currentId: string | null;
}

export const NO_FIND: FindMarks = { needle: '', currentId: null };

export const FindContext = createContext<FindMarks>(NO_FIND);

export function useFindMarks(): FindMarks {
  return useContext(FindContext);
}
