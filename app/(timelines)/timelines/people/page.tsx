// `/timelines/people` was the people page. It is Project Planning's settings page
// now, /timelines/settings, so the old address redirects to it: bookmarks and the
// links people pasted into chat keep working.
//
// A PAGE AND NOT A `next.config.ts` REDIRECT, for app/capacity/page.tsx's reason:
// the request passes the same gate as every other route and only then is sent on.
// The destination checks access for itself (refuseUnless, then writers only), so
// nothing is checked here.
//
// TEMPORARY (307), NOT PERMANENT. A browser caches a 308 for good, so the address
// could never be given back to a page of its own; a 307 costs one round trip.

import { redirect } from 'next/navigation';
import { PROJECT_PLANNING_SETTINGS } from '@/components/topnav/workspaces';

export default function TimelinesPeople(): never {
  redirect(PROJECT_PLANNING_SETTINGS);
}
