'use client';

// The board toolbar (design.md §3.3, §11.3): one 40 px row of 32 px controls.
//
// LEFT GROUP, ALWAYS: Undo, Redo, the view switch, search, Filters, Clear filters,
// Columns (Table and Split only), the sort chip, Levels 1 2 3 (ui/LevelButtons.tsx,
// shared with Portfolio) and New item (writers).
//
// UNDO AND REDO NAME THEIR STEP. The accessible name (and tooltip) is "Undo
// change status of “Design”", from the store's undoLabel; plain "Undo" when the
// step is unnamed or there is none (docs/design/2026-12-undo-redo-timelines.md).
//
// COLUMNS IS A LABELLED BUTTON, NOT ONLY THE HEADER ICON (RQ-0007). It opens the
// board's one Columns menu (BoardPage owns it). The table header's corner icon
// scrolls away with the split pane's columns; this one never does. It is absent
// in Gantt-only, where the table shows Name alone, and readers have it too: the
// column set is a personal view and sends nothing.
//
// THE SORT CHIP IS THE SORT'S HOME. A column sort lives in a header button, and a
// layout can hide that header (Gantt-only) or scroll it away (split), so the state
// would be easy to lose and impossible to undo: sorting by Owner then wanting the
// order back. While a sort is on, "Sorted by Owner" and its arrow show here in every
// layout, with a x that returns to board order and, unless it already is ID
// ascending, "Sort by #". RIGHT GROUP, Split and Gantt views,
// after a 1 px seam: zoom, scale, Today, Go to date, Fit, Baseline, then either the
// inline Colour by select, Critical path and Dependencies toggles with Legend
// (toolbar 1500 px and wider) or one View menu holding them (narrower). The Legend
// POPOVER is mounted in both cases (a Modal's scrim would hide the Gantt it
// decodes, design §6.10); the menu item opens it with showPopover, anchored to the
// View trigger.
//
// THE TABLE LAYOUT GETS COLOUR BY AND LEGEND TOO (RQ-0006): the status icon takes
// the hue there, so the choice and its key belong in every layout. Its right group
// is just those two, inline from 1100 px (it is short), in the View menu below.
// Colour by is the person's own view, so readers get it as well.
//
// WIDTH DECIDES IN CODE, not CSS (hooks/useElementWidth.ts): exactly one of the
// two variants is in the DOM. Below 1100 the search field collapses to an icon
// button that expands it in place, and New item and Columns drop their labels to
// their icons with an accessible name.
//
// READERS get no New item and no baseline save/delete; everything that only reads
// (view, search, filters, levels, zoom, today) stays.
//
// WHO ELSE IS HERE (RQ-0022) ends the right group, after a seam, so it wraps with that
// group and costs no group gap of its own: the initials of every other person
// on the plan (board/presence.ts), name on hover, at most four then "+n". A
// screen reader hears one sentence, "Also on this plan: ...". Neutral chips: no
// per-person colour, status owns colour. Nothing renders when nobody else is here.

