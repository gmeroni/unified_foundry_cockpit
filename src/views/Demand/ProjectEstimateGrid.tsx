// ProjectEstimateGrid — the T4 editable grid for one project, and the focal
// element of the card: a role row per EstimateRow (editable label + a
// secondary skill-mapping caption + remove), a reference Rate column, 3
// FTE-by-month cells, a read-only row total, and a per-month totals footer.

import { useEffect, useMemo, useState, type FocusEvent } from 'react';
import type { EstimateRow, Project } from '../../domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { formatFte, formatMoney } from '../../lib/format';
import { DataGrid, type DataGridColumn, type DataGridFooterCell } from '../../components/DataGrid';
import { FteCell } from '../../components/cells/FteCell';
import { Button, Select } from '../../components/ui';
import { useData, useOrderedSkills } from '../../state/hooks';
import { useStore } from '../../state/store';
import { ROLE_LABELS, ROLE_SKILL } from '../../state/seed';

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
  const skills = useOrderedSkills();
  const updateEstimateRow = useStore((s) => s.updateEstimateRow);
  const removeEstimateRow = useStore((s) => s.removeEstimateRow);
  const setEstimate = useStore((s) => s.setEstimate);
  const addEstimateRow = useStore((s) => s.addEstimateRow);
  const setRowRateOverride = useStore((s) => s.setRowRateOverride);

  // The month columns are driven by the GLOBAL estimate horizon (may span
  // beyond Q3 into Q4+), not the capacity quarter (`data.period.months`).
  const estimateMonths = data.estimateMonths;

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

  const flexRateFor = (skillProfileId: string): number => {
    const skill = skillById.get(skillProfileId);
    return skill?.premiumFlex ? data.rateConfig.flexPremiumRate : data.rateConfig.flexSimpleRate;
  };

  const rateOptions = useMemo(
    () => [
      { value: '', label: 'Auto' },
      { value: String(data.rateConfig.baselineRate), label: formatMoney(data.rateConfig.baselineRate) },
      { value: String(data.rateConfig.flexSimpleRate), label: formatMoney(data.rateConfig.flexSimpleRate) },
      {
        value: String(data.rateConfig.flexPremiumRate),
        label: formatMoney(data.rateConfig.flexPremiumRate),
      },
    ],
    [data.rateConfig],
  );

  const autoRateTitle = `Auto flex rate. The first ${data.rateConfig.baselineThresholdMD} MD/quarter of contracted effort bill at the €${data.rateConfig.baselineRate} baseline instead.`;
  const overrideRateTitle = 'Flat €/day override — bills outside the baseline pool, no baseline discount.';

  const monthColumns: DataGridColumn<EstimateRow>[] = estimateMonths.map((month) => ({
    key: month,
    header: monthLabel(month),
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
      width: '240px',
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
      width: '112px',
      className: 'dg-col--summary',
      render: (row) => {
        const overridden = row.rateOverride != null;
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
            {!overridden && (
              <span className="num estimate-rate-cell__hint">
                auto {formatMoney(flexRateFor(row.skillProfileId))}
              </span>
            )}
          </div>
        );
      },
    },
    ...monthColumns,
    {
      key: 'total',
      header: 'Row total',
      align: 'right',
      className: 'dg-col--summary',
      render: (row) => <span className="num">{formatFte(rowTotal(row))}</span>,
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

  const footer: DataGridFooterCell[] = [
    { key: 'foot-role', content: 'Totals', sticky: true, align: 'left' },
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
          {formatFte(estimateMonths.reduce((sum, m) => sum + monthTotal(m), 0))}
        </span>
      ),
      align: 'right' as const,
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
      <DataGrid columns={columns} groups={groups} footer={footer} rows={rows} rowKey={(row) => row.id} />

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
