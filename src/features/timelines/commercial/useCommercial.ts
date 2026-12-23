'use client';

// The board's commercial payload. The fetch happens only for cockpit readers
// (`enabled`), so a Timelines-only reader makes no request at all. A 403 or 404
// is "this person or board has no commercial view", not an error.

import type { TlCommercial } from '@/domain/timelines';
import { useJsonResource } from '../Activity/useJsonResource';
import type { JsonResource } from '../Activity/useJsonResource';

export const commercialUrl = (boardId: string): string =>
  `/api/timelines/boards/${encodeURIComponent(boardId)}/commercial`;

export function useCommercial(boardId: string, enabled: boolean): JsonResource<TlCommercial> {
  return useJsonResource<TlCommercial>(enabled ? commercialUrl(boardId) : null);
}
