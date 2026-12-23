'use client';

// The board page's non-ready states (design.md §7): the loading skeleton (header
// bars, the toolbar's disabled controls, twelve skeleton rows and tracks), the
// missing board, and the load failure with its recovery.
//
// SKELETON, NOT A SPINNER: the page keeps its final shape so nothing jumps when the
// data arrives. The shimmer is CSS and only under `prefers-reduced-motion:
// no-preference`. A status line says "Loading board" and the frame replaces it with
// "Board loaded".
//
// THE WAY BACK KEEPS ITS ORIGIN: the missing and failed states return to the Home
// tab the plan was opened from (homeModel.ts, `homeHref`), never a fixed /timelines.

import Link from 'next/link';
import { Banner, Button, EmptyState } from '@/components/ui';
import type { TimelinesFailure } from '@/features/timelines/state';
import { homeBackLabel, homeHref } from '../home/homeModel';
import type { HomeOrigin } from '../home/homeModel';
import { BoardBackLink } from './BoardHeader';
import { loadFailureCopy } from './boardLogic';

export function BoardSkeleton() {
  return (
    <div className="tl-board tl-board--loading" aria-busy="true">
      <p className="tl-sr" role="status">
        Loading board
      </p>
      <div className="tl-boardhead" aria-hidden="true">
        <span className="tl-skeleton tl-skeleton--h1" />
        <span className="tl-skeleton tl-skeleton--claim" />
      </div>
      <div className="tl-toolbar tl-toolbar--skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="tl-skeleton tl-skeleton--control" />
        ))}
      </div>
      <div className="tl-board__scroller" aria-hidden="true">
        <div className="tl-skelrows">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="tl-skelrow">
              <span className="tl-skeleton" style={{ width: `${40 + ((i * 13) % 31)}%` }} />
              <span
                className="tl-skeleton tl-skelrow__track"
                style={{ marginLeft: `${(i * 7) % 40}%`, width: `${14 + ((i * 11) % 30)}%` }}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BoardMissing({ origin }: { origin: HomeOrigin }) {
  const copy = loadFailureCopy({ code: 'not-found', status: 404, message: '' });
  return (
    <EmptyState
      title="This board is not here"
      hint={copy.message}
      action={
        <Link className="ui-btn ui-btn--primary ui-btn--sm" href={homeHref(origin)}>
          {homeBackLabel(origin).long}
        </Link>
      }
    />
  );
}

export function BoardLoadError({
  failure,
  boardName,
  origin,
  onRetry,
}: {
  origin: HomeOrigin;
  failure: TimelinesFailure | null;
  boardName?: string | null;
  onRetry(): void;
}) {
  const copy = loadFailureCopy(failure);
  return (
    <div className="tl-board tl-board--error">
      <div className="tl-boardhead__row">
        <BoardBackLink origin={origin} />
        <h1 className="tl-boardhead__h1">{boardName ?? 'Board'}</h1>
      </div>
      <Banner
        type="critical"
        title={copy.message}
        action={
          copy.action === 'retry' ? (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Retry
            </Button>
          ) : copy.action === 'sign-in' ? (
            <a className="ui-btn ui-btn--secondary ui-btn--sm" href="/auth/login">
              Sign in
            </a>
          ) : (
            <Link className="ui-btn ui-btn--secondary ui-btn--sm" href={homeHref(origin)}>
              {homeBackLabel(origin).long}
            </Link>
          )
        }
      />
    </div>
  );
}
