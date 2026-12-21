// Where a person lands after signing in: the one rule for a `returnTo` value.
//
// PURE, AND IN ITS OWN FILE, because two callers need it and neither should
// import the other. ./gate.ts applies it to the path it is about to remember, and
// app/sign-in/page.tsx applies it to the `returnTo` a visitor's URL carries
// before writing it into the two door links. The page's input is attacker
// controlled (anyone can send a link to `/sign-in?returnTo=//evil.example`), so
// the page cannot trust that the gate wrote it. The SDK re-validates against
// `appBaseUrl` with its own `toSafeRedirect` as a third layer; this one exists so
// the bad value never reaches a link in the first place.

import { SIGN_IN_PATH } from './auth0.ts';

/** The fallback, and the default: the home page. */
const HOME = '/';

/** Anything below 0x20, and DEL. A control character in a Location header is a header-splitting primitive; in a path it is never intended. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * `raw` if it is a same-origin path this app may send a browser to after sign-in,
 * otherwise `/`.
 *
 * WHAT IS REFUSED, each for a reason:
 *   * anything not starting with `/` -- `https://x`, `javascript:`, `x.test`: not
 *     a path on this origin.
 *   * `//host` and `/\host` -- browsers read a leading `//`, and `/\` (a backslash
 *     is a slash to the URL parser), as a scheme-relative URL: another origin.
 *   * any backslash or control character anywhere, for the same parser quirk.
 *   * `/auth/...` -- the sign-in round trip is not a destination, and returning
 *     to `/auth/login` or `/auth/logout` after signing in would start another
 *     one (a sign-out, in the second case).
 *   * `/sign-in`, with or without a query -- the page that issued the value; a
 *     return to it is a loop with a signed-in person staring at a sign-in page.
 *
 * A QUERY STRING AND A FRAGMENT ARE KEPT. Both are inert on a path that passed
 * the checks above. The loop checks compare the path part only, so
 * `/sign-in?returnTo=/` is refused as firmly as `/sign-in`.
 */
export function safeReturnTo(raw: string | null | undefined): string {
  if (typeof raw !== 'string' || raw === '') return HOME;
  if (!raw.startsWith('/') || raw.startsWith('//')) return HOME;
  if (raw.includes('\\') || CONTROL.test(raw)) return HOME;
  const path = raw.split(/[?#]/, 1)[0] ?? raw;
  if (path === SIGN_IN_PATH || path === `${SIGN_IN_PATH}/`) return HOME;
  if (path.startsWith('/auth/') || path === '/auth') return HOME;
  return raw;
}
