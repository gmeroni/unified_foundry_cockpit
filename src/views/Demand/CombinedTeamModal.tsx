// CombinedTeamModal — an on-the-fly, read-only "what does the merged team look
// like?" popup for a hand-picked set of projects. Nothing is saved: it sums the
// selected projects' T4 estimates into one skill × month FTE grid (the same
// engine roll-up the Demand page uses, scoped to these project IDs), banded by
// quarter, with a selected-quarter Avg column and a monthly-team-total footer.
//
// Roles are free text per project, so the merge aggregates on the normalized
// SKILL each role maps to (the axis the engine sums on). Descoped projects are
// excluded by the roll-up. Only skills with >0 FTE across the set are shown so
// the table reads as a team composition, not a full skill matrix.

import { useCallback, useMemo } from 'react';
import type { SkillProfile } from '@/domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf, quarterMonths } from '@/engine';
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
import { sequentialTintStyle } from '@/lib/tint';
import { indexFteBySkillMonth, skillMonthKey } from '@/engine/rollup';
import './CombinedTeamModal.css';
import { bandGroups } from '@/components/bandGroups';
import { averageOverMonths } from '@/engine/rollup';

export interface CombinedTeamModalProps {
  open: boolean;
  onClose: () => void;
  /** Projects to merge. Stable reference recommended (memoized in the parent). */
  projectIds: ReadonlyArray<string>;
}

// Module-level (not a per-render closure): a stable header renderer for the
// per-quarter/overall Avg columns so it never invalidates the `columns` memo.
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

  // Months = union of the picked projects' own horizons (each project spans its
  // own months), sorted; falls back to the selected quarter when empty.
  const months = useMemo(() => {
    const set = new Set<string>();
    for (const p of pickedProjects) for (const m of p.estimateMonths) set.add(m);
    const arr = [...set].sort();
    return arr.length > 0 ? arr : quarterMonths(selectedQuarter);
  }, [pickedProjects, selectedQuarter]);

  const demand = useDemandBySkillMonth(months, projectIds);

  const demandByKey = useMemo(() => indexFteBySkillMonth(demand), [demand]);

  // Only skills the merged team actually needs (any FTE across the horizon).
  const teamSkills = useMemo(
    () =>
      skills.filter((s) => months.some((m) => (demandByKey.get(skillMonthKey(s.id, m)) ?? 0) > 0)),
    [skills, months, demandByKey],
  );

  const maxCell = useMemo(() => demand.reduce((m, c) => (c.fte > m ? c.fte : m), 0), [demand]);

  // Quarters spanned + the (chronological) months within each. Drives the
  // per-quarter Avg subtotal columns and the group bands.
  const quarters = useMemo(() => orderedQuarters(months), [months]);
  const monthsByQuarter = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const q of quarters)
      m.set(
        q,
        months.filter((mo) => quarterKeyOf(mo) === q),
      );
    return m;
  }, [quarters, months]);

  // Team total FTE per month, in one pass — shared by the footer and every
  // average below (per-skill, per-quarter, overall, and the header teaser).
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
  // rather than on every render.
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

  // Header teaser: combined avg monthly team size, scoped to the selected
  // quarter's months present in the horizon (matches the Demand rollup).
  const avgMonths = useMemo(
    () => quarterMonths(selectedQuarter).filter((m) => months.includes(m)),
    [selectedQuarter, months],
  );
  const combinedAvg = teamAvg(avgMonths);

  // Columns: Skill, then each quarter's months followed by that quarter's Avg
  // subtotal, then an Overall Avg across the whole horizon. Memoized so the
  // identity is stable across renders that don't touch these deps (lets
  // DataGrid's own per-column memos — sticky offsets, base cell style — hit).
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
    for (const q of quarters) {
      for (const month of monthsByQuarter.get(q) ?? []) {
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
      cols.push({
        key: `avg-${q}`,
        header: avgHead(q),
        align: 'right',
        className: 'dg-col--summary',
        render: (skill) => (
          <span className="num">{formatFte(skillAvg(skill.id, monthsByQuarter.get(q) ?? []))}</span>
        ),
      });
    }
    cols.push({
      key: 'avg-overall',
      header: avgHead('Overall'),
      align: 'right',
      className: 'dg-col--summary',
      render: (skill) => <span className="num">{formatFte(skillAvg(skill.id, months))}</span>,
    });
    return cols;
  }, [quarters, monthsByQuarter, demandByKey, maxCell, months, skillAvg]);

  // Footer: per-month team totals, each quarter's Avg subtotal, then Overall Avg.
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: 'Total team', sticky: true, align: 'left' },
    ];
    for (const q of quarters) {
      for (const m of monthsByQuarter.get(q) ?? []) {
        cells.push({ key: `t-${m}`, content: formatFte(teamMonthTotal(m)), align: 'right' });
      }
      cells.push({
        key: `favg-${q}`,
        content: formatFte(teamAvg(monthsByQuarter.get(q) ?? [])),
        align: 'right',
        className: 'dg-col--summary',
      });
    }
    cells.push({
      key: 'favg-overall',
      content: formatFte(teamAvg(months)),
      align: 'right',
      className: 'dg-col--summary',
    });
    return cells;
  }, [quarters, monthsByQuarter, teamMonthTotal, teamAvg, months]);

  // Group bands: Skill (blank), each quarter spanning its months + its Avg col,
  // then a blank band over the Overall Avg.
  const groups = useMemo<DataGridGroup[]>(() => {
    return bandGroups({
      keys: quarters,
      // +1 for the quarter's own average column, which sits inside its band.
      span: (q) => (monthsByQuarter.get(q)?.length ?? 0) + 1,
      className: (q) => (q === selectedQuarter ? 'dg__group--focus' : undefined),
      leading: 1, // the skill column
      trailing: 1, // the overall-average column
    });
  }, [quarters, monthsByQuarter, selectedQuarter]);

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
          <div className="combined-team__projects" aria-label="Merged projects">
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

        <DataGrid
          columns={columns}
          groups={groups}
          footer={footer}
          rows={teamSkills}
          rowKey={(skill) => skill.id}
          fit
          caption={`Combined team by skill × month across ${pickedProjects.length} selected projects. Roles aggregate on their mapped skill; Descoped projects excluded. Avg columns are the average monthly FTE per quarter and overall. Temporary view — nothing is saved.`}
          emptyTitle="No team demand"
          emptyHint="The selected projects have no priced estimate cells (or are all descoped)."
        />
      </div>
    </Modal>
  );
}

export default CombinedTeamModal;
