'use client';

// What the picked version would do, and the Restore button. Shown twice: as the
// panel's footer when it is collapsed (a title, the one-line summary, Restore and a
// "Show what changes" disclosure) and as the detail pane beside the list when it is
// expanded (every part with its rows named, the hint, the confirm warning).
//
// RESTORE IS A SECONDARY BUTTON: the board already has its one filled pill, and the
// confirm dialog carries the danger.

import { useState } from 'react';
import type { TlBoardVersionMeta, TlVersionSummary } from '@/domain/timelines';
import { Button } from '@/components/ui';
import type { TimelinesFailure } from '@/features/timelines/state';
import {
  oneLineSummary,
  plural,
  summaryParts,
  versionTitle,
  type SummaryPart,
} from './timeMachineModel';

export interface VersionDetailProps {
  variant: 'footer' | 'pane';
  version: TlBoardVersionMeta;
  /** "17 Dec 2026 14:32". */
  when: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  summary: TlVersionSummary | null;
  failure: TimelinesFailure | null;
  /** The Table view has no Gantt, so no ghost bars to look at. */
  noGantt: boolean;
  canRestore: boolean;
  archived: boolean;
  busy: boolean;
  onRestore(): void;
  onRetry(): void;
}

function Parts({ parts }: { parts: readonly SummaryPart[] }) {
  return (
    <ul className="tl-tmp__parts">
      {parts.map((p) => (
        <li key={p.key}>
          {p.sentence}
          {p.rows.length > 0 ? (
            <span className="tl-tmp__partrows">
              {': '}
              {p.rows.map((r) => `#${r.num} ${r.name}`.trim()).join(', ')}
              {p.more > 0 ? `, and ${p.more} more` : ''}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function VersionDetail(p: VersionDetailProps) {
  const [open, setOpen] = useState(false);
  const parts = p.summary ? summaryParts(p.summary) : [];
  const footer = p.variant === 'footer';
  const restorable = p.canRestore && !p.archived;

  return (
    <div className={`tl-tmp__detail tl-tmp__detail--${p.variant}`}>
      {footer ? (
        <p className="tl-tmp__pick">
          <strong>{versionTitle(p.version)}</strong>
          <span className="tl-tmp__muted">
            {p.when} · {plural(p.version.rowCount, 'row')}
          </span>
        </p>
      ) : (
        <>
          <h3 className="tl-tmp__pane-h">{p.when}</h3>
          <p className="tl-tmp__muted">
            {versionTitle(p.version)} · {plural(p.version.rowCount, 'row')}
          </p>
        </>
      )}

      {p.status === 'loading' ? <p className="tl-tmp__muted">Comparing…</p> : null}
      {p.status === 'error' ? (
        <p className="tl-tmp__err" role="alert">
          {p.failure?.message ?? 'The comparison did not load.'}{' '}
          <button type="button" className="tl-tmp__link" onClick={p.onRetry}>
            Retry
          </button>
        </p>
      ) : null}
      {p.status === 'ready' && footer ? <p>{oneLineSummary(parts)}</p> : null}
      {p.status === 'ready' && !footer ? (
        parts.length === 0 ? (
          <p>The board matches this version.</p>
        ) : (
          <Parts parts={parts} />
        )
      ) : null}

      {p.noGantt ? (
        <p className="tl-tmp__muted">Switch to Split or Gantt to see this version&apos;s dates.</p>
      ) : !footer ? (
        <p className="tl-tmp__muted">
          The ghost bars on the Gantt show where each row stood in this version.
        </p>
      ) : null}

      {!footer && restorable ? (
        <p className="tl-tmp__muted">
          Every change made to this board since then is reverted, including other people&apos;s.
        </p>
      ) : null}

      {restorable ? (
        <div className="tl-tmp__actions">
          <Button
            variant="secondary"
            size="sm"
            loading={p.busy}
            disabled={p.status !== 'ready' || parts.length === 0}
            onClick={p.onRestore}
          >
            Restore this version…
          </Button>
          {footer && p.status === 'ready' && parts.length > 0 ? (
            <button
              type="button"
              className="tl-tmp__link"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              Show what changes
            </button>
          ) : null}
        </div>
      ) : null}
      {footer && open && parts.length > 0 ? <Parts parts={parts} /> : null}

      {p.canRestore && p.archived ? (
        <p className="tl-tmp__muted">
          This board is archived. Restore it from the board menu first.
        </p>
      ) : null}
      {!p.canRestore ? (
        <p className="tl-tmp__muted">
          You can browse versions. Restoring needs edit access to Project Planning.
        </p>
      ) : null}
    </div>
  );
}
