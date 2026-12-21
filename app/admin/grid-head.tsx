// The grant grid's two header rows, and the workspace each page belongs to.
//
// ROW 1 IS THE WORKSPACE BANDS, row 2 IS ONE HEADING PER PAGE. Every page's
// heading is its own PAGE_LABEL: the two settings pages say "Financials settings"
// and "Planning settings", so no two columns read the same and no column needs a
// workspace row above it to be told apart. Identity and Actions span both rows.
//
// THE BAND'S COUNT IS THE LENGTH OF THE PAGE LIST, not a number typed here, so a
// page added to src/domain/pages.ts changes the band and the grid together.
//
// NO 'use client'. This renders inside the server component (./page.tsx). It
// imports only src/domain/pages.ts and src/components/topnav/workspaces.ts, which
// hold nothing but names and labels. ./workspace-of.ts is where `workspaceOf` lives.

import { FINANCIALS_PAGES, PAGE_LABEL, PLANNING_PAGES, type PageId } from '@/domain/pages';
import { WORKSPACE_LABEL, type WorkspaceId } from '@/components/topnav/workspaces';

function Band({ workspace, pages }: { workspace: WorkspaceId; pages: readonly PageId[] }) {
  return (
    <th scope="colgroup" colSpan={pages.length} className="state-admin__ws">
      {WORKSPACE_LABEL[workspace]}{' '}
      <span className="state-admin__count">· {pages.length} pages</span>
    </th>
  );
}

export function GridHead() {
  return (
    <thead>
      <tr>
        <th scope="col" rowSpan={2} className="state-admin__head">
          Identity
        </th>
        <Band workspace="financials" pages={FINANCIALS_PAGES} />
        <Band workspace="planning" pages={PLANNING_PAGES} />
        <th scope="col" rowSpan={2} className="state-admin__head state-admin__right">
          Actions
        </th>
      </tr>
      <tr>
        {[...FINANCIALS_PAGES, ...PLANNING_PAGES].map((page) => (
          <th
            key={page}
            scope="col"
            className={`state-admin__page${page === PLANNING_PAGES[0] ? ' state-admin__page--first' : ''}`}
          >
            {PAGE_LABEL[page]}
          </th>
        ))}
      </tr>
    </thead>
  );
}
