// The gate, mounted.
//
// Three lines over server/auth/gate.ts, for the reason app/api/state/route.ts is
// four lines over db/api.ts: a file convention is not a testable unit. Next
// discovers THIS file by its name and runs it on every request; nothing can
// import it and call it, so nothing about the decision it carries could be
// pinned by a test. `gate` can be, and `server/auth/gate.test.ts` is where the
// allowlist, the refusals, the CSP and the fail-closed behaviour are held still.
//
// `proxy.ts` AND NOT `middleware.ts`. Next 16 deprecated the `middleware` file
// convention and renamed it to `proxy` -- node_modules/next/dist/docs/01-app/
// 03-api-reference/03-file-conventions/middleware.md is now four lines pointing
// at proxy.md, and `PROXY_FILENAME` in next/dist/lib/constants.js is what the
// build actually looks for. `middleware.ts` still runs at 16.3.4; the reason not
// to use it is the failure mode of a convention Next eventually stops reading,
// which for this file is a deployment with NO GATE and no error.
//
// NO `config` EXPORT, SO NO `matcher`. That is the design, not an omission --
// `gate`'s header carries the argument: a matcher is a list of paths that are
// NOT gated, so every matcher is one regexp typo away from exempting a prefix
// silently. Without one, Next runs this on every request including static
// assets, and the allowlist is a pure function with a test per entry.
//
// NAMED `proxy` rather than default-exported. Both are supported; the name is
// what makes a grep for "what runs before every request in this app" find it.
//
// A declared function rather than `export { gate as proxy }`, so the signature
// Next calls this with is written down in the file Next reads -- and so the
// build's static analysis of this module has a function declaration to find
// rather than a re-export to follow.

// ASYNC SINCE PHASE 6, and the signature is the only thing that changed here.
// Verifying an Auth0 session means decrypting a JWE, which is a promise, so
// `gate` returns one and this returns it unawaited -- Next accepts a proxy that
// returns `Promise<NextResponse>`. Awaiting it here would add a frame and
// change nothing.

import type { NextRequest, NextResponse } from 'next/server';
import { gate } from './server/auth/gate.ts';

export function proxy(request: NextRequest): Promise<NextResponse> {
  return gate(request);
}
