'use client';

// "Stories behind these figures": the check on the numbers. A closed disclosure
// under the selected row's chart listing every story the row counts, with its
// story points, its man-days and, in plain words, why it counts under this name.
// The footer sums the SIZED stories and is the row's backlog, in SP and in MD:
// open it, add up the column, and it is the figure in the ledger. A story with no
// Effort shows "—", is counted in the heading and is in neither sum.
//
// Calm on purpose: a native <details>, a compact table that scrolls sideways in
// the narrow rail rather than wrapping its figures, no controls. The derivations
// (which stories, the sums, the wording of the rule) are in burnModel.ts.

import { formatNum, matchedByText, storyRows, storyTotals } from './burnModel';
import type { PlanGroupRow } from './plansModel';

const DASH = '—';

export interface BurnStoriesProps {
  row: PlanGroupRow;
}

export function BurnStories({ row }: BurnStoriesProps) {
  const stories = storyRows(row);
  if (stories.length === 0) return null;
  const t = storyTotals(stories);

  return (
    <details className="pb-stories">
      <summary className="pb-stories__sum">Stories behind these figures ({t.count})</summary>
      {/* A scrollable region is focusable so a keyboard can scroll it (WCAG 2.1.1). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="pb-stories__scroll" tabIndex={0} role="region" aria-label="Stories list">
        <table className="pb-stories__t num">
          <caption className="pb-sr">Stories counted under {row.label}</caption>
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Title</th>
              <th scope="col">State</th>
              <th scope="col" className="pb-r">
                SP
              </th>
              <th scope="col" className="pb-r">
                MD
              </th>
              <th scope="col">Matched by</th>
            </tr>
          </thead>
          <tbody>
            {stories.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.id}</th>
                <td className="pb-stories__title" title={s.title}>
                  {s.title}
                </td>
                <td>{s.state}</td>
                <td className="pb-r">{s.sp === null ? DASH : formatNum(s.sp)}</td>
                <td className="pb-r">{s.md === null ? DASH : formatNum(s.md)}</td>
                <td>{matchedByText(s.rule, s.via)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={3}>
                {t.sized} sized of {t.count}
              </th>
              <td className="pb-r">{formatNum(t.sp)}</td>
              <td className="pb-r">{formatNum(t.md)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </details>
  );
}
