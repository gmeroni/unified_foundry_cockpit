'use client';

// The board's time machine (RQ-0004), docked beside the board: the versions of the
// last 30 days drawn as a history graph, what restoring one would change, and the
// restore itself.
//
// NON-MODAL. The panel sits beside the board scroller (board/BoardPage.tsx) and the
// board stays usable. Picking a version hands its row dates to the board store's
// `preview`, which the Gantt draws as ghost bars (gantt/ghosts.ts); the baseline the
// person picked is never touched, so clearing the pick brings it back.
//
// A VERSION IS "THE BOARD BEFORE SOMEONE'S EDITS" and a restore throws the sessions
// after it onto a side branch (historyGraph.ts). Rows are buttons with aria-pressed;
// Up and Down move the pick, Home and End jump, Escape clears it. The graph is
// aria-hidden: the rows say everything in text.
//
// RESTORE IS FOR WRITERS AND ASKS FIRST, exactly as the page it replaces did: a View
// grant browses and previews, and the server answers 403 to a restore anyway. The
// confirm names the date and says every later edit, other people's included, goes.
// Afterwards a toast and the panel's own result offer "Undo restore", which restores
// the version taken just before (`undoVersionId`).
//
// THE LIST FOLLOWS THE BOARD: a revision that moves on through the live feed reloads
// it, at most once every 5 s. A pick that left the list says so.

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, Ref } from 'react';
import type { TlRestoreResult } from '@/domain/timelines';
import { Banner, Button, CloseIcon, ConfirmDialog, EmptyState } from '@/components/ui';
import { newId } from '@/lib/ids';
import { codeFor, messageOf } from '@/features/timelines/state/api';
import { useBoard, useBoardApi, useUserPrefs, useWorkspace } from '@/features/timelines/state';
import { CollapseIcon, ExpandIcon } from '../board/boardIcons';
import { useTimelinesAccess } from '../hooks/accessContext';
import { useTlToasts } from '../ui/toastContext';
import { GraphSvg } from './GraphSvg';
import { VersionDetail } from './VersionDetail';
import { buildHistory, gutterFor } from './historyGraph';
import {
  confirmMessage,
  plural,
  previewLabel,
  refusalText,
  restoreUrl,
  versionDetail,
  versionTitle,
  versionWhen,
} from './timeMachineModel';
import { useVersionList } from './useVersionList';
import { useVersionSummary } from './useVersionSummary';

const nowMs = (): number => Date.now();

/** The list reloads when the board revision moves, at most this often. */
export const LIST_RELOAD_MS = 5000;

export interface TimeMachinePanelProps {
  boardId: string;
  view: 'split' | 'table' | 'gantt';
  /** Effective: the preference and the board keeping its 960 px. */
  expanded: boolean;
  canExpand: boolean;
  onExpandedChange(expanded: boolean): void;
  onClose(): void;
  /** The board toolbar's chip clears the pick through this. */
  handleRef?: Ref<TimeMachinePanelHandle>;
}

export interface TimeMachinePanelHandle {
  clearPick(): void;
}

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

