// `/capacity` was Team Capacity. It is the Team page's roster view now, so the
// old address redirects to it: bookmarks, the "Open the roster" links people
// pasted into chat, and anything that still says /capacity keep working.
//
// A PAGE AND NOT A `next.config.ts` REDIRECT, because `/capacity` is still a
// protected path (server/auth/gate.ts) and this keeps it a real route: the
// request passes the same gate as every other, and only then is sent on. A
// config redirect would answer before the gate saw it. The destination is a
// guarded page, so an unauthenticated visitor is turned away there, not here.
//
// TEMPORARY (307), not permanent: a 308 is cached by browsers indefinitely, and
// the Team page's query is this app's own to change.
import { redirect } from 'next/navigation';

export default function Page(): never {
  redirect('/?view=roster');
}
