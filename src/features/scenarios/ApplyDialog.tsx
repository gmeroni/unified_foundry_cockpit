'use client';

// Apply a scenario to the live plan: the confirm dialog.
//
// WHAT IT SHOWS IS WHAT WILL HAPPEN. Every figure is `planApply`'s, computed on
// the live plan as it is in this tab right now and on the choices made in the
// dialog: the € effect is the live plan against the merged one, the pages are
// the pages the live save will be checked against, and the list is every item
// the merge writes. A conflict (the live plan and the scenario both changed the
// same item since the copy) keeps the live value unless "Use scenario" is ticked
// for that item; nothing is decided silently.
//
// IT GOES THROUGH THE NORMAL LIVE SAVE. The merged plan enters the store as one
// undo step (`commitApply`, under undo-financials' `withHistory`), and the
// ordinary autosave sends it to PUT /api/state, which checks the write scope,
// the stale-schema 409 and Edit on every page touched, exactly as for a typed
// edit. Only once that save is stored is the apply recorded on the scenario
// (POST /applied), which writes the audit line. A refused or failed save leaves
// the scenario unrecorded and says so; the persistence banners say the rest.
//
// CANCEL HAS THE FOCUS. The safe action is the default one in a dialog whose
// other button changes everybody's plan.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Banner, Button, Modal, useToast } from '@/components/ui';
import { PAGE_LABEL, type PageGrants } from '@/domain/pages';
import { formatMoney, formatSignedMoney } from '@/lib/format';
import { onPersistenceEvent, storeRevision } from '@/state/persistence';
import { useStore } from '@/state/store';
import type { AppState } from '@/domain/types';
import { changeWords, nameIndex } from './changeWords';
import { threeWayDiff } from './engine/diff';
import type { Delta } from './engine/compare';
import { commitApply, groupChanges, planApply } from './state/applyScenario';
import { recordApplied, type Scenario } from './state/scenarioApi';

const SAVE_WAIT_MS = 20_000;

type Phase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'failed'; readonly message: string };

function Effect({ label, d }: { label: string; d: Delta }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {Math.abs(d.delta) < 0.005 ? (
          <span className="sc-from">no change</span>
        ) : (
          <>
            {formatSignedMoney(d.delta)}{' '}
            <span className="sc-from">
              ({formatMoney(d.live)} → {formatMoney(d.scenario)})
            </span>
          </>
        )}
      </dd>
    </div>
  );
}

/** Resolves with the live save's outcome, or a failure message. */
function awaitLiveSave(before: number): Promise<{ ok: true } | { ok: false; message: string }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop();
      resolve({ ok: false, message: 'The live save did not answer in time.' });
    }, SAVE_WAIT_MS);
    const stop = onPersistenceEvent((e) => {
      const done = (r: { ok: true } | { ok: false; message: string }) => {
        clearTimeout(timer);
        stop();
        resolve(r);
      };
      if (e.kind === 'write-refused' || e.kind === 'save-failed')
        done({ ok: false, message: e.message });
      else if (e.kind === 'save-settled' && e.outcome === 'saved' && storeRevision() > before)
        done({ ok: true });
      else if (e.kind === 'save-settled' && e.outcome !== 'saved')
        done({
          ok: false,
          message:
            e.outcome === 'conflict'
              ? 'Someone else saved the live plan first, and this tab now shows theirs.'
              : 'The live save failed.',
        });
    });
  });
}

export interface ApplyDialogProps {
  open: boolean;
  scenario: Scenario;
  grants: PageGrants;
  onClose: () => void;
  onApplied: () => void | Promise<void>;
}