export function TimeMachinePanel(props: TimeMachinePanelProps) {
  const { boardId, view, expanded, canExpand, onExpandedChange, onClose } = props;
  const access = useTimelinesAccess();
  const canRestore = access.level === 'write';
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const { prefs } = useUserPrefs(access.sub);
  const toasts = useTlToasts();
  const boardApi = useBoardApi();
  const rev = useBoard((s) => s.rev);
  const rowCount = useBoard((s) => s.rows.size);
  const archived = useBoard((s) => s.board?.archivedAt != null);
  const baselines = useBoard((s) => s.baselines);

  const list = useVersionList(boardId);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const summary = useVersionSummary(boardId, pickedId, rev);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  const versions = list.versions;
  const graph = useMemo(
    () => buildHistory(versions, baselines, rowCount, timeZone),
    [versions, baselines, rowCount, timeZone],
  );
  const picked = versions.find((v) => v.id === pickedId) ?? null;
  // A pick the list no longer holds: it aged out, or a reload moved on without it.
  const expired = pickedId !== null && list.status === 'ready' && picked === null;
  const whenOf = (takenAt: string) => versionWhen({ takenAt }, timeZone, prefs.dateFormat);

  // ---- the list follows the board ------------------------------------------------

  const lastLoad = useRef(0);
  const seenRev = useRef(rev);
  const { reload } = list;
  useEffect(() => {
    lastLoad.current = nowMs();
  }, []);
  useEffect(() => {
    if (rev === seenRev.current) return;
    seenRev.current = rev;
    const wait = Math.max(0, LIST_RELOAD_MS - (nowMs() - lastLoad.current));
    const timer = setTimeout(() => {
      lastLoad.current = nowMs();
      reload();
    }, wait);
    return () => clearTimeout(timer);
  }, [rev, reload]);

  // ---- ghosts ----------------------------------------------------------------------

  // The previous ghosts stay while the next version's dates load, so scrubbing morphs
  // from one version to the next instead of flashing the live bars between picks.
  const { setPreview } = boardApi.getState();
  const summaryData = summary.data;
  useEffect(() => {
    if (pickedId === null || expired || summary.status === 'error') {
      setPreview(null);
      return;
    }
    if (picked === null || summaryData === null || summaryData.version.id !== picked.id) return;
    setPreview({
      versionId: picked.id,
      when: previewLabel(picked, timeZone, new Date().toISOString()),
      rows: new Map(summaryData.rowDates.map((r) => [r.rowId, r])),
    });
  }, [pickedId, expired, summary.status, picked, summaryData, timeZone, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  // ---- picking ---------------------------------------------------------------------

  const pickable = graph.items.flatMap((i) => (i.kind === 'version' ? [i.key] : []));
  const pick = (id: string | null) => {
    setPickedId(id);
    setFailure(null);
  };
  useImperativeHandle(props.handleRef, () => ({ clearPick: () => pick(null) }), []);
  const onNavKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (pickable.length === 0) return;
    const at = pickedId === null ? -1 : pickable.indexOf(pickedId);
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = Math.min(pickable.length - 1, at + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, at < 0 ? 0 : at - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = pickable.length - 1;
    if (next === null) return;
    e.preventDefault();
    const id = pickable[next]!;
    pick(id);
    navRef.current?.querySelector<HTMLElement>(`[data-version-id="${CSS.escape(id)}"]`)?.focus();
  };
  const onPanelKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape' || confirming || pickedId === null) return;
    e.preventDefault();
    e.stopPropagation();
    pick(null);
  };

  // ---- restore ---------------------------------------------------------------------

  // The toast's Undo calls `restore` from a closure, so `busy` can be stale there: a ref
  // is the re-entry guard. A call while one restore is in flight does nothing.
  const inFlight = useRef(false);
  const restore = async (versionId: string, when: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    // A new restore clears the last outcome, so a failure never sits by an old success.
    setOutcome(null);
    try {
      const result = await postRestore(boardId, versionId);
      setOutcome({ result, when });
      lastLoad.current = nowMs();
      list.reload();
      // The board now equals the picked version: its ghosts would sit on the bars.
      setPickedId(null);
      void boardApi
        .getState()
        .sync()
        .catch(() => {});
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
      inFlight.current = false;
      setBusy(false);
    }
  };

  // ---- parts of the view -----------------------------------------------------------

  const detail =
    picked !== null ? (
      <VersionDetail
        variant={expanded ? 'pane' : 'footer'}
        version={picked}
        when={whenOf(picked.takenAt)}
        status={summary.status}
        summary={summary.data}
        failure={summary.failure}
        noGantt={view === 'table'}
        canRestore={canRestore}
        archived={archived}
        busy={busy}
        onRestore={() => setConfirming(true)}
        onRetry={summary.retry}
      />
    ) : expired ? (
      <p className="tl-tmp__muted">That version is older than 30 days now.</p>
    ) : null;

  const now = new Date().toISOString();
  const targetWhen = (at: string) => previewLabel({ takenAt: at }, timeZone, now);

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape clears the pick from anywhere in the panel
    <aside
      className={`tl-tmp${expanded ? ' tl-tmp--expanded' : ''}`}
      aria-label="Time machine"
      onKeyDown={onPanelKeyDown}
    >
      <header className="tl-tmp__head">
        <div className="tl-tmp__titles">
          <h2 className="tl-tmp__h">Time machine</h2>
          <p className="tl-tmp__sub">The board before each editing session, last 30 days</p>
        </div>
        {canExpand || expanded ? (
          <Button
            variant="icon"
            aria-label={expanded ? 'Collapse the time machine' : 'Expand the time machine'}
            title={expanded ? 'Collapse' : 'Expand'}
            onClick={() => onExpandedChange(!expanded)}
          >
            {expanded ? <CollapseIcon /> : <ExpandIcon />}
          </Button>
        ) : null}
        <Button variant="icon" aria-label="Close the time machine" title="Close" onClick={onClose}>
          <CloseIcon />
        </Button>
      </header>

      <div className="tl-tmp__body">
        <div className="tl-tmp__main">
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
            <div className="tl-tmp__outcome" role="status" aria-label="Restore result">
              <p className="tl-tmp__outcome-title">
                {outcome.result.applied === 0 && outcome.result.refused.length === 0
                  ? `The board already matched ${outcome.when}. Nothing changed.`
                  : `Restored the board to ${outcome.when}.`}
              </p>
              {outcome.result.refused.length > 0 ? (
                <>
                  <p>These parts could not be put back; the rest was:</p>
                  <ul className="tl-tmp__refused">
                    {outcome.result.refused.map((r, i) => (
                      <li key={i}>{refusalText(r)}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {/* The toast's Undo lasts 8 seconds; this one stays while the panel shows the
                  outcome, so looking away does not lose the way back. */}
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
            <p className="tl-tmp__err" role="alert">
              {failure}
            </p>
          ) : null}

          {list.status === 'loading' ? (
            <ol className="tl-tmp__skeleton" aria-hidden="true">
              {Array.from({ length: 7 }, (_, i) => (
                <li key={i} style={{ '--w': `${40 + ((i * 17) % 30)}%` } as React.CSSProperties} />
              ))}
            </ol>
          ) : null}

          {list.status !== 'loading' ? (
            // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- arrow keys move the pick between the version buttons
            <nav
              className="tl-tmp__list"
              aria-label="Versions"
              ref={navRef}
              onKeyDown={onNavKeyDown}
              style={{ '--tmp-gutter': `${gutterFor(graph.laneCount)}px` } as React.CSSProperties}
            >
              {versions.length === 0 && list.status === 'ready' ? (
                <>
                  <ol className="tl-tmp__rows">
                    <li className="tl-tmp__row tl-tmp__row--now">
                      <strong>Now</strong>
                      <span className="tl-tmp__muted">{plural(rowCount, 'row')}</span>
                    </li>
                  </ol>
                  <EmptyState
                    title="No versions yet"
                    hint="A version is saved just before the first change of each editing session."
                  />
                </>
              ) : (
                <div className="tl-tmp__graphbox">
                  <GraphSvg graph={graph} pickedId={expired ? null : pickedId} />
                  <ol className="tl-tmp__rows">
                    {graph.items.map((it) => {
                      if (it.kind === 'now') {
                        return (
                          <li key={it.key} className="tl-tmp__row tl-tmp__row--now">
                            <strong>Now</strong>
                            <span className="tl-tmp__muted">
                              {it.rowCount === null ? 'The live board' : plural(it.rowCount, 'row')}
                            </span>
                          </li>
                        );
                      }
                      if (it.kind === 'day') {
                        return (
                          <li key={it.key} className="tl-tmp__row tl-tmp__row--day">
                            <h3 className="tl-tmp__day">{it.heading}</h3>
                          </li>
                        );
                      }
                      if (it.kind === 'restore') {
                        const to =
                          it.target === 'listed' && it.targetAt !== null
                            ? `to ${targetWhen(it.targetAt)}`
                            : it.target === 'expired' && it.targetAt !== null
                              ? `to ${targetWhen(it.targetAt)}, older than this list`
                              : it.target === 'expired'
                                ? 'to an earlier version, older than this list'
                                : null;
                        return (
                          <li key={it.key} className="tl-tmp__row tl-tmp__row--event">
                            {to === null ? (
                              <span>
                                <strong>{it.actorName}</strong> restored the board to an earlier
                                version
                              </span>
                            ) : (
                              <span>
                                <strong>{it.actorName}</strong> restored the board {to}
                              </span>
                            )}
                          </li>
                        );
                      }
                      const v = it.version;
                      return (
                        <li key={it.key} className="tl-tmp__row">
                          <button
                            type="button"
                            className={`tl-tmp__version${it.dropped ? ' tl-tmp__version--dropped' : ''}`}
                            data-version-id={v.id}
                            aria-pressed={v.id === pickedId && !expired}
                            onClick={() => pick(v.id)}
                          >
                            <span className="tl-tmp__vtext">
                              <span className="tl-tmp__title">{versionTitle(v)}</span>
                              <span className="tl-tmp__muted">
                                {versionDetail(v, timeZone)}
                                {it.dropped ? (
                                  <>
                                    {' · dropped '}
                                    <span className="tl-tmp__sr">
                                      {`by ${it.droppedBy ?? 'a'}${it.droppedBy ? "'s" : ''} restore`}
                                    </span>
                                  </>
                                ) : null}
                              </span>
                            </span>
                            {it.baselines.map((b) => (
                              <span key={b.id} className="tl-tmp__tag">
                                <span className="tl-tmp__tag-glyph" aria-hidden="true" />
                                <span className="tl-tmp__sr">Baseline </span>
                                {b.name}
                              </span>
                            ))}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </nav>
          ) : null}

          {!expanded && detail !== null ? (
            <div className="tl-tmp__footer" aria-live="polite">
              {detail}
            </div>
          ) : null}
        </div>

        {expanded ? (
          <section className="tl-tmp__pane" aria-label="Selected version" aria-live="polite">
            {detail ?? (
              <p className="tl-tmp__muted">Pick a version to see what restoring it would change.</p>
            )}
          </section>
        ) : null}
      </div>

      {picked !== null ? (
        <ConfirmDialog
          open={confirming}
          danger
          title={`Restore the board to ${whenOf(picked.takenAt)}?`}
          message={confirmMessage(whenOf(picked.takenAt))}
          confirmLabel="Restore"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void restore(picked.id, whenOf(picked.takenAt));
          }}
        />
      ) : null}
    </aside>
  );
}
