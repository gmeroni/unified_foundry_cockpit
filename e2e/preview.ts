// The deployed preview as a test target: where it is, how a robot gets past
// Vercel's front door, and how the two credentials that takes are kept out of
// every artefact this run can produce.
//
// IMPORTED BY `playwright.preview.config.ts` ONLY. No spec imports this file and
// none should: it reads process.env and throws when the environment is wrong,
// and a local `npm run test:e2e` must not be able to trip over that. The specs
// import e2e/tags.ts, which knows nothing about any environment.
//
// ---------------------------------------------------------------------------
// THE OBSTACLE
// ---------------------------------------------------------------------------
//
// The preview URL sits behind VERCEL AUTHENTICATION, which is not the app's own
// gate -- it is Vercel's, in front of the deployment, and it answers EVERY
// request with a 302 to vercel.com/sso-api. Static chunks, `/api/state`, the
// login page: all of them. A Playwright run against it without a bypass does not
// test the app at all; it tests that Vercel redirects, nineteen times.
//
// Vercel's answer is PROTECTION BYPASS FOR AUTOMATION: a project-level secret,
// sent as the `x-vercel-protection-bypass` header, which skips Deployment
// Protection for that request. Vercel exposes it to the deployment as the
// `VERCEL_AUTOMATION_BYPASS_SECRET` system environment variable, and that is the
// name this file reads so the CI secret and the Vercel setting are spelled the
// same everywhere.
//
// WHAT IT DELIBERATELY DOES NOT USE:
//
//   * THE QUERY PARAMETER. Vercel accepts `?x-vercel-protection-bypass=<secret>`
//     for callers that cannot set headers (Slack, Stripe webhooks). A test runner
//     can set headers, and a secret in a URL is a secret in every place a URL
//     goes: Playwright's `list` reporter prints the failing request's URL, a
//     `page.goto` error names the URL, the browser puts it in `document.referrer`
//     and in its own history. The header appears in none of those.
//   * `x-vercel-set-bypass-cookie: true`. Vercel's own Playwright example sets
//     it, and for a browser-only run it is reasonable -- it trades the header for
//     a cookie so follow-up requests carry the bypass on their own. Here it buys
//     nothing and costs something: `extraHTTPHeaders` below is a CONTEXT-level
//     option, so every request the browser makes already carries the header,
//     including subresources. What the cookie would add is a REDIRECT on the
//     first request and a bypass credential in the browser's cookie jar, which
//     is one `storageState` call away from a file -- and a credential in a file
//     is a credential in an uploaded artefact the day somebody adds an upload
//     step. Nothing writes a jar in this config today; that is a fact about the
//     current projects, not a property of the cookie.
//
// ---------------------------------------------------------------------------
// KEEPING THE SECRET OUT OF THE LOGS AND OUT OF THE ARTEFACTS
// ---------------------------------------------------------------------------
//
// THERE IS ONE CREDENTIAL NOW, AND THAT IS THE PHASE 6 CHANGE HERE. There used
// to be two: the Vercel bypass, and `COCKPIT_PREVIEW_PASSWORD` -- the plaintext
// behind the app's own shared-password gate, which this file called "a heavier
// thing to hand a CI runner than the first one". That gate is gone. Auth0 owns
// identity and this deployment accepts only passkeys, so there is no string a
// runner can hold that signs it in, and `playwright.preview.config.ts` no
// longer declares a signed-in project at all. Its header works through the
// alternatives and why none of them is taken.
//
// SO THE REMAINING CREDENTIAL IS `VERCEL_AUTOMATION_BYPASS_SECRET`, which gets
// past VERCEL's protection and nothing else -- it does not authenticate anybody
// to this app. Every request the remote run makes is a request from a stranger.
//
// It is never printed. The mechanisms, in order of how much they are trusted:
//
//   1. THE VALUE IS NEVER INTERPOLATED INTO A STRING BY THIS CODEBASE. The
//      errors below name the VARIABLE, never the value -- `assertPresent` takes
//      names and reads the environment itself, so there is no call site holding
//      a value that could be put in a message by mistake.
//   2. TRACE, VIDEO, SCREENSHOT AND HAR ARE OFF, and `refuseLeakyFlags` below
//      makes `--trace` and `--ui` hard errors rather than overrides. A Playwright
//      trace records request headers verbatim; a `--trace on` typed at a prompt
//      to debug a red run is exactly how the bypass secret would end up in a zip
//      attached to a CI run.
//
//      THOSE FOUR SWITCHES ARE NOT THE WHOLE LIST OF WHAT REACHES DISK, and this
//      comment used to imply they were. Playwright writes `error-context.md` --
//      an ARIA snapshot of the whole page -- beside every failing test, from
//      `didFinishTest`, with no option to turn it off. It holds no credential,
//      but on the deployment it holds the client's projects and people, which is
//      the other thing this file is about. e2e/preview-artefacts.ts is what
//      removes it; the switches above cannot.
//
//      IT HOLDS LESS THAN IT DID, NOW THAT NOTHING SIGNS IN -- a signed-out page
//      is a redirect, not a dataset. The scrubber stays anyway: "the run cannot
//      reach the data" is a property of the config, and the config is a file
//      somebody will edit.
//   3. HTTPS IS REQUIRED, checked below. The bypass secret crosses this
//      connection on every request.
//   4. GitHub Actions masks registered secrets in log output. Last, not first:
//      masking is a net under the three above, not a substitute for them, and it
//      does nothing about a file written to disk.

