'use client';

// The scenario editor: Quotations and Team, unchanged, editing a scenario's plan.
//
// A SEPARATE DOCUMENT, NOT A MODE OF THE COCKPIT. The editors write through the
// one module-scope store (more than a hundred `useStore.getState()` call sites),
// so the scenario is loaded INTO that store, in a document that never booted the
// live plan. src/state/scenarioMode.ts latches the document on entry, and every
// live save path in src/state/persistence.ts checks the latch and does nothing:
// there is no code path here that can reach PUT /api/state. Saves go to
// PUT /api/scenarios/<id>/plan (./state/scenarioDocument.ts).
//
// LEAVING IS A HARD NAVIGATION. A link to anywhere outside /scenarios/<id>/edit
// is intercepted (capture phase, before Next's own handler), the pending edit is
// flushed to the scenario, and the browser loads the target as a new document,
// which boots the live plan from scratch. The two cockpit links the editors
// carry to each other (`/demand` and `/`) are rewritten to their scenario twins,
// so moving between Quotations and Team stays inside the scenario.
//
// THE BANNER NEVER SCROLLS AWAY. The one thing a person here must not lose sight
// of is that this is not the live plan.

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { UndoRedo } from '@/components/UndoRedo';
import { ToastProvider } from '@/components/ui';
import { onPersistenceEvent } from '@/state/persistence';
import { SelectedQuarterProvider } from '@/state/quarter';
import { fetchScenario, type Scenario } from './state/scenarioApi';
import {
  flushScenario,
  onScenarioSave,
  openScenarioDocument,
  scenarioDirty,
} from './state/scenarioDocument';
import { editorPath, editorTarget } from './editorTarget';
import './scenarios.css';

type Load =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly status: number; readonly error: string }
  | { readonly kind: 'ready'; readonly scenario: Scenario };

type SaveState = { readonly text: string; readonly bad: boolean };

export function ScenarioEditor({
  id,
  canEdit,
  children,
}: {
  id: string;
  canEdit: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [save, setSave] = useState<SaveState>({
    text: canEdit ? 'All changes saved to the scenario' : 'Read-only',
    bad: false,
  });

  useEffect(() => {
    let current = true;
    void fetchScenario(id).then((r) => {
      if (!current) return;
      if (!r.ok) return setLoad({ kind: 'failed', status: r.status, error: r.error });
      if (openScenarioDocument(r.value, canEdit) === 'reload') {
        window.location.reload();
        return;
      }
      setLoad({ kind: 'ready', scenario: r.value });
    });
    return () => {
      current = false;
    };
  }, [id, canEdit]);

  useEffect(
    () =>
      onScenarioSave((e) => {
        if (e.kind === 'saving') setSave({ text: 'Saving to the scenario…', bad: false });
        else if (e.kind === 'saved')
          setSave({ text: 'All changes saved to the scenario', bad: false });
        else if (e.kind === 'conflict')
          setSave({
            text: e.discarded
              ? 'Someone else saved this scenario first; your last edit was replaced by theirs'
              : 'Someone else saved this scenario; showing theirs',
            bad: e.discarded,
          });
        else setSave({ text: `Not saved: ${e.message}`, bad: true });
      }),
    [],
  );

  useEffect(
    () =>
      onPersistenceEvent((e) => {
        if (e.kind === 'write-refused')
          setSave({ text: 'Read-only: that edit was not made', bad: true });
      }),
    [],
  );

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;
      const target = editorTarget(id, new URL(anchor.href), window.location.origin);
      event.preventDefault();
      event.stopPropagation();
      if (target.kind === 'inside') {
        router.push(target.path);
        return;
      }
      void flushScenario().finally(() => window.location.assign(target.url));
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!scenarioDirty()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [id, router]);

  if (load.kind === 'loading') {
    return (
      <p className="sc-frame__state sc-note" role="status">
        Opening the scenario…
      </p>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div className="sc-frame__state">
        <h1 className="sc-head__claim">
          {load.status === 404
            ? 'This scenario does not exist'
            : 'The scenario could not be opened'}
        </h1>
        <p className="sc-note">
          {load.status === 404
            ? 'It may have been deleted. The live plan is unaffected.'
            : `${load.error} Nothing was changed; reload to try again.`}
        </p>
        <p>
          <a className="ui-btn ui-btn--secondary ui-btn--sm" href="/scenarios">
            All scenarios
          </a>
        </p>
      </div>
    );
  }

  const base = editorPath(id);
  const onTeam = pathname.startsWith(`${base}/team`);
  return (
    <ToastProvider>
      <SelectedQuarterProvider>
        <div className="sc-frame__bar">
          <p className="sc-frame__title">
            {canEdit ? 'Editing scenario' : 'Viewing scenario'} {load.scenario.name}: the live plan
            is not affected
          </p>
          <nav className="sc-frame__nav" aria-label="Scenario pages">
            <Link href={base} aria-current={onTeam ? undefined : 'page'}>
              Quotations
            </Link>
            <Link href={`${base}/team`} aria-current={onTeam ? 'page' : undefined}>
              Team
            </Link>
          </nav>
          <span className="sc-frame__save" role="status" data-tone={save.bad ? 'bad' : undefined}>
            {save.text}
          </span>
          {canEdit ? <UndoRedo /> : null}
          <a
            className="ui-btn ui-btn--sm ui-btn--secondary"
            href={`/scenarios/${encodeURIComponent(id)}`}
          >
            Compare with the live plan
          </a>
        </div>
        <main id="main" className="sc-frame__main">
          {children}
        </main>
      </SelectedQuarterProvider>
    </ToastProvider>
  );
}

export default ScenarioEditor;
