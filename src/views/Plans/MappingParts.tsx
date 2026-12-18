'use client';

// The Mapping view's small parts: a tag row, a name node, the legend. Each is a
// pure function of its props; every decision (what a tag is, what it counts
// under) was made in mappingModel.ts, and every piece of state (hover, drag,
// what is pending) lives in MappingView.tsx.
//
// A TAG ROW IS ONE GRID: handle, name, stories, SP, action. The handle says what
// the row is, never colour alone:
//   lock   a name tag. Locked: a rule never beats it. No controls.
//   grip   a tag an editor can move (open, ride, rule, stale). Drag it.
//   none   a prefix tag (it follows the name) and every row for a viewer.
// The tag's NAME is a button only for an editor on a connectable tag: it is the
// keyboard path's tab stop (Enter or "c" opens "Connect to...", Up and Down move
// between rows). Everywhere else it is text, so a viewer tabs through nothing.
//
// A NAME NODE is the left end of a band and a drop target. It carries
// `data-node` (the id the lines are measured against) and, for the ones a tag
// may be dropped on, `data-drop`. Names expand to their quotations; "Not project
// work" and the stale "Check" node do not expand.

/* eslint-disable jsx-a11y/no-redundant-roles --
   list-style: none drops list semantics in Safari; role="list" restores them. */

import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { ChevronIcon, GripIcon } from '@/components/ui';
import { formatMD } from '@/lib/format';
import {
  ASIDE_NODE,
  NOT_PROJECT_WORK,
  formatSp,
  kindWords,
  nameNodeId,
  type CheckBand,
  type MapTag,
  type NameBand,
} from './mappingModel';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <rect x="2.75" y="6.25" width="8.5" height="6" rx="1.5" />
        <path d="M4.75 6.25V4.5a2.25 2.25 0 0 1 4.5 0v1.75" />
      </g>
    </svg>
  );
}

export type RowGroup = 'open' | 'by' | 'ride';

export interface TagRowProps {
  tag: MapTag;
  group: RowGroup;
  canEdit: boolean;
  /** The name it counts under (or it, hovered) is the one being read. */
  related: boolean;
  /** The row a confirm bar is open for. */
  pending: boolean;
  /** The row being dragged. */
  dragging: boolean;
  onConnect: (tag: MapTag, anchor: HTMLElement) => void;
  onUnlink: (tag: MapTag) => void;
  onPointerDown: (e: PointerEvent<HTMLElement>, tag: MapTag) => void;
}

export function TagRow({
  tag,
  group,
  canEdit,
  related,
  pending,
  dragging,
  onConnect,
  onUnlink,
  onPointerDown,
}: TagRowProps) {
  const editable = canEdit && tag.connectable;
  const label = `${tag.tag}, ${kindWords(tag)}, ${plural(tag.stories, 'story', 'stories')}, ${formatSp(tag.sp)} SP`;
  const cls = [
    'mp-tg',
    group === 'open' ? 'mp-tg--todo' : '',
    group === 'ride' ? 'mp-tg--ride' : '',
    related ? 'is-rel' : '',
    pending ? 'is-pend' : '',
    dragging ? 'is-drag' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const all = [
        ...(e.currentTarget.closest('[data-map]')?.querySelectorAll<HTMLElement>('[data-main]') ??
          []),
      ];
      const next = all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        e.preventDefault();
        next.focus();
      }
    } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onConnect(tag, e.currentTarget);
    }
  };

  const chip = tag.kind === 'stale' ? <span className="mp-chk">Check</span> : null;

  return (
    <li>
      <div
        className={cls}
        data-tagrow={tag.key}
        data-kind={tag.kind}
        data-drag={editable ? '' : undefined}
        onPointerDown={editable ? (e) => onPointerDown(e, tag) : undefined}
      >
        <span
          className="mp-tg__i"
          title={
            tag.kind === 'name'
              ? 'Named like the project. Locked: a rule never beats a name tag.'
              : undefined
          }
        >
          {tag.kind === 'name' ? (
            <>
              <LockIcon />
              <span className="mp-sr">Locked</span>
            </>
          ) : editable ? (
            <GripIcon size={14} />
          ) : null}
        </span>
        {editable ? (
          <button
            type="button"
            className="mp-tg__n"
            data-main=""
            aria-label={label}
            onClick={(e) => onConnect(tag, e.currentTarget)}
            onKeyDown={onKey}
          >
            {tag.tag}
            {chip}
          </button>
        ) : (
          <span className="mp-tg__n">
            {tag.tag}
            {chip}
            <span className="mp-sr">, {kindWords(tag)}</span>
          </span>
        )}
        <span className="mp-tg__v num">{tag.stories}</span>
        <span className="mp-tg__v num">{formatSp(tag.sp)}</span>
        <span className="mp-tg__a">
          {editable && (tag.kind === 'open' || tag.kind === 'ride') ? (
            <button
              type="button"
              className="mp-mb mp-mb--c"
              aria-label={`Connect ${tag.tag} to a project name`}
              onClick={(e) => onConnect(tag, e.currentTarget)}
            >
              Connect…
            </button>
          ) : editable ? (
            <button
              type="button"
              className="mp-mb"
              aria-label={`Unlink the rule for ${tag.tag}`}
              onClick={() => onUnlink(tag)}
            >
              Unlink
            </button>
          ) : null}
        </span>
      </div>
    </li>
  );
}

