'use client';

/**
 * A board's UF Key Contacts as a row of avatars (RQ-0018): Home's "Key contacts"
 * column and a Portfolio board line. One avatar per filled role, in role order
 * (Functional, Backend, Frontend); each names its role and person in a native
 * tooltip and in its accessible name, e.g. "Backend: Person B". A role whose
 * person is gone from the people list shows the "Former user" circle.
 */

import type { TlPerson } from '@/domain/timelines';
import { Avatar } from './Avatar';

export interface KeyContact {
  label: string;
  person: TlPerson | null;
}

export function KeyContactAvatars({ contacts }: { contacts: readonly KeyContact[] }) {
  return (
    <span className="tl-contacts">
      {contacts.map((c) => {
        const text = `${c.label}: ${c.person ? c.person.name : 'Former user'}`;
        return (
          <span
            key={c.label}
            className="tl-contacts__one"
            role="img"
            aria-label={text}
            title={text}
          >
            <Avatar person={c.person} size={20} />
          </span>
        );
      })}
    </span>
  );
}