/** The variable names, in one place: the errors below quote these, never values. */
const URL_VAR = 'COCKPIT_PREVIEW_URL';
const BYPASS_VAR = 'VERCEL_AUTOMATION_BYPASS_SECRET';

/** Everything `playwright.preview.config.ts` needs to reach the deployment. */
export interface PreviewTarget {
  /** Origin only — validated to carry no path, query, fragment or userinfo. */
  readonly baseURL: string;
  /** The Vercel bypass, as a context-level header on every request. */
  readonly extraHTTPHeaders: Record<string, string>;
}

/**
 * Read the two variables, or fail with a message that names the missing ones.
 *
 * TWO, NOT THREE. `COCKPIT_PREVIEW_PASSWORD` was the third until Phase 6 and
 * there is nothing to replace it with; see the header.
 *
 * FAILS AT CONFIG LOAD, which is the point: Playwright evaluates the config
 * before it starts a browser, so a half-configured run dies in under a second
 * with a list of what to set, rather than after ninety seconds of a browser
 * discovering that vercel.com/sso-api is not this app.
 */
export function previewTarget(): PreviewTarget {
  assertPresent(URL_VAR, BYPASS_VAR);
  return {
    baseURL: validatedOrigin(process.env[URL_VAR] as string),
    // The one header, on every request the browser and the API contexts make.
    extraHTTPHeaders: { 'x-vercel-protection-bypass': process.env[BYPASS_VAR] as string },
  };
}

/**
 * Refuse every command-line flag that has not been vetted against this file's
 * guarantees. An ALLOWLIST, and the shape is the point.
 *
 * A CONFIG OPTION IS NOT A GUARANTEE WHEN THE CLI CAN OVERRIDE IT. Three whole
 * families of flag defeat something here:
 *
 *   * TRACING. `--trace on` beats `use.trace`, and a trace holds every request
 *     header -- including the bypass secret -- in a zip that is then,
 *     characteristically, attached to the CI run so somebody can look at it.
 *     `--ui` is the same leak by another route (UI mode forces tracing to drive
 *     its timeline, whatever `use.trace` says) and so are `--ui-host` and
 *     `--ui-port`, which Playwright's own help says "opens UI in a browser tab".
 *   * THE REPORTER SET. `--reporter` REPLACES the config's list rather than
 *     appending to it (`result.reporter = [...configOverrides.reporter]`), so one
 *     flag switches off BOTH e2e/preview-coverage.ts, which is the only thing
 *     stopping a collapsed selection reporting success, and
 *     e2e/preview-artefacts.ts, which is what deletes the client's page snapshot
 *     -- and `--reporter=html` then copies that snapshot into the directory
 *     people upload. It is also the single most likely flag a human types on a
 *     red run.
 *   * TEST SELECTION. `--grep` narrowing or widening the `@preview` filter
 *     decides whether the spec that manufactures a write conflict can be pointed
 *     at the client's database. Measured on 1.63: a CLI grep INTERSECTS with the
 *     project's, so today it can only narrow. That is a detail of the runner, not
 *     a contract this repo controls, and it is not worth being one upgrade away
 *     from.
 *
 * WHY AN ALLOWLIST RATHER THAN A LIST OF THOSE. The first version of this
 * function named five flags. It missed `--ui-host`, `--ui-port` and `--reporter`
 * -- three holes, each costing a credential or the client's page, in a list whose
 * whole job was to have no holes. Playwright has around forty flags and gains
 * more; a denylist against that is a bet that the next reader is more thorough
 * than the last two. So the default is REFUSE, the permitted set is small enough
 * to read, and adding to it is a decision somebody has to write down.
 *
 * FAIL-CLOSED, DELIBERATELY. Only `-`-prefixed tokens are vetted, so option
 * VALUES (a config path, a worker count) pass through untouched. If a future
 * Playwright ever loads this config in a process whose `argv` carries a flag of
 * its own, this throws rather than waving it through: a loud stop that somebody
 * fixes by adding a name here is recoverable, and a silent leak is not.
 *
 * Called from the preview config only. The local config has none of these
 * problems -- its store is disposable and its server is on loopback -- so every
 * one of these flags stays an ordinary debugging tool there.
 */
