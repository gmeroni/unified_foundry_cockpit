// The token that stands in for a failure message we refuse to send.
//
// ONE FUNCTION, BECAUSE THE POLICY HAS TWO ENFORCEMENT POINTS AND THEY MUST NOT
// DRIFT. server/state.ts redacts a boot failure into a page body and db/api.ts
// redacts one into an HTTP body, for the same reason in both places: a driver's
// message names what it could not reach -- a Neon endpoint hostname, a role, a
// local path -- and both of those surfaces are things that get screenshotted or
// pasted into a ticket. Phase 3 puts auth in front of the deployment; preview
// deployments happen before Phase 3.
//
// The reference is the other half of that trade. The real error goes to the
// SERVER log keyed by this string, so the person who can fix it has strictly more
// than the person reporting it, and the two halves can be joined by grep. That
// only works if both enforcement points mint the same shape -- which is why this
// is a function in the lower layer rather than the same expression copied into
// two files.
//
// NOT AN IDENTIFIER, AND DELIBERATELY NOT UNIQUE. `Date.now()` in base 36 is
// eight characters a human can read down a phone line, and two failures in the
// same millisecond collide. That is fine: the log line it keys carries the
// method, the path and the stack, so a collision costs a reader one extra line of
// context and never a wrong answer. A UUID would be unique, unreadable, and
// nobody would quote it correctly.
//
// ITS OWN MODULE, and the honest case for that is cohesion rather than
// necessity. `db/store.ts` is already in both consumers' import graphs and would
// have needed no new file -- but minting an opaque token to key a redacted
// failure to a log line has nothing to do with the store, and burying it there
// would leave the policy findable only by someone who already knew where to
// look. db/ rather than server/ because the layering runs that way: db/api.ts
// must not import from server/, and db/ stays framework-agnostic enough to run
// under bare `node file.ts`.

/** A short, readable token to key a redacted failure to its server log line. */
export function failureReference(): string {
  return Date.now().toString(36).toUpperCase();
}
