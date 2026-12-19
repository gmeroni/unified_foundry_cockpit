// The request-scoped access decision for the Timelines pages.
//
// ITS OWN FILE BECAUSE server/auth/guard.ts IS THE COCKPIT'S. That file wires
// the pure decisions to the process-wide store; this one adds the Timelines
// label to it without touching it. The label matters: `makeCachedPageAccess`
// logs `where` against a refusal's cause, and a Timelines refusal should say
// so rather than borrow the cockpit's name.
//
// ONE DECISION PER REQUEST, via React's `cache()` inside makeCachedPageAccess,
// exactly like `cockpitPageAccess`. It is NOT a level cache: the module level
// is read from the grant table by moduleLevelOf on every call site that asks,
// so revoking a grant bites on the next request.

import { makeCachedPageAccess } from './access.ts';
import { openStore } from './guard.ts';

export const timelinesPageAccess = makeCachedPageAccess(openStore, 'timelines page');
