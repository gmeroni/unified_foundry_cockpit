// POST /api/login, mounted.
//
// Same shape as app/api/state/route.ts and for the same reason: the contract
// lives in a module a test can import and call with a real `Request`, and this
// file is the mount. `server/auth/login.ts` is that contract --
// `server/auth/login.test.ts` compares a wrong-password response against an
// unconfigured-hash response field by field, which is a thing you can only do
// to a function.
//
// POST ONLY. Next answers 405 for a verb a route module does not export, which
// is the right answer here -- unlike /api/state, this endpoint has no `Allow`
// header in its contract, because there is nothing else to allow. In particular
// there is deliberately no GET: a GET whose query string carried the password
// would put it in every access log between the browser and the function.
//
// `force-dynamic` because the answer depends on a request body and mints a
// cookie. Nothing about it may ever be reused for another request.

import { handleLogin } from '../../../server/auth/login.ts';

export const dynamic = 'force-dynamic';

export const POST = (request: Request): Promise<Response> => handleLogin(request);