export function ApplyDialog({ open, scenario, grants, onClose, onApplied }: ApplyDialogProps) {
  const storeLive = useStore((s) => s.data);
  // Once Apply is pressed the store holds the merged plan, so the dialog keeps
  // reading the live plan it showed: a list that re-diffed itself would flip to
  // "nothing to apply" in the middle of the save it is reporting on.
  const [frozen, setFrozen] = useState<AppState | null>(null);
  const live = frozen ?? storeLive;
  const toast = useToast();
  const [useScenario, setUseScenario] = useState<ReadonlySet<string>>(new Set());
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const cancelRef = useRef<HTMLButtonElement>(null);

  const diff = useMemo(
    () => (open ? threeWayDiff(scenario.base, scenario.plan, live) : null),
    [open, scenario, live],
  );
  const plan = useMemo(
    () =>
      diff === null
        ? null
        : planApply(scenario.base, scenario.plan, live, useScenario, grants, diff),
    [diff, scenario, live, useScenario, grants],
  );
  const names = useMemo(
    () => (open ? nameIndex(scenario.plan, live, scenario.base) : null),
    [open, scenario, live],
  );

  // Reset when the dialog closes, during render rather than in an effect, so
  // the next opening never paints one frame of the last one's choices.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setUseScenario(new Set());
      setPhase({ kind: 'idle' });
      setFrozen(null);
    }
  }

  // Cancel takes the focus once the dialog has (Modal focuses its first control).
  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  if (!open || plan === null || names === null) {
    return <Modal open={false} onClose={onClose} />;
  }

  const groups = groupChanges(plan.diff.changes);
  const clean = plan.diff.clean.length;
  const conflicts = plan.diff.conflicts.length;
  const picked = plan.diff.conflicts.filter((c) => useScenario.has(c.id)).length;
  const writes = clean + picked;
  const projectEffect = new Map(plan.effect.projects.map((p) => [p.projectId, p.cost.delta]));
  // Projects the apply does not edit but reprices (src/engine/cost.ts prices
  // estimates in project order against each quarter's baseline budget). Named,
  // so every euro in the effect above has a line it belongs to.
  const editedProjects = new Set(groups.map((g) => g.projectId).filter((id) => id !== null));
  const repriced = plan.effect.projects.filter(
    (p) => !editedProjects.has(p.projectId) && Math.abs(p.cost.delta) >= 0.005,
  );
  const blocked =
    plan.noop ||
    plan.refusedPages.length > 0 ||
    plan.problems.length > 0 ||
    (frozen !== null && phase.kind === 'failed');
  const busy = phase.kind === 'saving';

  const toggle = (id: string) =>
    setUseScenario((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const apply = async () => {
    if (blocked || busy) return;
    setPhase({ kind: 'saving' });
    const before = storeRevision();
    if (!commitApply(scenario.name, live, plan.merged)) {
      // Nothing entered the store, so the dialog follows the live plan again.
      setPhase({
        kind: 'failed',
        message:
          useStore.getState().data !== live
            ? 'The live plan changed while this dialog was open. The list now shows it as it is; check it and apply again.'
            : 'Your access does not let you change every page this touches. Nothing was changed.',
      });
      return;
    }
    setFrozen(live);
    // The ordinary autosave sends it. Not `saveNow()`: that does not cancel the
    // pending debounce, so the same plan would be PUT twice and the revision
    // recorded below would be the first of two.
    const result = await awaitLiveSave(before);
    if (!result.ok) {
      setPhase({
        kind: 'failed',
        message: `${result.message} The scenario was not recorded as applied. Undo removes its changes from this tab.`,
      });
      return;
    }
    const recorded = await recordApplied(scenario.id, storeRevision());
    toast.show(
      recorded.ok
        ? `Applied ${scenario.name} to the live plan. Undo reverts it in one step.`
        : `Applied ${scenario.name} to the live plan, but the scenario could not record it: ${recorded.error}`,
      recorded.ok ? 'success' : 'error',
    );
    onClose();
    await onApplied();
  };

  const footer = (
    <>
      <Button ref={cancelRef} variant="secondary" onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      <Button onClick={() => void apply()} aria-disabled={blocked || undefined} loading={busy}>
        {plan.noop ? 'Nothing to apply' : `Apply ${writes} change${writes === 1 ? '' : 's'}`}
      </Button>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={`Apply ${scenario.name} to the live plan`}
      footer={footer}
      className="sc-apply-modal"
    >
      <div className="sc-apply">
        <p className="sc-note">
          {plan.noop && conflicts === 0
            ? 'The live plan already holds everything this scenario changes.'
            : `${clean} change${clean === 1 ? '' : 's'} apply cleanly.` +
              (conflicts > 0
                ? ` ${conflicts} collide with edits made to the live plan since the copy; each keeps the live value unless you tick Use scenario.`
                : '')}
        </p>

        {phase.kind === 'failed' ? (
          <Banner type="critical" title="The scenario was not applied" detail={phase.message} />
        ) : null}
        {plan.refusedPages.length > 0 ? (
          <Banner
            type="critical"
            title={`You can view but not edit ${plan.refusedPages.map((p) => PAGE_LABEL[p]).join(' and ')}`}
            detail={
              conflicts > 0
                ? 'This apply changes that page, so the live save would be refused. Ask an administrator for Edit there, or untick the conflicts that touch it.'
                : 'This apply changes that page, so the live save would be refused. Ask an administrator for Edit there.'
            }
          />
        ) : null}
        {plan.problems.length > 0 ? (
          <Banner
            type="critical"
            title="The merged plan would not hold together"
            detail={
              <ul className="sc-problems">
                {plan.problems.slice(0, 8).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {plan.problems.length > 8 ? <li>and {plan.problems.length - 8} more</li> : null}
              </ul>
            }
          />
        ) : null}

        {!plan.noop ? (
          <>
            <dl className="sc-apply__effect" aria-label="Effect on the live plan">
              <Effect label="Priced portfolio" d={plan.effect.totals.pricedTotal} />
              <Effect label="Contracted" d={plan.effect.totals.officialContracted} />
              <Effect label="Net pipeline" d={plan.effect.totals.officialNetPipeline} />
            </dl>
            {repriced.length > 0 ? (
              <p className="sc-pages">
                It also reprices {repriced.length} project{repriced.length === 1 ? '' : 's'} it does
                not edit, because estimates are priced in project order against each quarter&rsquo;s
                baseline budget:{' '}
                {repriced.map((p) => `${p.name} ${formatSignedMoney(p.cost.delta)}`).join(', ')}.
              </p>
            ) : null}
            <p className="sc-pages">
              Saves to {plan.pages.map((p) => PAGE_LABEL[p]).join(', ')}, checked against your
              access there.
            </p>
          </>
        ) : null}

        {groups.map((g) => {
          const title =
            g.area === 'project'
              ? (names.project.get(g.projectId ?? '') ?? 'Project')
              : g.area === 'team'
                ? 'Team'
                : 'Settings';
          const euro = g.projectId !== null ? projectEffect.get(g.projectId) : undefined;
          return (
            <section key={g.key} className="sc-apply__group" aria-label={title}>
              <h3>
                <span>{title}</span>
                {euro !== undefined && Math.abs(euro) >= 0.005 ? (
                  <span className="sc-groupfig">{formatSignedMoney(euro)}</span>
                ) : null}
              </h3>
              <ul className="sc-changes">
                {g.changes.map((c) => {
                  const w = changeWords(c, names);
                  const conflict = c.status === 'conflict';
                  return (
                    <li key={c.id} className={`sc-change${conflict ? ' sc-change--conflict' : ''}`}>
                      <span className="sc-change__what">{w.what}</span>
                      <span className="sc-change__values">
                        Live {w.live} → scenario {w.scenario}
                      </span>
                      <span className="sc-change__state">
                        {conflict ? (
                          <label className="sc-check">
                            <input
                              type="checkbox"
                              checked={useScenario.has(c.id)}
                              onChange={() => toggle(c.id)}
                              disabled={busy}
                            />
                            <span>
                              <span className="sc-change__kind">Conflict</span> · Use scenario
                            </span>
                          </label>
                        ) : (
                          'Applies'
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
