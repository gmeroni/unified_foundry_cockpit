'use client';

// The day-grouped list of activity lines, shared by the activity page and the
// item drawer's Activity tab. One <ol> per day under an h2 (design §3.5);
// from-values in <del> (muted, struck), to-values in <ins> (not underlined).

import type { ReactNode } from 'react';
import { dayHeading, groupByDay, timeOf } from './activityModel';
import type { ActivityLine } from './activityModel';

export interface ActivityListProps {
  lines: readonly ActivityLine[];
  timeZone: string;
  /** Href for a row's name; null renders the name as text (the drawer's own row). */
  rowHref?: ((rowId: string) => string | null) | null;
  /** Heading level for the day headings. */
  headingLevel?: 2 | 3;
}

function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
  ).toUpperCase();
}

function RowName({ line, href }: { line: ActivityLine; href: string | null }): ReactNode {
  const label =
    line.num === null ? (line.rowName ?? 'a row') : `#${line.num} ${line.rowName ?? ''}`.trim();
  return href ? (
    <a className="tl-act__row" href={href}>
      {label}
    </a>
  ) : (
    <span className="tl-act__row">{label}</span>
  );
}

function Sentence({ line, href }: { line: ActivityLine; href: string | null }): ReactNode {
  const actor = <strong className="tl-act__actor">{line.actor}</strong>;
  const row = <RowName line={line} href={href} />;
  switch (line.kind) {
    case 'field':
      return (
        <>
          {actor} changed {line.fieldLabel} on {row} from <del>{line.from}</del> to{' '}
          <ins>{line.to}</ins>
        </>
      );
    case 'added':
      return (
        <>
          {actor} added {row}
        </>
      );
    case 'deleted':
      return (
        <>
          {actor} deleted {row}
        </>
      );
    case 'restored':
      return (
        <>
          {actor} restored {row}
        </>
      );
    case 'moved':
      return (
        <>
          {actor} moved {row}
          {line.parentName === null ? null : <> into {line.parentName}</>}
        </>
      );
    case 'shifted':
      return (
        <>
          {actor} shifted {line.count} rows by {line.days} working{' '}
          {Math.abs(line.days) === 1 ? 'day' : 'days'}
        </>
      );
    case 'bulk':
      return (
        <>
          {actor} changed {line.count} rows
        </>
      );
    case 'restoredBoard':
      return (
        <>
          {actor} restored the board to {line.text || 'an earlier version'}
        </>
      );
    case 'other':
      return (
        <>
          {actor} {line.text}
        </>
      );
  }
}

export function ActivityList({
  lines,
  timeZone,
  rowHref = null,
  headingLevel = 2,
}: ActivityListProps) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="tl-act">
      {groupByDay(lines, timeZone).map((g) => (
        <section key={g.day} className="tl-act__day" aria-labelledby={`tl-act-${g.day}`}>
          <H className="tl-act__heading" id={`tl-act-${g.day}`}>
            {dayHeading(g.day)}
          </H>
          <ol className="tl-act__list">
            {g.lines.map((l) => (
              <li key={l.key} className="tl-act__item">
                <time className="tl-act__time" dateTime={l.at}>
                  {timeOf(l.at, timeZone)}
                </time>
                <span className="tl-act__avatar" aria-hidden="true">
                  {initials(l.actor)}
                </span>
                <span className="tl-act__text">
                  <Sentence line={l} href={l.rowId && rowHref ? rowHref(l.rowId) : null} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
