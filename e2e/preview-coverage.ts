// The deployed-preview run's floors. `playwright.preview.config.ts`.
//
// THE MECHANISM MOVED TO ./coverage-floor.ts IN PHASE 6 and is now used by both
// configs; that file carries the whole argument for why a floor per project,
// why a floor and not a pin, why it is applied to execution as well as to
// selection, and why it is a reporter. What is left here is what is specific to
// the remote run: the numbers, the two reporters that must still be wired up,
// and the sentence a shortfall prints.
//
// THIS FILE STILL EXISTS RATHER THAN THE CONFIG POINTING AT THE BASE CLASS,
// because `onBegin` checks that a reporter NAMED `preview-coverage` is in the
// config's list -- a CLI `--reporter` replaces that list rather than appending
// to it, which switches off this floor and e2e/preview-artefacts.ts's scrubber
// with one flag. Renaming the file would quietly satisfy the check it exists to
// make.
//
// ---------------------------------------------------------------------------
// THE SIGNED-IN HALF IS GONE, AND THE FLOORS SAY SO BY BEING ABSENT
// ---------------------------------------------------------------------------
//
// Until Phase 6 this floored three projects. Two of them -- `setup` and
// `chromium` -- signed in with a shared password read from
// `COCKPIT_PREVIEW_PASSWORD`. There is no password: Auth0 owns identity and
// this deployment accepts only passkeys, so there is no credential a
// configuration file can hold that would sign a robot in.
// playwright.preview.config.ts's header works through the three ways out and
// why none of them is taken.
//
// A FLOOR CANNOT EXPRESS THAT. Flooring a project the config no longer declares
// counts it as zero and fails every run, which is a permanently red job people
// learn to ignore; leaving it out silently is the exact defect this file was
// written against. So the absence is declared as `unavailable` instead -- one
// sentence, printed at the start and the end of every run, that does not change
// the exit code and cannot be mistaken for a tick.

import CoverageFloor from './coverage-floor';

/**
 * The least each project of `playwright.preview.config.ts` may select.
 *
 * Read off the run, not calculated: `chromium-unauthenticated` is
 * e2e/gate.spec.ts entire, and every test in that file carries the tag. Raise it
 * when a whole file joins the subset; do not lower it to make a run go green.
 */
const FLOORS: Readonly<Record<string, number>> = {
  'chromium-unauthenticated': 14,
};

/**
 * What this run structurally cannot check, in the words a reader needs.
 *
 * Not a failure and not a floor. See the header: it is the honest half of
 * dropping the signed-in projects, and it is printed whatever the tests did.
 */
const UNAVAILABLE = [
  'the deployed app SIGNED IN — that it can read Neon, render the five views and format ' +
    'money in a production build. This deployment accepts only passkeys, so there is no ' +
    'credential this run can hold. Every test below runs signed OUT.',
];

const ADVICE =
  'The tag in e2e/tags.ts, the per-project `grep` and `testMatch` in ' +
  'playwright.preview.config.ts, and the tags on the tests have to agree — and a selected ' +
  'test that skips is not a test that ran. A passing run with nothing in it is not a ' +
  'verified deployment.';

export default class PreviewCoverage extends CoverageFloor {
  constructor(options: Record<string, unknown> = {}) {
    super({
      ...options,
      label: '@preview selection',
      floors: FLOORS,
      requiredReporters: ['preview-coverage', 'preview-artefacts'],
      unavailable: UNAVAILABLE,
      advice: ADVICE,
    });
  }
}
