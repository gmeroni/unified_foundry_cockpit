// The `AUTH0_SECRET` values this public repository publishes, in one place.
//
// The unit fixture (./fixture.ts) and the e2e server (e2e/auth.ts) each need a
// fixed cookie-encryption secret, and both are in git for anyone to read. A
// deployment configured with either is a deployment whose session cookies
// anybody can mint -- with any `sub` and any passkey claim. So
// ./auth0.ts's `readAuth0Config` refuses them for any origin somebody else
// could reach, and the constants live HERE, not in the test files, so the
// refusal and the tests read the same value: change one and the other moves.
//
// PRODUCTION CODE IMPORTS THIS FILE and must keep doing so cheaply: nothing
// here may import a test helper (./fixture.ts pulls in the SDK's testing
// entry point, which has no business in a server bundle).

/** The unit-test fixture's secret. 48 characters, over `MIN_SECRET_LENGTH`. */
export const FIXTURE_AUTH0_SECRET = 'unit-test-auth0-cookie-secret-48-characters-ok!!';

/** The disposable e2e server's secret. See e2e/auth.ts. */
export const E2E_AUTH0_SECRET = 'e2e-only-auth0-cookie-secret-for-127.0.0.1-server-ok';

/** Every published value. `readAuth0Config` refuses each outside a local origin. */
export const PUBLISHED_AUTH0_SECRETS: readonly string[] = [FIXTURE_AUTH0_SECRET, E2E_AUTH0_SECRET];
