'use client';

// The item side panel (design §3.3 drawer, §6.1; plan §3.3): every field of the
// row, the dependency editor and the row's activity, in a right-docked Drawer.
//
// SAME RULES AS THE TABLE, BECAUSE THE SAME COMMANDS. Every edit is the store's
// `updateField`; its refusals ("Enter a date like ...", "Dates on a group come
// from its items. Change an item instead.") appear on the drawer's status line.
// The drawer never validates twice.
// The End calendar greys the days before Start (RQ-0014), but that is a guide
// for the calendar only: typed text and the rule itself stay with the store.
//
// CONTAINERS (a group, or an item with sub-items) show their derived fields
// (dates, % done, effort, auto status) disabled with one note, "Calculated from
// sub-items"; only the status override is theirs to set. Readers get text, not
// disabled inputs, and no control at all: `canEdit` false leaves no editor in
// the DOM.
//
// `rowId === null` is closed. A row that disappears while open (deleted
// elsewhere) closes the drawer through `onClose`.
//
// NO PREVIOUS/NEXT: the contract's props carry no way to open another row, so
// the header holds the path and Close only.

import { useEffect, useId, useMemo, useState } from 'react';
import { EFFORT_TENTHS_SCALE } from '@/domain/timelines';
import type { TlRowEditable, TlStatus } from '@/domain/timelines';
import { formatDate, iterationPath, rowSprintDate, sprintLabel } from '@/features/timelines/engine';
import { Select, SegSwitch, Toggle } from '@/components/ui';
import { useBoard, useBoardApi, useUserPrefs, useWorkspace } from '@/features/timelines/state';
import type { CommandResult } from '@/features/timelines/state';
import { REFUSAL } from '@/features/timelines/state/ops';
import { ActivityList } from '../activity/ActivityList';
import { buildLines } from '../activity/activityModel';
import type { ActivityContext } from '../activity/activityModel';
import { useActivityFeed } from '../activity/useActivityFeed';
import { Avatar } from '../ui/Avatar';
import { DateInput } from '../ui/DateInput';
import { Drawer } from '../ui/Drawer';
import { PersonPicker } from '../ui/PersonPicker';
import { StatusBadge } from '../ui/StatusBadge';
import { StatusMenu } from '../ui/StatusMenu';
import { CommitInput } from './CommitInput';
import { DependencyEditor } from './DependencyEditor';

export interface ItemDrawerProps {
  rowId: string | null;
  onClose(): void;
  canEdit: boolean;
}

const COLOURS = [
  ['tl-group-1', 'Blue'],
  ['tl-group-2', 'Brown'],
  ['tl-group-3', 'Teal'],
  ['tl-group-4', 'Plum'],
  ['tl-group-5', 'Green'],
  ['tl-group-6', 'Cyan'],
  ['tl-group-7', 'Olive'],
  ['tl-group-8', 'Slate'],
] as const;

const EFFORT_OPTIONS = [
  { value: '', label: 'No estimate' },
  ...EFFORT_TENTHS_SCALE.map((t) => ({ value: String(t), label: `${t / 10} MD` })),
];

