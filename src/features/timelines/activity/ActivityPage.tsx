'use client';

// The board's activity page (design §3.5): who changed what, newest first,
// grouped by day, filtered by range and by row.
//
// RANGE AND ROW LIVE IN THE URL (`?range=30&row=<id>`), read once from
// window.location and written with history.replaceState: no router dependency,
// and a pasted link reopens the same view. The range is a group of aria-pressed
// buttons, not a tablist: one list redraws and there are no panels.
//
// THE PLAN'S ORIGIN RIDES ALONG. `?from=portfolio` (the Home tab the plan was
// opened from) is read the same way and carried on every link back to the plan,
// so the plan's own back link still returns to Portfolio (homeModel.ts).
//
// COALESCING AND COLLAPSING happen in activityModel.ts, on the client. "Today"
// asks the server for `day=`; 7, 30 and 90 days page until the cut-off.

import { useMemo, useState } from 'react';
import type { TlBoardPayload } from '@/domain/timelines';
import type { TlAccess } from '@/domain/timelines';
import { todayIso } from '@/features/timelines/engine';
import { Banner, Button, EmptyState, Select } from '@/components/ui';
import { useUserPrefs, useWorkspace } from '@/features/timelines/state';
import { boardHref, parseHomeOrigin } from '../home/homeModel';
import type { HomeOrigin } from '../home/homeModel';
import { ActivityList } from './ActivityList';
import { RANGE_LABEL, buildLines, dayOf, rangeStart } from './activityModel';
import type { ActivityContext, ActivityRange } from './activityModel';
import { useActivityFeed } from './useActivityFeed';
import { useJsonResource } from './useJsonResource';

const RANGES: ActivityRange[] = ['today', '7', '30', '90'];

function initialParams(): { range: ActivityRange; row: string; origin: HomeOrigin } {
  if (typeof window === 'undefined') return { range: '7', row: '', origin: 'list' };
  const p = new URLSearchParams(window.location.search);
  const r = p.get('range');
  return {
    range: RANGES.includes(r as ActivityRange) ? (r as ActivityRange) : '7',
    row: p.get('row') ?? '',
    origin: parseHomeOrigin(p),
  };
}

function writeParams(range: ActivityRange, row: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('range', range);
  if (row) url.searchParams.set('row', row);
  else url.searchParams.delete('row');
  window.history.replaceState(window.history.state, '', url);
}

export function ActivityPage({ boardId }: { boardId: string }) {
  const [{ range, row, origin }, setFilters] = useState(initialParams);
  const people = useWorkspace((s) => s.people);
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const access = useJsonResource<TlAccess>('/api/timelines/access');
  const board = useJsonResource<TlBoardPayload>(
    `/api/timelines/boards/${encodeURIComponent(boardId)}`,
  );
  const { prefs } = useUserPrefs(access.data?.sub ?? '');

  const today = todayIso(timeZone);
  const until = range === 'today' ? null : rangeStart(range, today);
  const feed = useActivityFeed(
    boardId,
    { day: range === 'today' ? today : null, row: row || null },
    until,
    timeZone,
  );

  const rows = board.data?.rows;
  const rowMap = useMemo(() => new Map((rows ?? []).map((r) => [r.id, r])), [rows]);
  const ctx = useMemo<ActivityContext>(
    () => ({
      row: (id) => {
        const r = rowMap.get(id);
        return r ? { num: r.num, name: r.name } : null;
      },
      person: (id) => people.get(id) ?? null,
      dateFormat: prefs.dateFormat,
      timeZone,
    }),
    [rowMap, people, prefs.dateFormat, timeZone],
  );
  const lines = useMemo(
    () =>
      buildLines(feed.entries, ctx).filter((l) => until === null || dayOf(l.at, timeZone) >= until),
    [feed.entries, ctx, until, timeZone],
  );

  const rowOptions = useMemo(
    () => [
      { value: '', label: 'All rows' },
      ...[...(rows ?? [])]
        .filter((r) => r.deletedAt === null)
        .sort((a, b) => a.num - b.num)
        .map((r) => ({ value: r.id, label: `#${r.num} ${r.name}` })),
    ],
    [rows],
  );

  const change = (nextRange: ActivityRange, nextRow: string) => {
    setFilters({ range: nextRange, row: nextRow, origin });
    writeParams(nextRange, nextRow);
  };

  const rangeWords = range === 'today' ? 'today' : `in the last ${RANGE_LABEL[range]}`;
  const n = lines.length;
  const heading =
    feed.status === 'ready' ? `${n} ${n === 1 ? 'change' : 'changes'} ${rangeWords}` : 'Activity';
  const boardName = board.data?.board.name ?? 'Board';

  return (
    <main className="tl-activity" aria-busy={feed.status === 'loading'}>
      <h1 className="tl-activity__h1">{heading}</h1>
      <a className="tl-activity__back" href={boardHref(boardId, origin)}>
        ← {boardName}
      </a>

      <div className="tl-activity__bar">
        <div className="tl-activity__ranges" role="group" aria-label="Range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className="tl-pill"
              aria-pressed={r === range}
              onClick={() => change(r, row)}
            >
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>
        <Select
          value={row}
          onChange={(v) => change(range, v)}
          options={rowOptions}
          ariaLabel="Row"
          size="sm"
        />
      </div>

      <p className="tl-sr" role="status">
        {feed.status === 'loading'
          ? 'Loading changes'
          : feed.status === 'ready'
            ? `${n} changes loaded`
            : ''}
      </p>

      {feed.status === 'error' ? (
        <Banner
          type="critical"
          title="The activity did not load. Nothing you saved is affected."
          detail="Check the connection and retry."
          action={
            <Button variant="secondary" size="sm" onClick={feed.reload}>
              Retry
            </Button>
          }
        />
      ) : null}

      {feed.status === 'loading' ? (
        <ol className="tl-act__skeleton" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} style={{ '--w': `${40 + ((i * 17) % 30)}%` } as React.CSSProperties} />
          ))}
        </ol>
      ) : null}

      {feed.status === 'ready' && n === 0 ? (
        <EmptyState
          title="No changes in this range"
          hint="Changes appear here as people edit the board."
        />
      ) : null}

      {feed.status === 'ready' && n > 0 ? (
        <ActivityList
          lines={lines}
          timeZone={timeZone}
          rowHref={(id) => boardHref(boardId, origin, { row: id })}
        />
      ) : null}

      {feed.status === 'ready' && feed.failure ? (
        <p className="tl-activity__err" role="alert">
          Older changes did not load. Nothing you saved is affected. Try again.
        </p>
      ) : null}

      {feed.status === 'ready' && feed.hasMore ? (
        <div className="tl-activity__more">
          <Button variant="secondary" loading={feed.loadingMore} onClick={feed.loadMore}>
            Show older changes
          </Button>
        </div>
      ) : null}
    </main>
  );
}
