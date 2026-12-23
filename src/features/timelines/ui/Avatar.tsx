'use client';

/**
 * A person's initials in a coloured ring (design.md section 6.4). Colour is
 * decoration: the name always sits beside it, or is the accessible name when
 * only initials fit. A null person is the "Former user" dashed "?" circle.
 */

import type { CSSProperties } from 'react';
import type { TlPerson } from '@/domain/timelines';
import { initialsOf, personColor } from './avatarUtil';

export function Avatar({ person, size = 24 }: { person: TlPerson | null; size?: 20 | 24 }) {
  if (!person) {
    return (
      <span
        className={`tl-avatar tl-avatar--${size} tl-avatar--former`}
        role="img"
        aria-label="Former user"
      >
        ?
      </span>
    );
  }
  const style = { '--tl-person': personColor(person.color) } as CSSProperties;
  return (
    <span
      className={`tl-avatar tl-avatar--${size}`}
      style={style}
      role="img"
      aria-label={person.name}
    >
      {initialsOf(person.name)}
    </span>
  );
}