function Prop({ label, children, id }: { label: string; children: React.ReactNode; id?: string }) {
  return (
    <div className="tl-prop">
      <dt id={id}>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ItemActivity({ rowId }: { rowId: string }) {
  const boardId = useBoard((s) => s.boardId);
  const rows = useBoard((s) => s.rows);
  const people = useWorkspace((s) => s.people);
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const sub = useBoard((s) => s.access.sub);
  const { prefs } = useUserPrefs(sub);
  const feed = useActivityFeed(boardId, { day: null, row: rowId }, null, timeZone);
  const ctx = useMemo<ActivityContext>(
    () => ({
      row: (id) => {
        const r = rows.get(id);
        return r ? { num: r.num, name: r.name } : null;
      },
      person: (id) => people.get(id) ?? null,
      dateFormat: prefs.dateFormat,
      timeZone,
    }),
    [rows, people, prefs.dateFormat, timeZone],
  );
  const lines = useMemo(() => buildLines(feed.entries, ctx), [feed.entries, ctx]);

  if (feed.status === 'loading') return <p className="tl-drawer__note">Loading changes</p>;
  if (feed.status === 'error') {
    return (
      <p className="tl-drawer__note" role="alert">
        The activity did not load. Nothing you saved is affected.{' '}
        <button type="button" className="tl-linkbtn" onClick={feed.reload}>
          Retry
        </button>
      </p>
    );
  }
  if (lines.length === 0) {
    return (
      <p className="tl-drawer__note">
        <strong>No changes in this range.</strong> Changes appear here as people edit the board.
      </p>
    );
  }
  return (
    <>
      <ActivityList lines={lines} timeZone={timeZone} headingLevel={3} />
      {feed.hasMore ? (
        <button
          type="button"
          className="tl-linkbtn"
          onClick={feed.loadMore}
          disabled={feed.loadingMore}
        >
          Show older changes
        </button>
      ) : null}
    </>
  );
}

export function ItemDrawer({ rowId, onClose, canEdit }: ItemDrawerProps) {
  const api = useBoardApi();
  const row = useBoard((s) => (rowId === null ? undefined : s.rows.get(rowId)));
  const d = useBoard((s) => (rowId === null ? undefined : s.derived.get(rowId)));
  const tree = useBoard((s) => s.tree);
  const mask = useBoard((s) => s.board?.workingDays ?? 31);
  const sub = useBoard((s) => s.access.sub);
  const people = useWorkspace((s) => s.people);
  const iterationPattern = useWorkspace((s) => s.settings.adoIterationPattern);
  const { prefs } = useUserPrefs(sub);
  const [tab, setTab] = useState<'details' | 'activity'>('details');
  const [message, setMessage] = useState<string | null>(null);
  const panelId = useId();
  const fmt = prefs.dateFormat;

  // A row that vanished (deleted elsewhere) while open: tell the frame.
  useEffect(() => {
    if (rowId !== null && row === undefined) onClose();
  }, [rowId, row, onClose]);

  const open = rowId !== null && row !== undefined && d !== undefined;

  const report = (r: CommandResult) => setMessage(r.ok ? null : r.reason);
  const set = <K extends keyof TlRowEditable>(field: K, value: TlRowEditable[K]): boolean => {
    if (rowId === null) return false;
    const r = api.getState().updateField(rowId, field, value);
    report(r);
    return r.ok;
  };

  const close = () => {
    setMessage(null);
    setTab('details');
    onClose();
  };

  if (!open || row === undefined || d === undefined || rowId === null) {
    return (
      <Drawer open={false} onClose={close} label="Item details" title={null}>
        {null}
      </Drawer>
    );
  }

  const container = !d.leaf;
  // End never before Start (RQ-0014), on a leaf that is not a milestone. The
  // calendar only guides; the store's updateField still decides.
  const endMin = container || row.milestone ? null : row.start;
  const isGroup = row.level === 1;
  const owner = row.ownerId === null ? null : (people.get(row.ownerId) ?? null);
  const coOwner = row.coOwnerId === null ? null : (people.get(row.coOwnerId) ?? null);
  const path = tree
    .ancestorsOf(rowId)
    .reverse()
    .map((r) => r.name)
    .join(' › ');
  const dash = <span className="tl-muted">—</span>;
  const text = (v: string | null) => (v ? <span>{v}</span> : dash);

  const pctStep = (delta: number) => set('pct', Math.max(0, Math.min(100, row.pct + delta)));

  return (
    <Drawer
      open
      onClose={close}
      label="Item details"
      eyebrow={
        <>
          <span className="tl-drawer__id">#{row.num}</span>
          {path ? <span className="tl-drawer__path"> · {path}</span> : null}
        </>
      }
      title={
        canEdit ? (
          <h1 className="tl-drawer__h1">
            <CommitInput
              className="tl-drawer__titleinput"
              label="Name"
              value={row.name}
              commit={(v) => {
                if (v === '') {
                  setMessage('Every row needs a name.');
                  return false;
                }
                return set('name', v);
              }}
            />
          </h1>
        ) : (
          <h1 className="tl-drawer__h1">{row.name}</h1>
        )
      }
      subheader={
        <SegSwitch
          label="Item sections"
          options={[
            { value: 'details', label: 'Details' },
            { value: 'activity', label: 'Activity' },
          ]}
          value={tab}
          onChange={(v) => setTab(v === 'activity' ? 'activity' : 'details')}
          panelId={panelId}
        />
      }
      status={message}
    >
      <div id={panelId} role="tabpanel" aria-label={tab === 'details' ? 'Details' : 'Activity'}>
        {tab === 'activity' ? (
          <ItemActivity rowId={rowId} />
        ) : (
          <>
            <dl className="tl-props">
              <Prop label="Owner">
                {canEdit ? (
                  <PersonPicker
                    value={row.ownerId}
                    onChange={(id) => set('ownerId', id)}
                    label="Owner"
                    allowEmpty
                  />
                ) : owner ? (
                  <span className="tl-prop__person">
                    <Avatar person={owner} size={20} />
                    {owner.name}
                  </span>
                ) : (
                  <span className="tl-muted">No owner</span>
                )}
              </Prop>
              <Prop label="Co-owner">
                {canEdit ? (
                  <PersonPicker
                    value={row.coOwnerId}
                    onChange={(id) => set('coOwnerId', id)}
                    label="Co-owner"
                    allowEmpty
                  />
                ) : coOwner ? (
                  <span className="tl-prop__person">
                    <Avatar person={coOwner} size={20} />
                    {coOwner.name}
                  </span>
                ) : (
                  <span className="tl-muted">No co-owner</span>
                )}
              </Prop>
              <Prop label="Status">
                {canEdit ? (
                  <StatusMenu
                    status={d.status}
                    auto={d.auto}
                    override={row.statusOverride}
                    leaf={d.leaf}
                    label="Status"
                    onPick={(p) => {
                      if (p.status !== undefined) set('status', p.status as TlStatus);
                      if (p.statusOverride !== undefined) set('statusOverride', p.statusOverride);
                    }}
                  />
                ) : (
                  <StatusBadge
                    status={d.status}
                    late={d.late}
                    auto={!d.leaf && row.statusOverride === null}
                  />
                )}
              </Prop>
              <Prop label="Start">
                {canEdit ? (
                  <DateInput
                    value={container ? d.start : row.start}
                    onCommit={(v) => {
                      set('start', v);
                    }}
                    format={fmt}
                    mask={mask}
                    label="Start"
                    disabled={container}
                  />
                ) : (
                  text(formatDate(d.start, fmt))
                )}
              </Prop>
              <Prop label="End">
                {canEdit ? (
                  <DateInput
                    value={container ? d.end : row.end}
                    min={endMin}
                    openAt={endMin}
                    minMessage={REFUSAL.endBeforeStart}
                    onCommit={(v) => {
                      set('end', v);
                    }}
                    format={fmt}
                    mask={mask}
                    label="End"
                    disabled={container}
                  />
                ) : (
                  text(formatDate(d.end, fmt))
                )}
              </Prop>
              <Prop label="Duration">
                {d.durationDays === null ? dash : <span>{d.durationDays} d</span>}
              </Prop>
              <Prop label="Days left">
                {d.daysLeft === null ? dash : <span>{d.daysLeft} d</span>}
              </Prop>
              <Prop label="% done">
                {canEdit ? (
                  <span className="tl-stepper" role="group" aria-label="% done">
                    <button
                      type="button"
                      aria-label="Decrease by 5"
                      disabled={container || row.pct <= 0}
                      onClick={() => pctStep(-5)}
                    >
                      −
                    </button>
                    <input
                      key={container ? d.pct : row.pct}
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      autoComplete="off"
                      inputMode="numeric"
                      defaultValue={container ? Math.round(d.pct) : row.pct}
                      aria-label="Percent done"
                      disabled={container}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const n = Number(e.currentTarget.value);
                        if (!Number.isFinite(n) || n < 0 || n > 100) {
                          setMessage('Use a value from 0 to 100.');
                          e.currentTarget.value = String(row.pct);
                          return;
                        }
                        if (n !== row.pct) set('pct', Math.round(n));
                      }}
                    />
                    <button
                      type="button"
                      aria-label="Increase by 5"
                      disabled={container || row.pct >= 100}
                      onClick={() => pctStep(5)}
                    >
                      +
                    </button>
                  </span>
                ) : (
                  <span>{Math.round(d.pct)}%</span>
                )}
              </Prop>
              <Prop label="Effort">
                {canEdit && !isGroup ? (
                  <Select
                    size="sm"
                    ariaLabel="Effort MD"
                    value={String((container ? d.effortTenths : row.effortTenths) ?? '')}
                    options={EFFORT_OPTIONS}
                    disabled={container}
                    onChange={(v) => set('effortTenths', v === '' ? null : Number(v))}
                  />
                ) : d.effortTenths === null ? (
                  <span className="tl-muted">No estimate</span>
                ) : (
                  <span>{d.effortTenths / 10} MD</span>
                )}
              </Prop>
              {!isGroup ? (
                <Prop label="Milestone">
                  {canEdit ? (
                    <Toggle
                      checked={row.milestone}
                      disabled={container}
                      onChange={(v) => set('milestone', v)}
                      label={<span className="tl-sr">Milestone</span>}
                    />
                  ) : (
                    <span>{row.milestone ? 'Yes' : 'No'}</span>
                  )}
                </Prop>
              ) : (
                <Prop label="Colour">
                  {canEdit ? (
                    <Select
                      size="sm"
                      ariaLabel="Colour"
                      value={row.color ?? 'tl-group-8'}
                      options={COLOURS.map(([v, l]) => ({ value: v, label: l }))}
                      onChange={(v) => set('color', v)}
                    />
                  ) : (
                    <span>{COLOURS.find(([v]) => v === row.color)?.[1] ?? 'Slate'}</span>
                  )}
                </Prop>
              )}
              <Prop label="Tags">
                {canEdit ? (
                  <CommitInput
                    label="Tags, separated by commas"
                    value={row.tags.join(', ')}
                    commit={(v) => {
                      const tags = [
                        ...new Set(
                          v
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean),
                        ),
                      ];
                      return set('tags', tags);
                    }}
                  />
                ) : row.tags.length > 0 ? (
                  <span>{row.tags.join(', ')}</span>
                ) : (
                  dash
                )}
              </Prop>
              <Prop label="ADO id">
                {canEdit ? (
                  <CommitInput
                    label="ADO id"
                    inputMode="numeric"
                    value={row.adoId === null ? '' : String(row.adoId)}
                    commit={(v) => {
                      if (v === '') return set('adoId', null);
                      if (!/^\d+$/.test(v)) {
                        setMessage('ADO ids are whole numbers.');
                        return false;
                      }
                      return set('adoId', Number(v));
                    }}
                  />
                ) : row.adoId === null ? (
                  dash
                ) : (
                  <span>{row.adoId}</span>
                )}
              </Prop>
              <Prop label="Sprint">{text(sprintLabel(rowSprintDate(d)))}</Prop>
              {iterationPattern !== null ? (
                <Prop label="Iteration path">
                  {text(iterationPath(rowSprintDate(d), iterationPattern))}
                </Prop>
              ) : null}
            </dl>
            {container ? <p className="tl-drawer__note">Calculated from sub-items</p> : null}
            {!isGroup ? <DependencyEditor rowId={rowId} canEdit={canEdit} report={report} /> : null}
          </>
        )}
      </div>
    </Drawer>
  );
}
