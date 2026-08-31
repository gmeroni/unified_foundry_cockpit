// ProjectEstimateGrid — the T4 editable grid for one project, and the focal
// element of the card: a role row per EstimateRow (editable label + a
// secondary skill-mapping caption + remove), a reference Rate column, 3
// FTE-by-month cells, a read-only row total, and a per-month totals footer.

import { useEffect, useMemo, useState, type FocusEvent } from 'react';
import type { EstimateRow, Project } from '../../domain/types';
import { usesNewRates } from '../../domain/rates';
import { businessDaysInMonth, monthLabel, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { formatFte, formatMoney, formatMoneyK } from '../../lib/format';
import { DataGrid, type DataGridColumn, type DataGridFooterCell } from '../../components/DataGrid';
import { FteCell } from '../../components/cells/FteCell';
import { Button, Select } from '../../components/ui';
import { useCost, useData, useOrderedSkills } from '../../state/hooks';
import { useStore } from '../../state/store';
import { ROLE_LABELS, ROLE_SKILL } from '../../state/seed';
import { ProjectHorizonBar } from './ProjectHorizonBar';

export interface ProjectEstimateGridProps {
  project: Project;
}

/** Small controlled text field: local draft, commits (trimmed) on blur. */
function RoleLabelInput({
  row,
  onCommit,
}: {
  row: EstimateRow;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(row.roleLabel);
  useEffect(() => setDraft(row.roleLabel), [row.id, row.roleLabel]);

  const commit = (e: FocusEvent<HTMLInputElement>) => {
    const trimmed = e.target.value.trim();
    if (trimmed && trimmed !== row.roleLabel) {
      onCommit(trimmed);
    } else {
      setDraft(row.roleLabel);
    }
  };

  return (
    <input
      className="estimate-role__label"
      value={draft}
      aria-label="Role label"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
    />
  );
}

export function ProjectEstimateGrid({ project }: ProjectEstimateGridProps) {
  const data = useData();
  const cost = useCost();
  const skills = useOrderedSkills();
  const updateEstimateRow = useStore((s) => s.updateEstimateRow);
  const removeEstimateRow = useStore((s) => s.removeEstimateRow);
  const setEstimate = useStore((s) => s.setEstimate);
  const addEstimateRow = useStore((s) => s.addEstimateRow);
  const setRowRateOverride = useStore((s) => s.setRowRateOverride);

  // The month columns are driven by THIS project's own estimate horizon (each
  // project spans its own months), not the global union or the capacity quarter.
  const estimateMonths = useMemo(
    () => [...project.estimateMonths].sort(),
    [project.estimateMonths],
  );

  const rows = useMemo(
    () =>
      data.estimateRows
        .filter((r) => r.projectId === project.id)
        .sort((a, b) => a.order - b.order),
    [data.estimateRows, project.id],
  );

  const estimateByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of data.estimates) map.set(`${e.rowId}|${e.monthKey}`, e.fte);
    return map;
  }, [data.estimates]);

  const skillOptions = useMemo(() => skills.map((s) => ({ value: s.id, label: s.name })), [skills]);
  const skillById = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);

  const defaultSkillIdFor = (label: string): string => {
    const wantedName = ROLE_SKILL[label];
    const bySkillName = wantedName ? skills.find((s) => s.name === wantedName) : undefined;
    return (bySkillName ?? skills[0])?.id ?? '';
  };

  const [newLabel, setNewLabel] = useState('');
  const [newSkillId, setNewSkillId] = useState(() => defaultSkillIdFor(''));
  const [skillTouched, setSkillTouched] = useState(false);

  useEffect(() => {
    if (skillTouched) return;
    setNewSkillId(defaultSkillIdFor(newLabel));
    // defaultSkillIdFor is recomputed from `skills`/ROLE_SKILL each render; only
    // newLabel/skillTouched/skills should re-trigger the auto-default.
  }, [newLabel, skillTouched, skills]);

  const rowTotal = (row: EstimateRow): number =>
    estimateMonths.reduce((sum, m) => sum + (estimateByKey.get(`${row.id}|${m}`) ?? 0), 0);

  const monthTotal = (month: string): number =>
    rows.reduce((sum, row) => sum + (estimateByKey.get(`${row.id}|${month}`) ?? 0), 0);

  // This project's applicable flex rates — new (post-cutoff) or legacy — mirroring
  // the engine's project-aware pricing so the grid's hints reconcile with Actual.
  const isNewRates = usesNewRates(project);
  const flexSimpleRate = isNewRates
    ? data.rateConfig.newFlexSimpleRate
    : data.rateConfig.flexSimpleRate;
  const flexPremiumRate = isNewRates
    ? data.rateConfig.newFlexPremiumRate
    : data.rateConfig.flexPremiumRate;

  const flexRateFor = (skillProfileId: string): number => {
    const skill = skillById.get(skillProfileId);
    return skill?.premiumFlex ? flexPremiumRate : flexSimpleRate;
  };

  // The project's whole-project tier per quarter (from useCost). An auto row
  // bills entirely at the €833 baseline when its project is baseline-tier that
  // quarter, else at its flex rate — no blend.
  const tierByQuarter = cost.projectTierByQuarter.get(project.id);

  const autoRateForCell = (row: EstimateRow, month: string): number => {
    const tier = tierByQuarter?.get(quarterKeyOf(month)) ?? 'flex';
    return tier === 'baseline' ? data.rateConfig.baselineRate : flexRateFor(row.skillProfileId);
  };

  // € cost of one cell = MD × its effective rate (flat override, else the auto
  // tiered rate). Mirrors the engine exactly, so per-month sums reconcile with
  // the project's Actual.
  const cellCost = (row: EstimateRow, month: string): number => {
    const fte = estimateByKey.get(`${row.id}|${month}`) ?? 0;
    if (fte <= 0) return 0;
    const md = fte * businessDaysInMonth(month, data.businessDayOverrides);
    const rate = row.rateOverride != null ? row.rateOverride : autoRateForCell(row, month);
    return md * rate;
  };

  // Monthly run rate = the team's € cost that month (descoped projects bill €0).
  const monthCost = (month: string): number =>
    project.descoped ? 0 : rows.reduce((sum, row) => sum + cellCost(row, month), 0);

  /**
   * What an AUTO row bills. Most rows sit in a single quarter/tier, so this is a
   * single rate (€833 baseline or its flex rate); a row spanning quarters with
   * different tiers gets an MD-weighted blend (flagged with ≈). Returns null when
   * the row has no priced cells yet.
   */
  const effectiveAutoRate = (row: EstimateRow): { rate: number; blended: boolean } | null => {
    let totalMD = 0;
    let totalCost = 0;
    const seen = new Set<number>();
    for (const month of estimateMonths) {
      const fte = estimateByKey.get(`${row.id}|${month}`) ?? 0;
      if (fte <= 0) continue;
      const md = fte * businessDaysInMonth(month, data.businessDayOverrides);
      const rate = autoRateForCell(row, month);
      seen.add(rate);
      totalCost += md * rate;
      totalMD += md;
    }
    if (totalMD <= 0) return null;
    return { rate: totalCost / totalMD, blended: seen.size > 1 };
  };

  const rateOptions = useMemo(
    () => [
      { value: '', label: 'Auto' },
      { value: String(data.rateConfig.baselineRate), label: formatMoney(data.rateConfig.baselineRate) },
      { value: String(flexSimpleRate), label: formatMoney(flexSimpleRate) },
      {
        value: String(flexPremiumRate),
        label: formatMoney(flexPremiumRate),
      },
    ],
    [data.rateConfig, flexSimpleRate, flexPremiumRate],
  );

  const autoRateTitle =
    `Auto — pooled tiered rate. The first ${data.rateConfig.baselineThresholdMD} MD/quarter of ALL auto effort ` +
    `bill at the €${data.rateConfig.baselineRate} baseline; the rest at flex (€${flexSimpleRate} ` +
    `simple / €${flexPremiumRate} premium). The hint shows the resulting blended €/day, not a flat rate. ` +
    `Set a flat rate below to bill outside the pool.`;
  const overrideRateTitle = 'Flat €/day override — bills outside the baseline pool, no baseline discount.';

  const monthColumns: DataGridColumn<EstimateRow>[] = estimateMonths.map((month) => ({
    key: month,
    // Short header (3-letter month) so columns stay narrow; the quarter band
    // above and the aria-label carry the full context.
    header: monthLabel(month).slice(0, 3),
    align: 'right',
    render: (row) => (
      <FteCell
        value={estimateByKey.get(`${row.id}|${month}`) ?? 0}
        onCommit={(v) => setEstimate(row.id, month, v)}
        min={0}
        step={0.1}
        ariaLabel={`${row.roleLabel} — ${monthLabel(month)}`}
      />
    ),
  }));

  const columns: DataGridColumn<EstimateRow>[] = [
    {
      key: 'role',
      header: 'Role',
      sticky: true,
      width: '168px',
      render: (row) => (
        <div className="estimate-role">
          <div className="estimate-role__main">
            <RoleLabelInput
              row={row}
              onCommit={(next) => updateEstimateRow(row.id, { roleLabel: next })}
            />
            <Button
              variant="ghost"
              size="sm"
              className="estimate-role__remove"
              aria-label={`Remove ${row.roleLabel}`}
              onClick={() => removeEstimateRow(row.id)}
            >
              ✕
            </Button>
          </div>
          <div className="estimate-role__skill">
            <span className="estimate-role__skill-arrow" aria-hidden="true">
              →
            </span>
            <Select
              size="sm"
              value={row.skillProfileId}
              onChange={(v) => updateEstimateRow(row.id, { skillProfileId: v })}
              options={skillOptions}
              ariaLabel="Skill mapping"
            />
          </div>
        </div>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      align: 'right',
      width: '96px',
      className: 'dg-col--summary',
      render: (row) => {
        const overridden = row.rateOverride != null;
        const effective = overridden ? null : effectiveAutoRate(row);
        return (
          <div
            className={'estimate-rate-cell' + (overridden ? ' estimate-rate-cell--override' : '')}
            title={overridden ? overrideRateTitle : autoRateTitle}
          >
            <Select
              size="sm"
              value={row.rateOverride == null ? '' : String(row.rateOverride)}
              onChange={(v) => setRowRateOverride(row.id, v === '' ? null : Number(v))}
              options={rateOptions}
              ariaLabel={`Rate override — ${row.roleLabel}`}
            />
            {!overridden &&
              (effective == null ? (
                // No priced cells yet — show the flex floor as the starting point.
                <span className="num estimate-rate-cell__hint">
                  flex {formatMoney(flexRateFor(row.skillProfileId))}
                </span>
              ) : (
                // The whole-project rate the engine applies (baseline €833 or flex).
                <span className="num estimate-rate-cell__hint">
                  auto {effective.blended ? '≈' : ''}
                  {formatMoney(effective.rate)}
                </span>
              ))}
          </div>
        );
      },
    },
    ...monthColumns,
    {
      key: 'avg',
      // A role's FTE across months AVERAGES (a monthly headcount doesn't sum).
      header: 'Avg',
      align: 'right',
      width: '64px',
      className: 'dg-col--summary',
      render: (row) => (
        <span className="num">{formatFte(rowTotal(row) / (estimateMonths.length || 1))}</span>
      ),
    },
  ];

  // Band the month columns by calendar quarter (Q3.26, Q4.26, ...) so it's
  // clear at a glance which months belong to which quarter once the horizon
  // is extended. Group spans must sum to columns.length, so the leading
  // Role/Rate columns and the trailing Row-total column are unlabeled span-1
  // groups.
  const quarterGroups = orderedQuarters(estimateMonths).map((quarterKey) => ({
    label: quarterKey,
    span: estimateMonths.filter((m) => quarterKeyOf(m) === quarterKey).length,
  }));

  const groups = [
    { label: '', span: 1 },
    { label: '', span: 1 },
    ...quarterGroups,
    { label: '', span: 1 },
  ];

  // Per month: SUM across roles (the month's team FTE). Last cell: AVERAGE those
  // monthly totals across the months (FTE doesn't sum over time).
  const totalsRow: DataGridFooterCell[] = [
    { key: 'foot-role', content: 'Totals (FTE)', sticky: true, align: 'left' },
    { key: 'foot-rate', content: '', align: 'right' },
    ...estimateMonths.map((month) => ({
      key: `foot-${month}`,
      content: <span className="num">{formatFte(monthTotal(month))}</span>,
      align: 'right' as const,
    })),
    {
      key: 'foot-total',
      content: (
        <span className="num">
          {formatFte(
            estimateMonths.reduce((sum, m) => sum + monthTotal(m), 0) / (estimateMonths.length || 1),
          )}
        </span>
      ),
      align: 'right' as const,
    },
  ];

  // Second footer row: the team's monthly run rate (€/month), compact so it fits
  // the narrow month columns; the last cell is the project's total.
  const runRateRow: DataGridFooterCell[] = [
    {
      key: 'rr-role',
      content: 'Run rate',
      sticky: true,
      align: 'left',
      className: 'dg-foot-runrate',
    },
    { key: 'rr-rate', content: '', align: 'right', className: 'dg-foot-runrate' },
    ...estimateMonths.map((month) => ({
      key: `rr-${month}`,
      content: <span className="num">{formatMoneyK(monthCost(month))}</span>,
      align: 'right' as const,
      className: 'dg-foot-runrate',
    })),
    {
      key: 'rr-total',
      // Average monthly run rate (consistent with the "Avg" column); the project
      // total € lives in the card's Actual stat.
      content: (
        <span className="num">
          {formatMoneyK(
            estimateMonths.reduce((sum, m) => sum + monthCost(m), 0) / (estimateMonths.length || 1),
          )}
        </span>
      ),
      align: 'right' as const,
      className: 'dg-foot-runrate',
    },
  ];

  const handleAdd = () => {
    const label = newLabel.trim();
    if (!label || !newSkillId) return;
    addEstimateRow(project.id, label, newSkillId);
    setNewLabel('');
    setSkillTouched(false);
  };

  return (
    <div className="estimate-grid">
      <ProjectHorizonBar project={project} />

      <DataGrid
        columns={columns}
        groups={groups}
        footerRows={[totalsRow, runRateRow]}
        rows={rows}
        rowKey={(row) => row.id}
        fit
      />

      <div className="estimate-grid__add">
        <input
          className="estimate-grid__add-label"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Role label"
          aria-label="New role label"
          list="estimate-role-suggestions"
        />
        <datalist id="estimate-role-suggestions">
          {ROLE_LABELS.map((label) => (
            <option key={label} value={label} />
          ))}
        </datalist>
        <Select
          size="sm"
          value={newSkillId}
          onChange={(v) => {
            setNewSkillId(v);
            setSkillTouched(true);
          }}
          options={skillOptions}
          ariaLabel="New role skill"
        />
        <Button
          variant="subtle"
          size="sm"
          disabled={!newLabel.trim() || !newSkillId}
          onClick={handleAdd}
        >
          Add role
        </Button>
      </div>
    </div>
  );
}

export default ProjectEstimateGrid;
