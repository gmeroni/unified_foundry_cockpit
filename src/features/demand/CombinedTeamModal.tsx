// CombinedTeamModal — an on-the-fly, read-only "what does the merged team look
// like?" popup for a hand-picked set of projects. Nothing is saved: it sums the
// selected projects' T4 estimates into one skill × month FTE grid (the same
// engine roll-up the Demand page uses, scoped to these project IDs), with a
// monthly-team-total footer.
//
// SCOPED TO THE SELECTED QUARTER'S THREE MONTHS — quarterMonths(selectedQuarter),
// the line Cockpit and Capacity open with — and NOT to the union of the picked
// projects' horizons. That union ran to twenty month columns, a per-quarter Avg
// beside each and an Overall Avg, all inside a fixed-width modal with DataGrid
// `fit`: every header and every value rendered as an ellipsis ("S…", "0…"),
// which is not a table. One quarter is also the only scope this popup ever
// claimed — its own header reads "Avg · Q1.27" — and the scope the page behind
// it is already on: Demand hides projects whose effort sits entirely elsewhere.
//
// ONE QUARTER MEANS ONE AVG COLUMN. A per-quarter average and an "Overall"
// average over the same three months are the same number, so the Overall column
// and its footer cell are gone. The Avg sits OUTSIDE the quarter band (the band
// covers the months), which is why bandGroups below passes trailing: 1 —
// assertBandGroups throws in development if that count is ever wrong again.
//
// Roles are free text per project, so the merge aggregates on the normalized
// SKILL each role maps to (the axis the engine sums on). Descoped projects are
// excluded by the roll-up. Only skills with >0 FTE IN THE SELECTED QUARTER are
// shown, so the table reads as a team composition, not a full skill matrix — a
// project whose effort sits in other quarters contributes nothing here, which
// the empty state says out loud.

import { useCallback, useMemo } from 'react';
import type { SkillProfile } from '@/domain/types';
import { monthLabel, quarterMonths } from '@/engine';
import { formatFte } from '@/lib/format';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import { Modal } from '@/components/ui';
import { useData, useDemandBySkillMonth, useOrderedSkills } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { sequentialTintStyle } from '@/features/demand/tint';
import { indexFteBySkillMonth, skillMonthKey } from '@/engine/rollup';
import { bandGroups } from '@/components/bandGroups';
import { averageOverMonths } from '@/engine/rollup';

export interface CombinedTeamModalProps {
  open: boolean;
  onClose: () => void;
  /** Projects to merge. Stable reference recommended (memoized in the parent). */
  projectIds: ReadonlyArray<string>;
}

// Module-level (not a per-render closure): a stable header renderer for the Avg
// column so it never invalidates the `columns` memo.
function avgHead(label: string) {
  return (
    <span className="demand-rollup__avg-head">
      Avg
      <span className="demand-rollup__avg-q num">{label}</span>
    </span>
  );
}