export function TagList({ children }: { children: ReactNode }) {
  // list-style: none drops list semantics in Safari; the role restores them.
  return (
    <ul className="mp-tgs" role="list">
      {children}
    </ul>
  );
}

export interface NodeProps {
  related: boolean;
  /** A drag is in progress: this node can take the drop. */
  target: boolean;
  /** The drag is over this node. */
  over: boolean;
  /** The confirm bar is open for this node. */
  pending: boolean;
}

const nodeCls = (base: string, p: NodeProps): string =>
  [
    base,
    p.related ? 'is-rel' : '',
    p.target ? 'is-target' : '',
    p.over ? 'is-over' : '',
    p.pending ? 'is-pend' : '',
  ]
    .filter(Boolean)
    .join(' ');

export function NameNode({
  band,
  open,
  onToggle,
  ...state
}: NodeProps & { band: NameBand; open: boolean; onToggle: (key: string) => void }) {
  const id = `mp-q-${band.key.replace(/\W+/g, '-')}`;
  const quoted =
    band.quotations.length === 0
      ? 'no quotations'
      : `${plural(band.quotations.length, 'quotation')} · ${formatMD(band.quotedMD)}`;
  return (
    <div
      className={nodeCls('mp-nm', state)}
      data-node={nameNodeId(band.key)}
      data-drop={nameNodeId(band.key)}
    >
      <button
        type="button"
        className="mp-nm__h"
        data-node-head=""
        aria-expanded={open}
        aria-controls={id}
        onClick={() => onToggle(band.key)}
      >
        <span className="mp-nm__c">
          <ChevronIcon dir="right" size={16} />
        </span>
        <span className="mp-nm__n">{band.name}</span>
        <span className="mp-nm__s num">
          {quoted}
          {band.idle ? <i> · no DevOps work</i> : null}
        </span>
      </button>
      <ul className="mp-nm__q" id={id} hidden={!open}>
        {band.quotations.map((q) => (
          <li key={q.id}>
            <span>{q.months}</span>
            <span>{q.wo}</span>
            <span className="num">{formatMD(q.md)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AsideNode(props: NodeProps) {
  return (
    <div
      className={nodeCls('mp-nm mp-nm--npw', props)}
      data-node={ASIDE_NODE}
      data-drop={ASIDE_NODE}
    >
      <div className="mp-nm__h" data-node-head="">
        <span className="mp-nm__n">{NOT_PROJECT_WORK}</span>
        <span className="mp-nm__s">counted nowhere, on purpose</span>
      </div>
    </div>
  );
}

export function CheckNode({ band, related }: { band: CheckBand; related: boolean }) {
  return (
    <div className={`mp-nm mp-nm--stale${related ? ' is-rel' : ''}`} data-node={band.node}>
      <div className="mp-nm__h" data-node-head="">
        <span className="mp-chk">Check</span>
        <span className="mp-nm__n">{band.name}</span>
        <span className="mp-nm__s">No project has this name</span>
      </div>
    </div>
  );
}

function Swatch({ cls }: { cls: string }) {
  return (
    <svg viewBox="0 0 34 12" aria-hidden="true" focusable="false" className="mp-leg__sw">
      <path d="M1 6H33" className={`mp-ln ${cls}`} />
    </svg>
  );
}

/** The four line kinds, drawn the way the map draws them. */
export function Legend() {
  return (
    <div className="mp-leg">
      <span className="mp-leg__i">
        <Swatch cls="mp-ln--name" />
        Name tag, locked
      </span>
      <span className="mp-leg__i">
        <Swatch cls="mp-ln--prefix" />
        Prefix of a name
      </span>
      <span className="mp-leg__i">
        <Swatch cls="mp-ln--rule" />
        Your rule
      </span>
      <span className="mp-leg__i">
        <Swatch cls="mp-ln--stale" />
        Check: the name is gone
      </span>
      <span className="mp-leg__n">
        A tag counts under one name. Its stories and story points (SP) are at the tag.
      </span>
    </div>
  );
}
