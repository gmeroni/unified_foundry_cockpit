'use client';

// The board's time machine (RQ-0004): the versions of the last 30 days, what
// restoring one would change, and the restore itself.
//
// A LIST AND A DETAIL. The list is grouped by day (workspace zone) under "Now",
// the live board; each version is a button with aria-pressed, the same idiom
// as Activity's range pills, because selecting one only redraws the detail.
//
// RESTORE IS FOR WRITERS AND ASKS FIRST. A View grant sees the list and the
// summaries and no Restore button (the server answers 403 anyway). The confirm
// names the date and says that every later edit on this board, other people's
// included, is reverted. Afterwards a toast offers "Undo restore", which
// restores the version the server took just before (`undoVersionId`), and the
// page says what, if anything, the applier refused.
//
// OPEN TABS FOLLOW THROUGH THE FEED: the restore is an ordinary batch, so a
// board open elsewhere redraws without a reload; nothing here pushes to it.

import { useMemo, useState } from 'react';
import type {
  TlBoardPayload,
  TlBoardVersionMeta,
  TlRestoreResult,
  TlVersionSummary,
} from '@/domain/timelines';
import { Banner, Button, ConfirmDialog, EmptyState } from '@/components/ui';
import { newId } from '@/lib/ids';
import { codeFor, messageOf } from '@/state/timelines/api';
import { useUserPrefs, useWorkspace } from '@/state/timelines';
import { useTimelinesAccess } from '../hooks/accessContext';
import { useJsonResource } from '../Activity/useJsonResource';
import { useTlToasts } from '../ui/toastContext';
import { boardHref as boardLink, parseHomeOrigin } from '../Home/homeModel';
import type { HomeOrigin } from '../Home/homeModel';
import {
  confirmMessage,
  groupVersions,
  plural,
  refusalText,
  restoreUrl,
  summaryParts,
  versionDetail,
  versionTitle,
  versionUrl,
  versionWhen,
  versionsUrl,
} from './timeMachineModel';

interface Outcome {
  result: TlRestoreResult;
  when: string;
}

async function postRestore(boardId: string, versionId: string): Promise<TlRestoreResult> {
  const response = await fetch(restoreUrl(boardId, versionId), {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ opId: newId() }),
  });
  if (!response.ok) {
    throw new Error(
      codeFor(response.status) === 'forbidden'
        ? 'Restoring needs edit access to Project Planning. Nothing was changed.'
        : await messageOf(response),
    );
  }
  return (await response.json()) as TlRestoreResult;
}