import { useImperativeHandle, useRef, useState } from 'react';
import type { Ref, RefObject } from 'react';
import { announce } from '@/lib/announce';
import {
  Button,
  ConfirmDialog,
  Menu,
  SearchField,
  SegSwitch,
  Select,
  Toggle,
} from '@/components/ui';
import type { MenuItem } from '@/components/ui';
import { CalendarIcon, CloseIcon, SearchIcon } from '@/components/ui';
import type { IsoDate, TlBaselineMeta, TlStatus } from '@/domain/timelines';
import {
  COLOUR_MODES,
  COLOUR_MODE_LABEL,
  formatDate,
  legendGroups,
} from '@/features/timelines/engine';
import type { ColourMode, DateFormat, TlTree } from '@/features/timelines/engine';
import { stepName, useBoard, useBoardApi } from '@/features/timelines/state';
import { presenceChips } from './presence';
import type { TimeScale, ViewMode, ViewPrefs } from '@/features/timelines/state';
import { useElementWidth } from '../hooks/useElementWidth';
import { Legend } from '../ui/Legend';
import { LevelButtons } from '../ui/LevelButtons';
import { DateInput } from '../ui/DateInput';
import { PeopleFilter } from '../ui/PersonPicker';
import type { GanttApi } from '../gantt/ganttApi';
import { BaselineSaveDialog } from './BaselineSaveDialog';
import {
  ColumnsIcon,
  FilterIcon,
  FitIcon,
  HistoryIcon,
  PlusIcon,
  RedoIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './boardIcons';
import { filterFacetCount } from './boardLogic';
import { collapsedForLevel, shownLevel } from './levels';
import type { ShownLevel } from './levels';
import { ToolPopover } from './ToolPopover';
import { COLUMN_BY_KEY } from '../table/columns';

export interface ToolbarHandle {
  focusSearch(): void;
}

export interface BoardToolbarProps {
  prefs: ViewPrefs;
  view: ViewMode;
  setPrefs(patch: Partial<ViewPrefs>): void;
  onViewChange(v: ViewMode): void;
  canEdit: boolean;
  disabled?: boolean;
  tree: TlTree;
  today: IsoDate;
  dateFormat: DateFormat;
  workingDays: number;
  apiRef: RefObject<GanttApi | null>;
  baselines: readonly TlBaselineMeta[];
  onNewItem(): void;
  /** Open the board's Columns menu at this trigger. */
  onColumns(anchor: HTMLElement): void;
  columnsMenuOpen: boolean;
  onShowShortcuts(): void;
  onBaselineSaved(name: string, id: string | null): void;
  /** The time machine panel: its toggle, and the chip that stands in for the Baseline select while a version's ghosts show. */
  timeMachine: {
    open: boolean;
    onToggle(): void;
    preview: { when: string; onClear(): void } | null;
  };
  handleRef?: Ref<ToolbarHandle>;
}

const SCALES: { value: TimeScale; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
];

const STATUS_FILTERS: { value: TlStatus | 'late'; label: string }[] = [
  { value: 'not-started', label: 'To start' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'done', label: 'Completed' },
  { value: 'on-hold', label: 'On hold' },
  { value: 'late', label: 'Late (computed)' },
];

/** "Colour by status", "Colour by group", "No colour": the choice reads as a sentence. */
const colourLabel = (m: ColourMode): string =>
  m === 'none' ? 'No colour' : `Colour by ${COLOUR_MODE_LABEL[m].toLowerCase()}`;
const COLOUR_OPTIONS = COLOUR_MODES.map((m) => ({ value: m, label: colourLabel(m) }));

const NO_BASELINE = '';
const SAVE_BASELINE = '__save';
const DELETE_BASELINE = '__delete';

function FiltersPanel({
  prefs,
  setPrefs,
}: {
  prefs: ViewPrefs;
  setPrefs(p: Partial<ViewPrefs>): void;
}) {
  const f = prefs.filter;
  const statuses = f.statuses ?? [];
  const setFilter = (patch: Partial<typeof f>) => {
    const next = { ...f, ...patch };
    for (const k of ['owners', 'coOwners', 'statuses'] as const) {
      if (next[k] && next[k]?.length === 0) delete next[k];
    }
    setPrefs({ filter: next });
  };
  return (
    <div className="tl-filters">
      <div className="tl-filters__row">
        <span className="tl-filters__label">Owner</span>
        <PeopleFilter
          label="Owner"
          value={f.owners ?? []}
          onChange={(owners) => setFilter({ owners })}
        />
      </div>
      <div className="tl-filters__row">
        <span className="tl-filters__label">Co-owner</span>
        <PeopleFilter
          label="Co-owner"
          value={f.coOwners ?? []}
          onChange={(coOwners) => setFilter({ coOwners })}
        />
      </div>
      <fieldset className="tl-filters__status">
        <legend className="tl-filters__label">Status</legend>
        {STATUS_FILTERS.map((s) => (
          <label key={s.value} className="tl-filters__check">
            <input
              type="checkbox"
              checked={statuses.includes(s.value)}
              onChange={(e) =>
                setFilter({
                  statuses: e.target.checked
                    ? [...statuses, s.value]
                    : statuses.filter((x) => x !== s.value),
                })
              }
            />
            {s.label}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

function GoToDate({
  format,
  mask,
  apiRef,
  today,
}: {
  format: DateFormat;
  mask: number;
  apiRef: RefObject<GanttApi | null>;
  today: IsoDate;
}) {
  const [draft, setDraft] = useState<IsoDate | null>(today);
  return (
    <ToolPopover
      label="Go to date"
      trigger={<CalendarIcon />}
      triggerClassName="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
      width={280}
    >
      {(close) => (
        <div className="tl-goto">
          <DateInput
            value={draft}
            onCommit={setDraft}
            format={format}
            mask={mask}
            label="Go to date"
          />
          <Button
            size="sm"
            disabled={draft === null}
            onClick={() => {
              if (draft) apiRef.current?.goToDate(draft);
              close();
            }}
          >
            Go
          </Button>
        </div>
      )}
    </ToolPopover>
  );
}

/** The other people on this plan, as initials chips (RQ-0022). */
function PresenceChips() {
  const people = useBoard((s) => s.presence);
  const chips = presenceChips(people);
  if (chips.shown.length === 0) return null;
  return (
    <>
      <span className="tl-toolbar__seam" aria-hidden="true" />
      <span className="tl-sr">{chips.label}</span>
      <span className="tl-presence__chips" aria-hidden="true">
        {chips.shown.map((c, i) => (
          <span key={`${c.name}-${i}`} className="tl-presence__chip" title={c.name}>
            {c.initials}
          </span>
        ))}
        {chips.more > 0 ? (
          <span className="tl-presence__chip" title={chips.moreNames.join(', ')}>
            +{chips.more}
          </span>
        ) : null}
      </span>
    </>
  );
}

export function BoardToolbar(props: BoardToolbarProps) {
  const {
    prefs,
    view,
    setPrefs,
    onViewChange,
    canEdit,
    disabled = false,
    tree,
    dateFormat,
    workingDays,
    apiRef,
    baselines,
    onNewItem,
    onColumns,
    columnsMenuOpen,
    onShowShortcuts,
    onBaselineSaved,
    timeMachine,
  } = props;
  const api = useBoardApi();
  const canUndo = useBoard((s) => s.canUndo);
  const canRedo = useBoard((s) => s.canRedo);
  const undoLabel = useBoard((s) => s.undoLabel);
  const redoLabel = useBoard((s) => s.redoLabel);
  const [measure, width] = useElementWidth<HTMLDivElement>(1600);
  const searchInput = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [baselineDialog, setBaselineDialog] = useState<'save' | 'delete' | null>(null);
  const legendMenuHost = useRef<HTMLSpanElement>(null);

  /** Open the legend popover from the View menu, anchored to the View trigger. */
  const openLegend = () => {
    const el = document.getElementById('tl-legend');
    if (!el || el.matches(':popover-open')) return;
    const source = legendMenuHost.current?.querySelector('button') ?? undefined;
    try {
      (el as HTMLElement & { showPopover(o?: { source?: Element }): void }).showPopover({ source });
    } catch {
      el.showPopover();
    }
    el.focus();
  };

  const compact = width < 1100;
  const inline = width >= 1500;
  const facets = filterFacetCount(prefs.filter);
  const gantt = view !== 'table';
  const level = shownLevel(tree, prefs.collapsed);
  const selectedBaseline = baselines.find((b) => b.id === prefs.baselineId) ?? null;

  useImperativeHandle(
    props.handleRef,
    () => ({
      focusSearch() {
        if (searchInput.current) {
          searchInput.current.focus();
          return;
        }
        // Collapsed: the input mounts on the next commit, then takes focus.
        setSearchOpen(true);
        requestAnimationFrame(() => searchInput.current?.focus());
      },
    }),
    [],
  );

  const pickBaseline = (value: string) => {
    if (value === SAVE_BASELINE) return setBaselineDialog('save');
    if (value === DELETE_BASELINE) return setBaselineDialog('delete');
    const id = value === NO_BASELINE ? null : value;
    setPrefs({ baselineId: id });
    void api.getState().showBaseline(id);
  };

  const baselineOptions = [
    { value: NO_BASELINE, label: 'No baseline' },
    ...baselines.map((b) => ({ value: b.id, label: b.name })),
    ...(canEdit
      ? [
          { value: SAVE_BASELINE, label: 'Save baseline\u2026' },
          ...(selectedBaseline ? [{ value: DELETE_BASELINE, label: 'Delete baseline\u2026' }] : []),
        ]
      : []),
  ];

  const colourMenu: MenuItem[] = COLOUR_MODES.map((m) => ({
    kind: 'toggle',
    id: `colour-${m}`,
    label: colourLabel(m),
    checked: prefs.colourBy === m,
    onSelect: () => setPrefs({ colourBy: m }),
  }));
  const colourSelect = (
    <Select
      size="sm"
      ariaLabel="Colour by"
      title="Colour by"
      value={prefs.colourBy}
      options={COLOUR_OPTIONS}
      disabled={disabled}
      onChange={(v) => setPrefs({ colourBy: v as ColourMode })}
    />
  );
  const legendItem: MenuItem = {
    id: 'legend',
    label: 'Legend',
    opensDialog: true,
    onSelect: openLegend,
  };
  const legendButton = (
    <button
      type="button"
      className="ui-btn ui-btn--ghost ui-btn--sm"
      popoverTarget="tl-legend"
      title="Legend"
    >
      Legend
    </button>
  );
  const legend = (
    <Legend id="tl-legend" mode={prefs.colourBy} groups={legendGroups(tree)} shapes={gantt} />
  );

  const viewMenu: MenuItem[] = [
    {
      kind: 'toggle',
      id: 'critical',
      label: 'Critical path',
      checked: prefs.showCritical,
      onSelect: () => {
        setPrefs({ showCritical: !prefs.showCritical });
        api.getState().setShowCritical(!prefs.showCritical);
      },
    },
    {
      kind: 'toggle',
      id: 'deps',
      label: 'Dependencies',
      checked: prefs.showDependencies,
      onSelect: () => setPrefs({ showDependencies: !prefs.showDependencies }),
    },
    { id: 'sep', kind: 'separator' },
    { id: 'shortcuts', label: 'Keyboard shortcuts', opensDialog: true, onSelect: onShowShortcuts },
  ];

  const setLevel = (n: ShownLevel) => setPrefs({ collapsed: collapsedForLevel(tree, n) });

  return (
    <div className="tl-toolbar" role="toolbar" aria-label="Board tools" ref={measure}>
      <div className="tl-toolbar__group">
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
          aria-label={stepName('Undo', undoLabel)}
          title={`${stepName('Undo', undoLabel)} (Ctrl+Z)`}
          disabled={disabled || !canUndo}
          onClick={() => api.getState().undo()}
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
          aria-label={stepName('Redo', redoLabel)}
          title={`${stepName('Redo', redoLabel)} (Ctrl+Shift+Z)`}
          disabled={disabled || !canRedo}
          onClick={() => api.getState().redo()}
        >
          <RedoIcon />
        </button>

        <SegSwitch
          label="View"
          options={[
            { value: 'split', label: 'Split' },
            { value: 'table', label: 'Table' },
            { value: 'gantt', label: 'Gantt' },
          ]}
          value={view}
          onChange={(v) => onViewChange(v as ViewMode)}
        />

        {compact && !searchOpen ? (
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Search this board"
            title="Search this board (/)"
            disabled={disabled}
            onClick={() => {
              setSearchOpen(true);
              requestAnimationFrame(() => searchInput.current?.focus());
            }}
          >
            <SearchIcon />
          </button>
        ) : (
          <div className="tl-toolbar__search">
            <SearchField
              ref={searchInput}
              aria-label="Search this board"
              placeholder="Search this board…"
              autoComplete="off"
              spellCheck={false}
              title="Search this board (/)"
              size="sm"
              value={prefs.filter.text ?? ''}
              disabled={disabled}
              onChange={(e) => {
                const text = e.target.value;
                const next = { ...prefs.filter };
                if (text === '') delete next.text;
                else next.text = text;
                setPrefs({ filter: next });
              }}
            />
          </div>
        )}

        <ToolPopover
          label="Filters"
          trigger={
            <>
              <FilterIcon />
              Filters
            </>
          }
          active={facets > 0}
          disabled={disabled}
          width={360}
        >
          <FiltersPanel prefs={prefs} setPrefs={setPrefs} />
        </ToolPopover>
        {facets > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => setPrefs({ filter: {} })}>
            Clear filters ({facets})
          </Button>
        ) : null}

        {view !== 'gantt' ? (
          <button
            type="button"
            className="ui-btn ui-btn--secondary ui-btn--sm"
            aria-label="Columns"
            title="Choose the columns to show"
            aria-haspopup="menu"
            aria-expanded={columnsMenuOpen}
            disabled={disabled}
            onClick={(e) => onColumns(e.currentTarget)}
          >
            <ColumnsIcon />
            {compact ? null : 'Columns'}
          </button>
        ) : null}

        {prefs.sort ? (
          <>
            <span className="chip tl-sortchip">
              <span>
                Sorted by {COLUMN_BY_KEY.get(prefs.sort.column)?.label ?? prefs.sort.column}{' '}
                <span aria-hidden="true">
                  {prefs.sort.direction === 'asc' ? '\u2191' : '\u2193'}
                </span>
                <span className="tl-sr">
                  , {prefs.sort.direction === 'asc' ? 'ascending' : 'descending'}
                </span>
              </span>
              <button
                type="button"
                className="tl-sortchip__x focus-ring-inset"
                aria-label="Clear sort"
                title="Clear sort (back to board order)"
                disabled={disabled}
                onClick={() => {
                  setPrefs({ sort: null });
                  announce('Sorting off.');
                }}
              >
                <span aria-hidden="true">{'\u00d7'}</span>
              </button>
            </span>
            {prefs.sort.column !== 'num' || prefs.sort.direction !== 'asc' ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label="Sort by # (ID), ascending"
                onClick={() => {
                  setPrefs({ sort: { column: 'num', direction: 'asc' } });
                  announce('Sorted by ID, ascending.');
                }}
              >
                Sort by #
              </Button>
            ) : null}
          </>
        ) : null}

        <LevelButtons level={level} onLevel={setLevel} disabled={disabled} />

        {canEdit ? (
          <Button
            size="sm"
            onClick={onNewItem}
            disabled={disabled}
            aria-label="New item"
            title="New item"
          >
            <PlusIcon />
            {compact ? null : 'New item'}
          </Button>
        ) : null}
      </div>

      {gantt ? (
        <div className="tl-toolbar__group tl-toolbar__group--gantt">
          <span className="tl-toolbar__seam" aria-hidden="true" />
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Zoom out"
            title="Zoom out (\u2212)"
            disabled={disabled}
            onClick={() => apiRef.current?.zoomOut()}
          >
            <ZoomOutIcon />
          </button>
          <Select
            size="sm"
            ariaLabel="Scale"
            value={prefs.scale}
            options={SCALES}
            disabled={disabled}
            onChange={(v) => setPrefs({ scale: v as TimeScale })}
          />
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Zoom in"
            title="Zoom in (=)"
            disabled={disabled}
            onClick={() => apiRef.current?.zoomIn()}
          >
            <ZoomInIcon />
          </button>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => apiRef.current?.scrollToToday()}
          >
            Today
          </Button>
          <GoToDate format={dateFormat} mask={workingDays} apiRef={apiRef} today={props.today} />
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Fit"
            title="Fit the whole board"
            disabled={disabled}
            onClick={() => apiRef.current?.fit()}
          >
            <FitIcon />
          </button>
          {timeMachine.preview ? (
            <span className="tl-ghostchip" role="group" aria-label="Version ghosts">
              <span className="tl-ghostchip__glyph" aria-hidden="true" />
              <span>Ghosts: version of {timeMachine.preview.when}</span>
              <button
                type="button"
                className="tl-ghostchip__clear"
                aria-label="Clear the version ghosts"
                title="Clear the version ghosts"
                onClick={timeMachine.preview.onClear}
              >
                <CloseIcon />
              </button>
            </span>
          ) : (
            <Select
              size="sm"
              ariaLabel="Baseline"
              value={prefs.baselineId ?? NO_BASELINE}
              options={baselineOptions}
              disabled={disabled}
              onChange={pickBaseline}
            />
          )}
          {inline ? (
            <>
              {colourSelect}
              <Toggle
                label="Critical path"
                checked={prefs.showCritical}
                onChange={(on) => {
                  setPrefs({ showCritical: on });
                  api.getState().setShowCritical(on);
                }}
              />
              <Toggle
                label="Dependencies"
                checked={prefs.showDependencies}
                onChange={(on) => setPrefs({ showDependencies: on })}
              />
              {legendButton}
            </>
          ) : (
            <span ref={legendMenuHost} className="tl-viewmenu">
              <Menu
                label="View"
                triggerTitle="View"
                triggerLabel="View"
                items={[
                  ...colourMenu,
                  { id: 'sep-colour', kind: 'separator' },
                  ...viewMenu.slice(0, 2),
                  legendItem,
                  ...viewMenu.slice(2),
                ]}
              />
            </span>
          )}
          {legend}
          <PresenceChips />
        </div>
      ) : (
        <div className="tl-toolbar__group tl-toolbar__group--gantt">
          <span className="tl-toolbar__seam" aria-hidden="true" />
          {compact ? (
            <span ref={legendMenuHost} className="tl-viewmenu">
              <Menu
                label="View"
                triggerTitle="View"
                triggerLabel="View"
                items={[
                  ...colourMenu,
                  { id: 'sep-colour', kind: 'separator' },
                  legendItem,
                  ...viewMenu.slice(2),
                ]}
              />
            </span>
          ) : (
            <>
              {colourSelect}
              {legendButton}
            </>
          )}
          {legend}
          <PresenceChips />
        </div>
      )}
      <button
        type="button"
        className="ui-btn ui-btn--ghost ui-btn--sm tl-tmtoggle"
        aria-pressed={timeMachine.open}
        title="Time machine: who changed the plan, and roll it back"
        onClick={timeMachine.onToggle}
      >
        <HistoryIcon />
        Time machine
      </button>

      <BaselineSaveDialog
        open={baselineDialog === 'save'}
        defaultName={`Baseline ${formatDate(props.today, 'dMy')}`}
        onClose={() => setBaselineDialog(null)}
        onSave={(name) => {
          const result = api.getState().saveBaseline(name);
          if (result.ok) {
            setBaselineDialog(null);
            const made = api.getState().baselines.find((b) => b.name === name);
            onBaselineSaved(name, made?.id ?? null);
          }
          return result;
        }}
      />
      <ConfirmDialog
        open={baselineDialog === 'delete' && selectedBaseline !== null}
        danger
        title={`Delete the baseline \u201c${selectedBaseline?.name ?? ''}\u201d?`}
        message="The plan itself does not change."
        confirmLabel="Delete baseline"
        cancelLabel="Keep baseline"
        onCancel={() => setBaselineDialog(null)}
        onConfirm={() => {
          if (selectedBaseline) {
            api.getState().deleteBaseline(selectedBaseline.id);
            setPrefs({ baselineId: null });
            void api.getState().showBaseline(null);
          }
          setBaselineDialog(null);
        }}
      />
    </div>
  );
}
