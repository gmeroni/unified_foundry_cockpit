'use client';

// The People page's work-email column: one GET of the map, and one PUT per
// edited cell. Apart from the workspace store on purpose -- the store's people
// come from the feed every Project Planning viewer receives, and an address
// must never join it (db/migrations/0013_person_email.sql).
//
// ONLY FETCHED WHEN ASKED FOR, BY SOMEONE WHO MAY SEE IT. `enabled` is "the
// Work emails view is open", which only Planning settings edit can open; until
// then the hook makes no request, so a viewer's browser never calls the
// endpoint (not even for a 403) and an editor's only does on that view.
//
// SHOWN AT ONCE, PUT BACK ON REFUSAL. A valid address replaces the cell
// straight away and the PUT follows; if the server refuses, the cell goes back
// to what the server last said and the page shows the server's sentence. An
// invalid address never leaves the browser: `commit` answers with the message
// and the cell reverts, the same as an empty name does.

import { useCallback, useState } from 'react';
import {
  normaliseEmail,
  type PersonEmailPut,
  type PersonEmailsResponse,
} from '@/domain/personEmail';
import { messageOf } from '@/features/timelines/state/api';
import { useJsonResource, type ResourceStatus } from '../activity/useJsonResource';

export const PERSON_EMAILS_URL = '/api/timelines/people/emails';

export const INVALID_EMAIL =
  'That is not one work email address (name@company.com). Nothing was saved.';

export interface PersonEmailsState {
  status: ResourceStatus;
  /** The failure sentence when the map did not load. */
  failure: string | null;
  /** The address shown for a person, '' when none. */
  emailOf(personId: string): string;
  /**
   * Set (or, with '', clear) one person's address. Answers synchronously:
   * `null` when accepted (the PUT is on its way), or the sentence to show.
   * `onRefused` gets the server's sentence if the PUT later fails.
   */
  commit(personId: string, raw: string, onRefused: (message: string) => void): string | null;
}

async function putEmail(body: PersonEmailPut): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(PERSON_EMAILS_URL, {
      method: 'PUT',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return 'The change did not reach the server. Nothing was saved; try again.';
  }
  return response.ok ? null : messageOf(response);
}

export function usePersonEmails(enabled: boolean): PersonEmailsState {
  const resource = useJsonResource<PersonEmailsResponse>(enabled ? PERSON_EMAILS_URL : null);
  // Edits not yet confirmed by a reload: personId -> address ('' = cleared).
  const [pending, setPending] = useState<Record<string, string>>({});
  const { reload } = resource;
  const stored = resource.data?.emails;

  const emailOf = useCallback(
    (personId: string) => pending[personId] ?? stored?.[personId] ?? '',
    [pending, stored],
  );

  const commit = useCallback(
    (personId: string, raw: string, onRefused: (message: string) => void): string | null => {
      const trimmed = raw.trim();
      const email = trimmed === '' ? null : normaliseEmail(trimmed);
      if (trimmed !== '' && email === null) return INVALID_EMAIL;
      setPending((p) => ({ ...p, [personId]: email ?? '' }));
      void putEmail({ personId, email }).then((refused) => {
        if (refused === null) return;
        setPending((p) => {
          const next = { ...p };
          delete next[personId];
          return next;
        });
        onRefused(refused);
        reload();
      });
      return null;
    },
    [reload],
  );

  return {
    status: resource.status,
    failure: resource.failure?.message ?? null,
    emailOf,
    commit,
  };
}
