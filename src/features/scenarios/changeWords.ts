// One scenario change in words, for the apply dialog.
//
// NAMES, NOT KEYS. A change is identified by `estimate:row-07@2026-09`; the
// dialog says "Platform Engineer · Sep 2026" instead, because a person asked to
// confirm a change to the live plan must be able to recognise it. Names are read
// from the scenario first, then the live plan, then the base, so a row the
// scenario removed is still named.
//
// VALUES ARE SHORT. A cell is a number of FTE; a record field is its value when
// that is a number, a word or a yes/no, and "edited" otherwise: a Work Order
// map rendered as JSON tells nobody anything, and the € effect above the list is
// what says what the change is worth.

import type { AppState } from '@/domain/types';
import { monthLabel, weekLabel } from '@/engine/time';
import { formatFte } from '@/lib/format';
import type { ItemChange, ItemKind } from './engine/diff';

export interface ChangeWords {
  /** What changed: "Platform Engineer · Sep 2026", "Description". */
  readonly what: string;
  /** The live value, in words. */
  readonly live: string;
  /** The scenario's value, in words. */
  readonly scenario: string;
}

const KIND_NOUN: Record<ItemKind, string> = {
  project: 'Project',
  row: 'Estimate row',
  estimate: 'Estimate',
  resource: 'Team member',
  allocation: 'Allocation',
  roster: 'Roster',
  sow: 'Work Order',
  skill: 'Skill',
  name: 'Project name list',
  days: 'Business days',
  rate: 'Rate',
  period: 'Planning period',
};

/** `woByQuarter` -> "Wo by quarter". Good enough for a field nobody named here. */
function fieldWords(field: string): string {
  const spaced = field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const FIELD_WORDS: Readonly<Record<string, string>> = {
  name: 'Name',
  description: 'Description',
  roleLabel: 'Role',
  skillProfileId: 'Skill',
  rateOverride: 'Rate override',
  woByQuarter: 'Work Orders by quarter',
  fundingSource: 'Funding source',
  descoped: 'Descoped',
  archived: 'Archived',
  clientEstimate: 'Client estimate',
  overrideValue: 'Contract value override',
  area: 'Area',
  order: 'Position',
};

function valueWords(kind: ItemKind, value: unknown, present: boolean): string {
  if (kind === 'estimate' || kind === 'allocation') {
    return value === undefined ? '0 FTE' : `${formatFte(value as number)} FTE`;
  }
  if (kind === 'roster') return value === undefined ? 'not on the roster' : 'on the roster';
  if (value === undefined || value === null) return present ? 'none' : 'absent';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 57)}…` : value;
  return 'edited';
}

interface Names {
  project: Map<string, string>;
  row: Map<string, { project: string; label: string }>;
  resource: Map<string, string>;
  skill: Map<string, string>;
}

/** Name lookups over the three plans, scenario first. Build once per dialog. */
export function nameIndex(scenario: AppState, live: AppState, base: AppState): Names {
  const names: Names = {
    project: new Map(),
    row: new Map(),
    resource: new Map(),
    skill: new Map(),
  };
  for (const s of [base, live, scenario]) {
    for (const k of s.skillProfiles) names.skill.set(k.id, k.name);
    for (const p of s.projects) names.project.set(p.id, p.name);
    for (const r of s.resources) names.resource.set(r.id, r.name);
  }
  for (const s of [base, live, scenario]) {
    for (const r of s.estimateRows) {
      names.row.set(r.id, {
        project: names.project.get(r.projectId) ?? r.projectId,
        label: r.roleLabel || names.skill.get(r.skillProfileId) || r.id,
      });
    }
  }
  return names;
}

/** "2026-09" -> "Sep 2026"; a week key stays as it is. */
function when(key: string): string {
  return /^\d{4}-\d{2}$/.test(key) ? monthLabel(key) : key;
}

/** "2026-07-W2" -> "Jul 26 W2". */
function weekWords(key: string): string {
  return /^\d{4}-\d{2}-W\d$/.test(key) ? `${monthLabel(key.slice(0, 7))} ${weekLabel(key)}` : key;
}

function itemWords(c: ItemChange, n: Names): string {
  const at = c.key.indexOf('@');
  const head = at < 0 ? c.key : c.key.slice(0, at);
  const tail = at < 0 ? '' : c.key.slice(at + 1);
  switch (c.kind) {
    case 'project':
      return n.project.get(c.key) ?? c.key;
    case 'row':
      return `${KIND_NOUN.row} ${n.row.get(c.key)?.label ?? c.key}`;
    case 'estimate':
      return `${n.row.get(head)?.label ?? head} · ${when(tail)}`;
    case 'allocation':
      return `${n.resource.get(head) ?? head} · ${weekWords(tail)}`;
    case 'roster':
      return `${n.resource.get(head) ?? head} · ${tail}`;
    case 'resource':
      return n.resource.get(c.key) ?? c.key;
    case 'skill':
      return `${KIND_NOUN.skill} ${n.skill.get(c.key) ?? c.key}`;
    case 'days':
      return `${KIND_NOUN.days} · ${when(c.key)}`;
    case 'period':
      return KIND_NOUN.period;
    default:
      return `${KIND_NOUN[c.kind]} ${c.key}`;
  }
}

export function changeWords(c: ItemChange, n: Names): ChangeWords {
  const item = itemWords(c, n);
  const what = c.field === null ? item : `${item} · ${FIELD_WORDS[c.field] ?? fieldWords(c.field)}`;
  // A whole record on one side and nothing on the other is an addition or a removal.
  if (
    c.field === null &&
    (c.kind === 'project' ||
      c.kind === 'row' ||
      c.kind === 'resource' ||
      c.kind === 'sow' ||
      c.kind === 'skill' ||
      c.kind === 'name')
  ) {
    return {
      what,
      live: c.live === undefined ? 'absent' : 'present',
      scenario: c.scenario === undefined ? 'removed' : c.live === undefined ? 'added' : 'edited',
    };
  }
  return {
    what,
    live: valueWords(c.kind, c.live, c.field !== null),
    scenario: valueWords(c.kind, c.scenario, c.field !== null),
  };
}
