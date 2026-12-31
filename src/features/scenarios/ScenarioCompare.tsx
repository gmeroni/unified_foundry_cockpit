'use client';

// /scenarios/<id>: one scenario against the live plan.
//
// THE SAME ENGINE ON BOTH PLANS. Every figure here is `compareScenario`'s, which
// runs computeCost, deriveOfficialContract and skillMonthRollup on each plan and
// subtracts. Nothing on this page computes money or FTE (DESIGN.md: the engine
// decides money; the view only renders it), and compare.test.ts pins each figure
// to the engine's own.
//
// THREE ANSWERS, IN THE ORDER A LEAD ASKS THEM: what is it worth by quarter, what
// does it do to the team's gap by skill and month, and which projects moved. The
// headline is the first answer as a claim.
//
// EDIT IS A LINK, NOT A ROUTE PUSH. The editor is a separate document whose
// store holds the scenario (src/state/scenarioMode.ts); reaching it with a soft
// navigation would carry this document's live store, which the editor refuses by
// reloading. A plain anchor goes there in one step.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Banner, Button, ConfirmDialog, EmptyState, SegSwitch, SectionHead } from '@/components/ui';
import { useNavPerms } from '@/components/topnav/navPerms';
import { pageAtLeast } from '@/domain/pages';
import { monthLabel } from '@/engine/time';
import { quarterLabel } from '@/components/quarterLabel';
import {
  formatDate,
  formatMD,
  formatMoney,
  formatSignedFte,
  formatSignedMD,
  formatSignedMoney,
} from '@/lib/format';
import { useStore } from '@/state/store';
import { compareScenario, type Delta, type ProjectStatus } from './engine/compare';
import { planFingerprint } from './engine/plan';
import { deleteScenario, fetchScenario, patchScenario, type Scenario } from './state/scenarioApi';
import { ApplyDialog } from './ApplyDialog';
import './scenarios.css';

type Load =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly status: number; readonly error: string }
  | { readonly kind: 'ready'; readonly scenario: Scenario };

const EPS = 0.005;

/** A table that scrolls sideways: focusable, so a keyboard can scroll it, and named. */
function ScrollRegion({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <div
      className="sc-scroll"
      role="region"
      aria-labelledby={labelledBy}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
      tabIndex={0}
    >
      {children}
    </div>
  );
}

function Money({ d }: { d: number }) {
  if (Math.abs(d) < EPS) return <span className="sc-zero">{formatMoney(0)}</span>;
  return <span className="sc-delta">{formatSignedMoney(d)}</span>;
}

/** The headline: the priced total's change as a claim, never a label. */
function claim(name: string, d: Delta): string {
  if (Math.abs(d.delta) < EPS) return `${name} moves no euro in the priced portfolio`;
  return d.delta > 0
    ? `${name} adds ${formatMoney(d.delta)} to the priced portfolio`
    : `${name} takes ${formatMoney(-d.delta)} off the priced portfolio`;
}

const STATUS_WORD: Record<ProjectStatus, string> = {
  added: 'Added',
  removed: 'Removed',
  changed: 'Changed',
  // Not edited, and its figures moved anyway: see `moved` below.
  unchanged: 'Repriced, not edited',
};

type Metric = 'gap' | 'supply' | 'demand';
const METRICS = [
  { value: 'gap', label: 'Gap' },
  { value: 'supply', label: 'Supply' },
  { value: 'demand', label: 'Demand' },
];

/**
 * The ramp step for a change, read as its effect on the gap: more supply or less
 * demand is the surplus side. Three shortfall steps and two surplus steps, the
 * house ramp (src/styles/tokens.css).
 */
function toneClass(metric: Metric, delta: number): string {
  const effect = metric === 'demand' ? -delta : delta;
  const size = Math.abs(effect);
  if (size < EPS) return '';
  if (effect < 0) return size < 0.5 ? 'sc-d1' : size < 1 ? 'sc-d2' : 'sc-d3';
  return size < 0.5 ? 'sc-s1' : 'sc-s2';
}

