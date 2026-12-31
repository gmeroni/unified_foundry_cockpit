// The toolbar: find a project, narrow the list, change its order, act on all
// of it.
//
// IT STOPPED BEING A PAGE HEADER. What was here was a sticky bar carrying an
// `<h1>`, a six-control cluster, four buttons and a quarter chip — the page's
// title and its controls in one object, pinned under the nav, ~96px tall at
// 1280 and taller whenever it wrapped. The title is the hero's job now and the
// quarter is stated three times above this (eyebrow, ledger caption, the note
// under the section head), so what is left is six controls and a count.
//
// AND IT STOPPED BEING STICKY, WHICH IS THE PART WORTH ARGUING. A sticky bar
// whose height is a function of viewport width is also the reason the section
// headings below could never be sticky — projectSections.css says so in as
// many words: "there is no correct static `top` for a second sticky layer
// underneath it". One sticky layer on this page is the rail, and the rail is
// the thing worth keeping on screen while you edit, because it is the
// CONSEQUENCE of the edit. A filter control is not: you set it once and then
// work.
//
// THE COUNT KEEPS ITS SHAPE. `N of M`, one element, nothing else on the page
// matching `/^\d+ of \d+$/` — announcement.test.tsx reads it off the screen and
// asserts the live region says the same thing, which is the only way to catch
// a count derived twice and drifting. projectSections.css's section counts are
// bare numbers for the same reason.
//
// EXPAND ALL / COLLAPSE ALL USE aria-disabled, NOT disabled: when the click that
// empties one of them lands, a natively disabled button drops focus to <body>.

import Link from 'next/link';
import { useId } from 'react';
import { Button, DownloadIcon, SearchField, Select, type SelectOption } from '@/components/ui';
import { SORT_OPTIONS, type SortKey } from './projectFinder';

export interface EstimatesToolbarProps {
  query: string;
  onQuery: (value: string) => void;
  filter: string;
  onFilter: (value: string) => void;
  filterOptions: SelectOption[];
  sortKey: SortKey;
  onSort: (value: SortKey) => void;
  /** Projects on the page, and projects still in the plan. */
  inView: number;
  liveCount: number;
  onCollapseAll: () => void;
  onExpandAll: () => void;
  collapseDisabled: boolean;
  expandDisabled: boolean;
  onExport: () => void;
  /** Downloads the grids of the projects in view as a CSV. */
  onExportCsv: () => void;
  exportDisabled: boolean;
  onAdd: () => void;
}

export function EstimatesToolbar(p: EstimatesToolbarProps) {
  const scopeId = useId();
  return (
    <div className="dm-tools">
      {/* <search> is the landmark for find/filter controls; display: contents in
          demand.css keeps its children laid out as direct items of the toolbar. */}
      <search className="dm-tools__find">
        <span id={scopeId} className="dm-sr">
          Searches names, descriptions and Work Order codes, across every quarter, not just this
          one.
        </span>
        <SearchField
          size="sm"
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          placeholder="Search projects"
          aria-label="Search projects"
          aria-describedby={scopeId}
          title="Searches names, descriptions and Work Order codes — across every quarter, not just this one."
        />

        <Select
          size="sm"
          value={p.filter}
          onChange={p.onFilter}
          options={p.filterOptions}
          ariaLabel="Filter projects"
        />

        <Select
          size="sm"
          value={p.sortKey}
          onChange={(v) => p.onSort(v as SortKey)}
          options={SORT_OPTIONS as unknown as SelectOption[]}
          ariaLabel="Sort projects"
        />
      </search>

      <span className="dm-tools__count num">
        {p.inView} of {p.liveCount}
      </span>

      <span className="dm-tools__gap" />

      {/* SCENARIOS LIVE UNDER QUOTATIONS, with no nav entry of their own: they
          are Quotations' (same grant), and a what-if is a question asked of the
          estimates on this page. docs/design/2026-12-scenarios.md, Placement. */}
      <Link
        className="ui-btn ui-btn--ghost ui-btn--sm"
        href="/scenarios"
        title="Copy the plan, try a change, compare it with the live plan, and apply it"
      >
        Scenarios
      </Link>

      <Button
        variant="secondary"
        size="sm"
        onClick={() => !p.collapseDisabled && p.onCollapseAll()}
        aria-disabled={p.collapseDisabled || undefined}
      >
        Collapse all
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => !p.expandDisabled && p.onExpandAll()}
        aria-disabled={p.expandDisabled || undefined}
      >
        Expand all
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={p.onExport}
        disabled={p.exportDisabled}
        title="Export a summary of pipeline or Work-Order amounts"
      >
        <DownloadIcon /> Export
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={p.onExportCsv}
        disabled={p.inView === 0}
        title="Download the estimate grids of the projects in view (FTE by month) as a CSV"
      >
        <DownloadIcon /> CSV
      </Button>
      <Button size="sm" onClick={p.onAdd}>
        Add project
      </Button>
    </div>
  );
}

export default EstimatesToolbar;