export function refuseUnvettedFlags(argv: readonly string[]): void {
  /**
   * Vetted against the three families above. Each is here because it cannot
   * touch tracing, the reporter set, or which tests are eligible:
   *
   *   * `--config` / `-c` — how you got here at all.
   *   * `--project` — can only narrow, and narrowing is exactly what
   *     e2e/preview-coverage.ts turns into a failure rather than a quiet pass.
   *   * `--workers` / `-j` — concurrency. The config's `1` is a courtesy to a
   *     deployment a client may be using, not a correctness requirement.
   *   * `--list` — starts no browser and writes no artefact.
   *   * `--retries`, `--timeout` — a cold Vercel function and a waking Neon
   *     compute are the reason the config already raises both.
   *   * `--forbid-only` — the config sets it under CI; passing it again is inert.
   */
  const PERMITTED = [
    '--config',
    '-c',
    '--project',
    '--workers',
    '-j',
    '--list',
    '--retries',
    '--timeout',
    '--forbid-only',
  ];
  const refused = argv.filter((arg) => {
    if (!arg.startsWith('-')) return false;
    const name = arg.split('=', 1)[0];
    return !PERMITTED.includes(name);
  });
  if (refused.length > 0) {
    throw new Error(
      `${refused.join(', ')} cannot be used against the deployed preview, which is ` +
        `read-only over a store of real client data and reachable only with a bypass ` +
        `secret. Flags are allowlisted here rather than blocked one by one: tracing ` +
        `(--trace, --ui*) writes the secret to disk, --reporter switches off the ` +
        `coverage floor and the artefact scrubber together, and --grep decides whether a ` +
        `spec that writes can be selected. Permitted: ${PERMITTED.join(', ')}. ` +
        `Run anything else against the local config, or add the flag to PERMITTED in ` +
        `e2e/preview.ts with a reason.`,
    );
  }
}

/** Present and non-blank, or a message listing every name that is not. */
function assertPresent(...names: readonly string[]): void {
  const missing = names.filter((name) => (process.env[name] ?? '').trim() === '');
  if (missing.length > 0) {
    throw new Error(
      `The deployed-preview run needs ${missing.join(', ')} and ${
        missing.length === 1 ? 'it is' : 'they are'
      } unset or blank. ` +
        `${URL_VAR} is the deployment's origin; ${BYPASS_VAR} is the project's ` +
        `Protection Bypass for Automation secret. Nothing is printed here but these names.`,
    );
  }
}

/**
 * The origin, checked to be exactly an origin and exactly https.
 *
 * HTTPS IS NOT PEDANTRY HERE. The Vercel bypass secret rides every request in a
 * header, and it is a project-level credential that skips Deployment Protection
 * for anyone who has it. `http://` would put it on the wire in the clear, and a
 * mistyped `COCKPIT_PREVIEW_URL` is a plausible way to get there.
 *
 * NO QUERY, NO FRAGMENT, NO USERINFO, for a narrower reason: those are where a
 * credential ends up when somebody follows Vercel's query-parameter instructions
 * instead of this file's header. Refusing them means the URL that appears in
 * every Playwright error message cannot be carrying one.
 */
function validatedOrigin(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(
      `${URL_VAR} is not a URL. Expected an origin like https://<project>.vercel.app`,
    );
  }
  if (url.protocol !== 'https:') {
    throw new Error(
      `${URL_VAR} must be https. The bypass secret and the session cookie cross this connection.`,
    );
  }
  if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
    throw new Error(
      `${URL_VAR} must be a bare origin — no query, fragment or credentials in the URL. ` +
        `Send the bypass secret as the x-vercel-protection-bypass HEADER, which this config ` +
        `already does; a secret in a URL is printed by every error that names the URL.`,
    );
  }
  // `origin` rather than `href`, so a trailing path someone pasted is dropped
  // rather than silently prefixed onto every route the suite visits.
  return url.origin;
}