export function ScenarioCompare({ id }: { id: string }) {
  const router = useRouter();
  const live = useStore((s) => s.data);
  const { pages } = useNavPerms();
  const canEdit = pageAtLeast(pages.estimates, 'edit');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [metric, setMetric] = useState<Metric>('gap');
  const [applyOpen, setApplyOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const ids = { q: useId(), hm: useId(), pr: useId(), panel: useId() };

  useEffect(() => {
    let live = true;
    void fetchScenario(id).then((r) => {
      if (!live) return;
      setLoad(r.ok ? { kind: 'ready', scenario: r.value } : { kind: 'failed', ...r });
    });
    return () => {
      live = false;
    };
  }, [id]);

  const scenario = load.kind === 'ready' ? load.scenario : null;
  const cmp = useMemo(
    () => (scenario === null ? null : compareScenario(live, scenario.plan)),
    [live, scenario],
  );
  const liveMoved = useMemo(
    () => scenario !== null && planFingerprint(live) !== scenario.baseFingerprint,
    [live, scenario],
  );

  if (load.kind === 'loading') {
    return (
      <p className="sc-note sc-head" role="status">
        Reading the scenario…
      </p>
    );
  }
  if (load.kind === 'failed' || scenario === null || cmp === null) {
    const missing = load.kind === 'failed' && load.status === 404;
    return (
      <div className="card">
        <EmptyState
          title={missing ? 'This scenario does not exist' : 'The scenario could not be read'}
          hint={
            missing
              ? 'It may have been deleted. The live plan is unaffected.'
              : `${load.kind === 'failed' ? load.error : ''} Nothing was changed; reload to try again.`
          }
          action={
            <Link className="ui-btn ui-btn--secondary ui-btn--sm" href="/scenarios">
              All scenarios
            </Link>
          }
        />
      </div>
    );
  }

  // A PROJECT NOBODY EDITED CAN STILL MOVE. Estimates are priced in project-list
  // order against the quarter's baseline budget (src/engine/cost.ts), so effort
  // added to one project can push a later one into another tier. Listing only
  // the edited projects would leave the rows short of the total above them.
  const moved = (p: (typeof cmp.projects)[number]) =>
    p.status !== 'unchanged' || Math.abs(p.cost.delta) >= EPS || Math.abs(p.md.delta) >= EPS;
  const changedProjects = cmp.projects.filter(moved);
  const unchanged = cmp.projects.length - changedProjects.length;
  const repriced = changedProjects.filter((p) => p.status === 'unchanged').length;
  const cellOf = new Map(cmp.cells.map((c) => [`${c.skillProfileId}@${c.monthKey}`, c]));
  const anyCellChange = cmp.cells.some(
    (c) => Math.abs(c.supply.delta) >= EPS || Math.abs(c.demand.delta) >= EPS,
  );

  const toggleArchive = async () => {
    setActionError(null);
    const r = await patchScenario(scenario.id, scenario.rev, { archived: !scenario.archived });
    if (!r.ok) return setActionError(r.error);
    const fresh = await fetchScenario(scenario.id);
    if (fresh.ok) setLoad({ kind: 'ready', scenario: fresh.value });
  };

  const remove = async () => {
    setConfirmDelete(false);
    setActionError(null);
    const r = await deleteScenario(scenario.id);
    if (!r.ok) return setActionError(r.error);
    router.push('/scenarios');
  };

  return (
    <div className="page-inset">
      <header className="sc-head">
        <Link className="sc-back" href="/scenarios">
          ← All scenarios
        </Link>
        <h1 className="sc-head__claim">{claim(scenario.name, cmp.totals.pricedTotal)}</h1>
        <p className="sc-head__meta">
          {scenario.description ? `${scenario.description} · ` : ''}
          Copied from the live plan by {scenario.createdBy} on {formatDate(scenario.createdAt)},
          last edited by {scenario.updatedBy} on {formatDate(scenario.updatedAt)}.
          {scenario.appliedAt !== null
            ? ` Applied by ${scenario.appliedBy ?? 'Former user'} on ${formatDate(scenario.appliedAt)}.`
            : ''}
        </p>
        <div className="sc-head__actions">
          <a
            className={`ui-btn ui-btn--sm ${canEdit ? 'ui-btn--secondary' : 'ui-btn--ghost'}`}
            href={`/scenarios/${encodeURIComponent(scenario.id)}/edit`}
          >
            {canEdit ? 'Edit scenario' : 'Open read-only'}
          </a>
          {canEdit ? (
            <>
              <Button size="sm" onClick={() => setApplyOpen(true)}>
                Apply to the live plan…
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void toggleArchive()}>
                {scenario.archived ? 'Restore' : 'Archive'}
              </Button>
              <Button size="sm" variant="destructive-ghost" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            </>
          ) : null}
        </div>
      </header>

      <div className="sc-stack">
        {actionError !== null ? (
          <Banner type="critical" title="That did not work" detail={actionError} />
        ) : null}
        {liveMoved ? (
          <Banner
            type="caution"
            title="The live plan has changed since this copy was made"
            detail="These figures compare the scenario with the live plan as it is now. Applying keeps the live changes and asks about any that collide with the scenario."
          />
        ) : null}

        <section className="sc-section" aria-labelledby={ids.q}>
          <SectionHead
            id={ids.q}
            title="Money by quarter"
            note="Priced cost from the estimates, and the official contract and net pipeline, live against scenario."
          />
          <div className="card sc-card">
            <ScrollRegion labelledBy={ids.q}>
              <table className="sc-table">
                <caption>Money by quarter, live plan against scenario</caption>
                <thead>
                  <tr>
                    <th scope="col" className="sc-left">
                      Quarter
                    </th>
                    <th scope="col">Priced, live</th>
                    <th scope="col">Priced, scenario</th>
                    <th scope="col">Change</th>
                    <th scope="col" className="sc-sep">
                      Contracted change
                    </th>
                    <th scope="col">Net pipeline change</th>
                  </tr>
                </thead>
                <tbody>
                  {cmp.quarters.map((q) => (
                    <tr key={q.quarterKey}>
                      <th scope="row">{quarterLabel(q.quarterKey)}</th>
                      <td>{formatMoney(q.pricedTotal.live)}</td>
                      <td>{formatMoney(q.pricedTotal.scenario)}</td>
                      <td>
                        <Money d={q.pricedTotal.delta} />
                      </td>
                      <td className="sc-sep">
                        <Money d={q.officialContracted.delta} />
                      </td>
                      <td>
                        <Money d={q.officialNetPipeline.delta} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">All quarters</th>
                    <td>{formatMoney(cmp.totals.pricedTotal.live)}</td>
                    <td>{formatMoney(cmp.totals.pricedTotal.scenario)}</td>
                    <td>
                      <Money d={cmp.totals.pricedTotal.delta} />
                    </td>
                    <td className="sc-sep">
                      <Money d={cmp.totals.officialContracted.delta} />
                    </td>
                    <td>
                      <Money d={cmp.totals.officialNetPipeline.delta} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </ScrollRegion>
          </div>
        </section>

        <section className="sc-section" aria-labelledby={ids.hm}>
          <SectionHead
            id={ids.hm}
            title="Team by skill and month"
            note={
              anyCellChange
                ? 'Each cell is the scenario minus the live plan, in FTE. Shading reads the change as its effect on the gap.'
                : 'The scenario changes no supply and no demand in any month.'
            }
          />
          <div className="sc-tools">
            <SegSwitch
              label="Figure shown in the grid"
              options={METRICS}
              value={metric}
              onChange={(v) => setMetric(v as Metric)}
              panelId={ids.panel}
            />
            <ul className="sc-legend" aria-label="Shading">
              <li>
                <span className="sc-swatch sc-swatch--d3" aria-hidden="true" />
                Gap worse by 1 FTE or more
              </li>
              <li>
                <span className="sc-swatch sc-swatch--d1" aria-hidden="true" />
                Gap worse
              </li>
              <li>
                <span className="sc-swatch sc-swatch--s1" aria-hidden="true" />
                Gap better
              </li>
            </ul>
          </div>
          <div className="card sc-card" id={ids.panel} role="tabpanel">
            <ScrollRegion labelledBy={ids.hm}>
              <table className="sc-table sc-hm">
                <caption>
                  Change in {metric} by skill and month, scenario minus live plan, in FTE
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className="sc-left">
                      Skill
                    </th>
                    {cmp.months.map((m) => (
                      <th key={m} scope="col">
                        {monthLabel(m)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cmp.skills.map((k) => (
                    <tr key={k.skillProfileId}>
                      <th scope="row">{k.name}</th>
                      {cmp.months.map((m) => {
                        const c = cellOf.get(`${k.skillProfileId}@${m}`);
                        const d = c ? c[metric] : { live: 0, scenario: 0, delta: 0 };
                        const zero = Math.abs(d.delta) < EPS;
                        return (
                          <td
                            key={m}
                            className={toneClass(metric, d.delta)}
                            title={`${k.name}, ${monthLabel(m)}: live ${d.live.toFixed(2)}, scenario ${d.scenario.toFixed(2)} FTE`}
                          >
                            {zero ? <span className="sc-zero">0</span> : formatSignedFte(d.delta)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </div>
        </section>

        <section className="sc-section" aria-labelledby={ids.pr}>
          <SectionHead
            id={ids.pr}
            title="Projects"
            note={
              changedProjects.length === 0
                ? 'No project costs or effort differ from the live plan.'
                : `${changedProjects.length} differ from the live plan, largest change first${unchanged > 0 ? `; ${unchanged} are unchanged` : ''}.` +
                  (repriced > 0
                    ? ` ${repriced} of them were not edited: estimates are priced in project order against each quarter's baseline budget, so effort added to one project can move a later one to another rate.`
                    : '')
            }
          />
          {changedProjects.length > 0 ? (
            <div className="card sc-card">
              <ScrollRegion labelledBy={ids.pr}>
                <table className="sc-table">
                  <caption>Projects that differ, live plan against scenario</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="sc-left">
                        Project
                      </th>
                      <th scope="col" className="sc-left">
                        In the scenario
                      </th>
                      <th scope="col">Priced, live</th>
                      <th scope="col">Priced, scenario</th>
                      <th scope="col">Change</th>
                      <th scope="col">Effort change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changedProjects.map((p) => (
                      <tr key={p.projectId}>
                        <th scope="row">{p.name}</th>
                        <td className="sc-left">{STATUS_WORD[p.status]}</td>
                        <td>{p.status === 'added' ? '—' : formatMoney(p.cost.live)}</td>
                        <td>{p.status === 'removed' ? '—' : formatMoney(p.cost.scenario)}</td>
                        <td>
                          <Money d={p.cost.delta} />
                        </td>
                        <td>
                          {Math.abs(p.md.delta) < EPS ? (
                            <span className="sc-zero">{formatMD(0)}</span>
                          ) : (
                            formatSignedMD(p.md.delta)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            </div>
          ) : null}
        </section>
      </div>

      {canEdit ? (
        <ApplyDialog
          open={applyOpen}
          scenario={scenario}
          grants={pages}
          onClose={() => setApplyOpen(false)}
          onApplied={async () => {
            const fresh = await fetchScenario(scenario.id);
            if (fresh.ok) setLoad({ kind: 'ready', scenario: fresh.value });
          }}
        />
      ) : null}
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${scenario.name}?`}
        message="The scenario and its edits are removed for everyone. The live plan is not affected."
        confirmLabel="Delete scenario"
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
