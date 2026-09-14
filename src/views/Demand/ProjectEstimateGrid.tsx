// ProjectEstimateGrid — the T4 editable grid for one project, and the focal
// element of the card: a role row per EstimateRow (editable label + a
// secondary skill-mapping caption + remove), a reference Rate column, 3
// FTE-by-month cells, a read-only row total, and a per-month totals footer.

import { useCallback, useMemo, useState } from 'react';
import type { EstimateRow, Project } from '@/domain/types';
import { cellMD, monthLabel, orderedQuarters, quarterKeyOf, resolveCellRate } from '@/engine';
import { formatFte, formatMoney, formatMoneyK } from '@/lib/format';
import { DataGrid, type DataGridColumn, type DataGridFooterCell } from '@/components/DataGrid';
import { FteCell } from '@/components/cells/FteCell';
import { Button, CloseIcon, Select } from '@/components/ui';
import { useCost, useData, useOrderedSkills } from '@/state/hooks';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { ROLE_LABELS, ROLE_SKILL } from '@/domain/roles';
import { rateCard, type RateCardEntry } from '@/domain/rates';
import { ProjectHorizonBar } from './ProjectHorizonBar';
import { bandGroups } from '@/components/bandGroups';
import { projectMonths } from '@/derive/project';
import { averageOverMonths } from '@/engine/rollup';

export interface ProjectEstimateGridProps {
  project: Project;
}

const overrideRateTitle =
  'Flat €/day override — bills outside the baseline pool, no baseline discount.';

/**
 * Short enough to survive the 96px Rate column: the € figure is the real
 * discriminator (two rates can both be "simple", one per era), so the era and
 * the flat-billing caveat live in the option's tooltip rather than its label.
 */
const RATE_KIND_LABEL: Record<RateCardEntry['kind'], string> = {
  baseline: 'base',
  flexSimple: 'simple',
  flexPremium: 'prem',
};

const RATE_KIND_TITLE: Record<RateCardEntry['kind'], string> = {
  baseline: 'the baseline rate',
  flexSimple: 'the flex rate for non-premium roles',
  flexPremium: 'the flex rate for premium roles',
};

function rateOptionTitle(entry: RateCardEntry): string {
  const era = entry.legacy ? ' on the LEGACY card (projects created before the rate cutoff)' : '';
  // Same number, different accounting — pinning the baseline rate is NOT being
  // baseline-tier, and that is the one mistake a five-rate list invites.
  const pinned =
    entry.kind === 'baseline'
      ? 'Pinning it is not the same as being baseline-tier: the row bills flat, outside the quarter budget — neither consuming it nor discounted by it.'
      : 'Bills flat, outside the quarter baseline budget.';
  return `${formatMoney(entry.rate)}/day — ${RATE_KIND_TITLE[entry.kind]}${era}. ${pinned}`;
}