export function TimeMachinePage({ boardId }: { boardId: string }) {
  const access = useTimelinesAccess();
  const canRestore = access.level === 'write';
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const { prefs } = useUserPrefs(access.sub);
  const toasts = useTlToasts();
  // The Home tab the plan was opened from, kept on the way back (RQ-0001).
  const [origin] = useState<HomeOrigin>(() =>
    typeof window === 'undefined'
      ? 'list'
      : parseHomeOrigin(new URLSearchParams(window.location.search)),
  );

  const board = useJsonResource<TlBoardPayload>(
    `/api/timelines/boards/${encodeURIComponent(boardId)}`,
  );
  const list = useJsonResource<{ versions: TlBoardVersionMeta[] }>(versionsUrl(boardId));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const summary = useJsonResource<TlVersionSummary>(
    selectedId === null ? null : versionUrl(boardId, selectedId),
  );
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const versions = useMemo(() => list.data?.versions ?? [], [list.data]);
  const days = useMemo(() => groupVersions(versions, timeZone), [versions, timeZone]);
  const selected = versions.find((v) => v.id === selectedId) ?? null;
  const live = board.data;
  const boardName = live?.board.name ?? 'Board';
  const archived = live?.board.archivedAt != null;
  const boardHref = boardLink(boardId, origin);
  const whenOf = (v: Pick<TlBoardVersionMeta, 'takenAt'>) =>
    versionWhen(v, timeZone, prefs.dateFormat);

  const restore = async (versionId: string, when: string) => {
    setBusy(true);
    setFailure(null);
    try {
      const result = await postRestore(boardId, versionId);
      setOutcome({ result, when });
      list.reload();
      board.reload();
      summary.reload();
      const undoId = result.undoVersionId;
      toasts.push({
        key: 'time-machine-restored',
        tone: result.refused.length === 0 ? 'success' : 'info',
        message:
          result.refused.length === 0
            ? `Restored the board to ${when}.`
            : `Restored the board to ${when}, except ${plural(result.refused.length, 'change')}.`,
        action:
          undoId === null
            ? undefined
            : {
                label: 'Undo restore',
                run: () => {
                  void restore(undoId, 'just before the restore');
                },
              },
      });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'The restore did not reach the server.');
    } finally {
      setBusy(false);
    }
  };

  const parts = summary.data ? summaryParts(summary.data) : [];

  return (
    <main className="tl-activity tl-tm" aria-busy={list.status === 'loading'}>
      <h1 className="tl-activity__h1">Time machine</h1>
      <a className="tl-activity__back" href={boardHref}>
        ← {boardName}
      </a>
      <p className="tl-tm__intro">
        The board as it stood before each editing session in the last 30 days. Pick one to see what
        restoring it would change.
      </p>

      {list.status === 'error' ? (
        <Banner
          type="critical"
          title="The versions did not load. Nothing on the board is affected."
          detail="Check the connection and retry."
          action={
            <Button variant="secondary" size="sm" onClick={list.reload}>
              Retry
            </Button>
          }
        />
      ) : null}

      {outcome !== null ? (
        <div className="tl-tm__outcome" role="status" aria-label="Restore result">
          <p className="tl-tm__outcome-title">
            {outcome.result.applied === 0 && outcome.result.refused.length === 0
              ? `The board already matched ${outcome.when}. Nothing changed.`
              : `Restored the board to ${outcome.when}.`}{' '}
            <a href={boardHref}>Back to the board</a>
          </p>
          {outcome.result.refused.length > 0 ? (
            <>
              <p>These parts could not be put back; the rest was:</p>
              <ul className="tl-tm__refused">
                {outcome.result.refused.map((r, i) => (
                  <li key={i}>{refusalText(r)}</li>
                ))}
              </ul>
            </>
          ) : null}
          {/* The toast's Undo lasts 8 seconds; this one stays while the page
              shows the outcome, so looking away does not lose the way back. */}
          {outcome.result.undoVersionId !== null && canRestore ? (
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              onClick={() => {
                const undoId = outcome.result.undoVersionId;
                if (undoId !== null) void restore(undoId, 'just before the restore');
              }}
            >
              Undo restore
            </Button>
          ) : null}
        </div>
      ) : null}

      {failure !== null ? (
        <p className="tl-activity__err" role="alert">
          {failure}
        </p>
      ) : null}

      {list.status === 'ready' ? (
        <div className="tl-tm__grid">
          <nav className="tl-tm__list" aria-label="Versions">
            <p className="tl-tm__now">
              <strong>Now</strong>
              <span className="tl-tm__detail">
                {live ? plural(live.rows.length, 'row') : 'The live board'}
              </span>
            </p>
            {days.length === 0 ? (
              <EmptyState
                title="No versions yet"
                hint="A version is saved just before the first change of each editing session."
              />
            ) : (
              days.map((d) => (
                <section key={d.day} aria-labelledby={`tl-tm-${d.day}`}>
                  <h2 className="tl-act__heading" id={`tl-tm-${d.day}`}>
                    {d.heading}
                  </h2>
                  <ol className="tl-tm__versions">
                    {d.versions.map((v) => (
                      <li key={v.id}>
                        <button
                          type="button"
                          className="tl-tm__version"
                          aria-pressed={v.id === selectedId}
                          onClick={() => {
                            setSelectedId(v.id);
                            setFailure(null);
                          }}
                        >
                          <span className="tl-tm__title">{versionTitle(v)}</span>
                          <span className="tl-tm__detail">{versionDetail(v, timeZone)}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </section>
              ))
            )}
          </nav>

          <section className="tl-tm__pane" aria-live="polite" aria-label="Selected version">
            {selected === null ? (
              <p className="tl-tm__hint">Pick a version to see what restoring it would change.</p>
            ) : (
              <>
                <h2 className="tl-tm__pane-h">{whenOf(selected)}</h2>
                <p className="tl-tm__detail">
                  {versionTitle(selected)} · {plural(selected.rowCount, 'row')}
                </p>
                {summary.status === 'loading' ? <p className="tl-tm__hint">Comparing…</p> : null}
                {summary.status === 'error' ? (
                  <p className="tl-activity__err" role="alert">
                    {summary.failure?.message ?? 'The comparison did not load.'}
                  </p>
                ) : null}
                {summary.status === 'ready' && parts.length === 0 ? (
                  <p>The board matches this version.</p>
                ) : null}
                {summary.status === 'ready' && parts.length > 0 ? (
                  <ul className="tl-tm__parts">
                    {parts.map((p) => (
                      <li key={p.key}>
                        {p.sentence}
                        {p.rows.length > 0 ? (
                          <span className="tl-tm__rows">
                            {': '}
                            {p.rows.map((r) => `#${r.num} ${r.name}`.trim()).join(', ')}
                            {p.more > 0 ? `, and ${p.more} more` : ''}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {canRestore && !archived ? (
                  <Button
                    variant="primary"
                    loading={busy}
                    disabled={summary.status !== 'ready' || parts.length === 0}
                    onClick={() => setConfirming(true)}
                  >
                    Restore this version
                  </Button>
                ) : null}
                {canRestore && archived ? (
                  <p className="tl-tm__hint">
                    This board is archived. Restore it from the board menu first.
                  </p>
                ) : null}
                {!canRestore ? (
                  <p className="tl-tm__hint">
                    You can browse versions. Restoring needs edit access to Project Planning.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : null}

      {list.status === 'loading' ? (
        <ol className="tl-act__skeleton" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} style={{ '--w': `${40 + ((i * 17) % 30)}%` } as React.CSSProperties} />
          ))}
        </ol>
      ) : null}

      {selected !== null ? (
        <ConfirmDialog
          open={confirming}
          danger
          title={`Restore the board to ${whenOf(selected)}?`}
          message={confirmMessage(whenOf(selected))}
          confirmLabel="Restore"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void restore(selected.id, whenOf(selected));
          }}
        />
      ) : null}
    </main>
  );
}
