// The workspace a page belongs to, read off the page lists in src/domain/pages.ts.
//
// IN ITS OWN FILE, not ./grid-head.tsx: a component module that also exports a
// function fails react-refresh's only-export-components rule, and ./user-actions.tsx
// needs this too. It imports only pages.ts and the workspace labels.

import { FINANCIALS_PAGES, type PageId } from '@/domain/pages';
import type { WorkspaceId } from '@/components/topnav/workspaces';

export function workspaceOf(page: PageId): WorkspaceId {
  return FINANCIALS_PAGES.includes(page) ? 'financials' : 'planning';
}