/** Small controlled text field: local draft, commits (trimmed) on blur. */
function RoleLabelInput({ row, onCommit }: { row: EstimateRow; onCommit: (next: string) => void }) {
  // Escape now reverts here too — it used to do nothing, so a half-typed label
  // was committed by whatever the user clicked next.
  const { inputProps } = useCommittedDraft<string>({
    value: row.roleLabel,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    onCommit,
  });

  return <input className="estimate-role__label" aria-label="Role label" {...inputProps} />;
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
  const estimateMonths = useMemo(() => projectMonths(project), [project]);

  const rows = useMemo(
    () =>
      data.estimateRows.filter((r) => r.projectId === project.id).sort((a, b) => a.order - b.order),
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
  // Until the user picks a skill explicitly, the skill is DERIVED from the role
  // label — it was state kept in sync by an effect, which is a render behind by
  // construction. `pickedSkillId` holds only the explicit override.
  const [pickedSkillId, setPickedSkillId] = useState<string | null>(null);
  const newSkillId = pickedSkillId ?? defaultSkillIdFor(newLabel);

  /** One cell's FTE, 0 when absent (the collection is sparse). */
  const cellFte = useCallback(
    (row: EstimateRow, month: string): number => estimateByKey.get(`${row.id}|${month}`) ?? 0,
    [estimateByKey],
  );

  // The project's whole-project tier per quarter (from useCost). An auto row
  // bills entirely at the €833 baseline when its project is baseline-tier that
  // quarter, else at its flex rate — no blend.
  const tierByQuarter = cost.projectTierByQuarter.get(project.id);

  /**
   * Every € figure in this grid comes from the ENGINE's rate model
   * (`resolveCellRate` + `cellMD`) — the grid used to carry its own copy of the
   * tier→rate step and the project-aware flex lookup, so the pricing rule had to
   * be edited in two places to stay reconciled with Actual. It doesn't any more.
   */
  const pricing = useMemo(() => {
    const { rateConfig, businessDayOverrides } = data;

    const autoRate = (skillProfileId: string, month: string): number =>
      resolveCellRate({
        rateConfig,
        project,
        rateOverride: null,
        premiumFlex: skillById.get(skillProfileId)?.premiumFlex ?? false,
        tier: tierByQuarter?.get(quarterKeyOf(month)) ?? 'flex',
      });

    // The project's applicable flex floor per skill class — the same call with
    // the flex tier forced, so the "flex €…" hint on an unpriced row can never
    // quote a rate the engine wouldn't charge it. This is era-narrow ON PURPOSE
    // (it reports what THIS project's auto effort would bill) and is no longer
    // what fills the Rate dropdown — see `rateOptions`.
    const flexRate = (premiumFlex: boolean): number =>
      resolveCellRate({ rateConfig, project, rateOverride: null, premiumFlex, tier: 'flex' });

    // € cost of one cell = MD × its effective rate (flat override, else the auto
    // tiered rate), so per-month sums reconcile with the project's Actual.
    const cellCost = (row: EstimateRow, month: string): number => {
      const fte = estimateByKey.get(`${row.id}|${month}`) ?? 0;
      if (fte <= 0) return 0;
      const rate =
        row.rateOverride != null ? row.rateOverride : autoRate(row.skillProfileId, month);
      return cellMD(fte, month, businessDayOverrides) * rate;
    };

    /**
     * What an AUTO row bills. Most rows sit in a single quarter/tier, so this is
     * a single rate (€833 baseline or its flex rate); a row spanning quarters
     * with different tiers gets an MD-weighted blend (flagged with ≈). Null when
     * the row has no priced cells yet.
     */
    const effectiveAutoRate = (row: EstimateRow): { rate: number; blended: boolean } | null => {
      let totalMD = 0;
      let totalCost = 0;
      const seen = new Set<number>();
      for (const month of estimateMonths) {
        const fte = estimateByKey.get(`${row.id}|${month}`) ?? 0;
        if (fte <= 0) continue;
        const md = cellMD(fte, month, businessDayOverrides);
        const rate = autoRate(row.skillProfileId, month);
        seen.add(rate);
        totalCost += md * rate;
        totalMD += md;
      }
      if (totalMD <= 0) return null;
      return { rate: totalCost / totalMD, blended: seen.size > 1 };
    };

    return {
      flexSimpleRate: flexRate(false),
      flexPremiumRate: flexRate(true),
      flexRateForSkill: (skillProfileId: string) =>
        flexRate(skillById.get(skillProfileId)?.premiumFlex ?? false),
      cellCost,
      effectiveAutoRate,
    };
  }, [data, project, skillById, tierByQuarter, estimateByKey, estimateMonths]);

  const { flexSimpleRate, flexPremiumRate } = pricing;

  // Per month: the team's FTE (Σ across roles) and € run rate (descoped bills
  // €0). Computed once per month — both used to be re-derived per consumer.
  const monthFte = useMemo(
    () =>
      new Map(
        estimateMonths.map((month) => [
          month,
          rows.reduce((sum, row) => sum + (estimateByKey.get(`${row.id}|${month}`) ?? 0), 0),
        ]),
      ),
    [estimateMonths, rows, estimateByKey],
  );

  const monthCost = useMemo(
    () =>
      new Map(
        estimateMonths.map((month) => [
          month,
          project.descoped ? 0 : rows.reduce((sum, row) => sum + pricing.cellCost(row, month), 0),
        ]),
      ),
    [estimateMonths, rows, project.descoped, pricing],
  );

  const autoRateTitle = useMemo(
    () =>
      `Auto — pooled tiered rate. The first ${data.rateConfig.baselineThresholdMD} MD/quarter of ALL auto effort ` +
      `bill at the €${data.rateConfig.baselineRate} baseline; the rest at flex (€${flexSimpleRate} ` +
      `simple / €${flexPremiumRate} premium). The hint shows the resulting blended €/day, not a flat rate. ` +
      `Set a flat rate below to bill outside the pool.`,
    [data.rateConfig, flexSimpleRate, flexPremiumRate],
  );

  /**
   * THE WHOLE RATE CARD — not the half this project's era would auto-bill.
   *
   * It used to be Auto + baseline + the project's own two flex rates, so a
   * pre-cutoff project could not be pinned to a post-cutoff rate at all, and the
   * two cards could never be compared side by side. A pinned rate is a STATED
   * PRICE rather than a tier, and the era rule has no claim on it: `rateCard` is
   * deliberately wider than `resolveCellRate` is for any one project.
   *
   * RATE_CUTOFF_ISO still decides what an AUTO row bills, which is what the
   * "auto €…" hint below the Select reports. Only the pinning choice widened.
   */
  const rateOptions = useMemo(
    () => [
      { value: '', label: 'Auto', title: autoRateTitle },
      ...rateCard(data.rateConfig).map((entry) => ({
        value: String(entry.rate),
        label: `${formatMoney(entry.rate)} ${RATE_KIND_LABEL[entry.kind]}`,
        title: rateOptionTitle(entry),
      })),
    ],
    [data.rateConfig, autoRateTitle],
  );

  const monthColumns: DataGridColumn<EstimateRow>[] = useMemo(
    () =>
      estimateMonths.map((month) => ({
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
      })),
    [estimateMonths, estimateByKey, setEstimate],
  );

  const columns: DataGridColumn<EstimateRow>[] = useMemo(
    () => [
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
                <CloseIcon size={10} />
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
          const effective = overridden ? null : pricing.effectiveAutoRate(row);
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
                    flex {formatMoney(pricing.flexRateForSkill(row.skillProfileId))}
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
          <span className="num">
            {formatFte(averageOverMonths(estimateMonths, (m) => cellFte(row, m)))}
          </span>
        ),
      },
    ],
    [
      monthColumns,
      skillOptions,
      rateOptions,
      autoRateTitle,
      pricing,
      cellFte,
      estimateMonths,
      updateEstimateRow,
      removeEstimateRow,
      setRowRateOverride,
    ],
  );

  // Band the month columns by calendar quarter (Q3.26, Q4.26, ...) so it's
  // clear at a glance which months belong to which quarter once the horizon is
  // extended. The leading Role/Rate columns and the trailing Row-total column
  // are unlabelled — DataGrid asserts the spans cover every column.
  const groups = useMemo(
    () =>
      bandGroups({
        keys: orderedQuarters(estimateMonths),
        span: (q) => estimateMonths.filter((m) => quarterKeyOf(m) === q).length,
        leading: 2, // Role, Rate
        trailing: 1, // Row total
      }),
    [estimateMonths],
  );

  // Per month: SUM across roles (the month's team FTE). Last cell: AVERAGE those
  // monthly totals across the months (FTE doesn't sum over time).
  const totalsRow: DataGridFooterCell[] = useMemo(
    () => [
      { key: 'foot-role', content: 'Totals (FTE)', sticky: true, align: 'left' },
      { key: 'foot-rate', content: '', align: 'right' },
      ...estimateMonths.map((month) => ({
        key: `foot-${month}`,
        content: <span className="num">{formatFte(monthFte.get(month) ?? 0)}</span>,
        align: 'right' as const,
      })),
      {
        key: 'foot-total',
        content: (
          <span className="num">
            {formatFte(averageOverMonths(estimateMonths, (m) => monthFte.get(m) ?? 0))}
          </span>
        ),
        align: 'right' as const,
      },
    ],
    [estimateMonths, monthFte],
  );

  // Second footer row: the team's monthly run rate (€/month), compact so it fits
  // the narrow month columns; the last cell is the project's total.
  const runRateRow: DataGridFooterCell[] = useMemo(
    () => [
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
        content: <span className="num">{formatMoneyK(monthCost.get(month) ?? 0)}</span>,
        align: 'right' as const,
        className: 'dg-foot-runrate',
      })),
      {
        key: 'rr-total',
        // Average monthly run rate (consistent with the "Avg" column); the project
        // total € lives in the card's Actual stat.
        content: (
          <span className="num">
            {formatMoneyK(averageOverMonths(estimateMonths, (m) => monthCost.get(m) ?? 0))}
          </span>
        ),
        align: 'right' as const,
        className: 'dg-foot-runrate',
      },
    ],
    [estimateMonths, monthCost],
  );

  const handleAdd = () => {
    const label = newLabel.trim();
    if (!label || !newSkillId) return;
    addEstimateRow(project.id, label, newSkillId);
    setNewLabel('');
    setPickedSkillId(null); // back to auto-deriving from the next label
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
          onChange={setPickedSkillId}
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