export function CombinedTeamModal({ open, onClose, projectIds }: CombinedTeamModalProps) {
  const data = useData();
  const skills = useOrderedSkills();
  const { selectedQuarter } = useSelectedQuarter();

  const idSet = useMemo(() => new Set(projectIds), [projectIds]);

  // Named, in list order — for the header chips.
  const pickedProjects = useMemo(
    () => data.projects.filter((p) => idSet.has(p.id)).sort((a, b) => a.order - b.order),
    [data.projects, idSet],
  );

  // Months = the SELECTED QUARTER's three, the same one-liner Cockpit and
  // Capacity open with. See the header comment for why not the union of the
  // picked projects' horizons.
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);

  const demand = useDemandBySkillMonth(months, projectIds);

  const demandByKey = useMemo(() => indexFteBySkillMonth(demand), [demand]);

  // Only skills the merged team actually needs (any FTE in the selected quarter).
  const teamSkills = useMemo(
    () =>
      skills.filter((s) => months.some((m) => (demandByKey.get(skillMonthKey(s.id, m)) ?? 0) > 0)),
    [skills, months, demandByKey],
  );

  // Busiest cell IN THIS QUARTER, for the colour scale. Anchoring the ramp on a
  // max that is off-screen wastes its range and washes every visible cell pale;
  // the Cockpit's diverging scale is normalized per selected quarter for the
  // same reason. Colour is therefore not comparable across quarters.
  const maxCell = useMemo(() => demand.reduce((m, c) => (c.fte > m ? c.fte : m), 0), [demand]);

  // Team total FTE per month, in one pass — shared by the footer and every
  // average below (per-skill, the quarter's, and the header teaser).
  const teamTotalByMonth = useMemo(() => {
    const m = new Map<string, number>();
    for (const mo of months) {
      let sum = 0;
      for (const sk of teamSkills) sum += demandByKey.get(skillMonthKey(sk.id, mo)) ?? 0;
      m.set(mo, sum);
    }
    return m;
  }, [months, teamSkills, demandByKey]);

  // A headcount averages over months (never sums): avg monthly FTE over a span.
  // useCallback'd (not plain closures) so `columns`/`footer` below can depend
  // on them and only recompute when the underlying maps actually change,
  // rather than on every render. The month list stays an explicit argument so
  // "which months does this average?" is visible at the call site.
  const skillAvg = useCallback(
    (skillId: string, ms: string[]): number =>
      averageOverMonths(ms, (mo) => demandByKey.get(skillMonthKey(skillId, mo)) ?? 0),
    [demandByKey],
  );
  const teamMonthTotal = useCallback(
    (mo: string): number => teamTotalByMonth.get(mo) ?? 0,
    [teamTotalByMonth],
  );
  const teamAvg = useCallback(
    (ms: string[]): number => averageOverMonths(ms, teamMonthTotal),
    [teamMonthTotal],
  );

  // Header teaser: combined avg monthly team size. Identical to the footer's Avg
  // cell by construction — same three months, same function — which is what the
  // header was always claiming.
  const combinedAvg = teamAvg(months);

  // Columns: Skill, the quarter's three months, then the quarter's Avg.
  // Memoized so the identity is stable across renders that don't touch these
  // deps (lets DataGrid's own per-column memos — sticky offsets, base cell
  // style — hit).
  const columns = useMemo<DataGridColumn<SkillProfile>[]>(() => {
    const cols: DataGridColumn<SkillProfile>[] = [
      {
        key: 'skill',
        header: 'Skill',
        sticky: true,
        width: '180px',
        render: (skill) => skill.name,
      },
    ];
    for (const month of months) {
      cols.push({
        key: month,
        header: monthLabel(month),
        align: 'right',
        cellStyle: (skill) =>
          sequentialTintStyle(demandByKey.get(skillMonthKey(skill.id, month)) ?? 0, maxCell),
        render: (skill) => (
          <span className="num">
            {formatFte(demandByKey.get(skillMonthKey(skill.id, month)) ?? 0)}
          </span>
        ),
      });
    }
    // Stable key, not `avg-${selectedQuarter}`: it is the same column when the
    // quarter changes, so don't remount its cells.
    cols.push({
      key: 'avg',
      header: avgHead(selectedQuarter),
      align: 'right',
      className: 'dg-col--summary',
      render: (skill) => <span className="num">{formatFte(skillAvg(skill.id, months))}</span>,
    });
    return cols;
  }, [months, demandByKey, maxCell, skillAvg, selectedQuarter]);

  // Footer: per-month team totals, then the quarter's Avg. Must stay the same
  // length as `columns` — nothing asserts this one, it just misaligns.
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: 'Total team', sticky: true, align: 'left' },
    ];
    for (const m of months) {
      cells.push({ key: `t-${m}`, content: formatFte(teamMonthTotal(m)), align: 'right' });
    }
    cells.push({
      key: 'favg',
      content: formatFte(teamAvg(months)),
      align: 'right',
      className: 'dg-col--summary',
    });
    return cells;
  }, [months, teamMonthTotal, teamAvg]);

  // Group bands: Skill (blank), the selected quarter over its months, then a
  // blank band over the Avg. 1 + 3 + 1 = 5 = columns.length.
  const groups = useMemo<DataGridGroup[]>(
    () =>
      bandGroups({
        keys: [selectedQuarter],
        span: () => months.length,
        className: () => 'dg__group--focus',
        leading: 1, // the skill column
        trailing: 1, // the Avg column
      }),
    [selectedQuarter, months],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      className="combined-team-modal"
      title={
        <span className="combined-team__title">
          Combined team
          <span className="combined-team__count num">{pickedProjects.length} projects</span>
        </span>
      }
    >
      <div className="combined-team">
        <div className="combined-team__summary">
          <div className="combined-team__projects" role="group" aria-label="Merged projects">
            {pickedProjects.map((p) => (
              <span key={p.id} className="chip combined-team__chip" title={p.name}>
                {p.name}
              </span>
            ))}
          </div>
          <div className="combined-team__avg">
            <span className="combined-team__avg-label">Avg · {selectedQuarter}</span>
            <span className="combined-team__avg-value num">{formatFte(combinedAvg)} FTE/mo</span>
          </div>
        </div>

        {/* The long explanation, kept out of the table's caption (DataGrid renders
            the caption as a <caption>, which should stay short). */}
        <p className="dm-sr">
          {`Across ${pickedProjects.length} selected projects. Roles aggregate on their mapped skill; Descoped projects excluded. Avg is the quarter's monthly average. Temporary view — nothing is saved.`}
        </p>

        <DataGrid
          columns={columns}
          groups={groups}
          footer={footer}
          rows={teamSkills}
          rowKey={(skill) => skill.id}
          fit
          caption={`Combined team, ${selectedQuarter}: FTE by skill and month`}
          emptyTitle="No team demand"
          emptyHint={`None of the selected projects price effort into ${selectedQuarter} — they are descoped, or have no estimate rows yet.`}
        />
      </div>
    </Modal>
  );
}

export default CombinedTeamModal;
