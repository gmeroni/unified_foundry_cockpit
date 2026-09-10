// Which tests are allowed to run against the DEPLOYED preview, and what the tag
// promises.
//
// THE PROBLEM THE TAG SOLVES. Locally this suite runs against a disposable
// in-memory store seeded from db/seed.sql, so a spec may edit cells, manufacture
// a 409 and pin exact euro figures. The deployment is a different animal: one
// Neon database holding 23 real client projects and 15 real people. Every one of
// those three habits is wrong there -- an edit corrupts client data, a
// manufactured conflict does it twice, and a pinned seed figure is wrong by
// construction and prints client money into a CI log when it fails.
//
// So the remote run is a SUBSET, and the subset is declared per test rather than
// per file. Playwright matches `grep` against the test title WITH its tags
// appended, so `playwright.preview.config.ts` selecting on PREVIEW_GREP is the
// whole enforcement -- an untagged test cannot be selected by that config, and
// the default for anything new is therefore "local only". That direction matters:
// the dangerous mistake is a write reaching the deployment, and forgetting a tag
// cannot cause it. Forgetting a tag only costs coverage.
//
// AND COSTING COVERAGE IS NOT SELF-ANNOUNCING, which this comment used to claim
// it was ("loudly, because the remote run reports how many tests it ran"). A
// count printed in a log is not loud; nothing was reading it. Worse, the floor
// was not zero: the `setup` project deliberately carried no `grep`, so a filter
// that matched NOTHING still selected one test, and the run reported `1 passed`
// and exited 0 -- measured, not supposed. Playwright's own "No tests found"
// guard never fired for the same reason. e2e/preview-coverage.ts is what makes
// the loss loud: it floors the selected count per project and fails the run
// under it.
//
// PHASE 6 REMOVED THAT PARTICULAR TRAPDOOR and left the floor in place. There is
// no `setup` project remotely any more -- there is no credential a robot can
// hold, so nothing signs in and the run is entirely e2e/gate.spec.ts. A total
// collapse of the tag would therefore now select zero and trip Playwright's own
// guard as well. The floor stays because it catches the PARTIAL collapse, which
// that guard never sees, and because the failure it was written against once
// shipped a "verified" line to a run summary.
//
// PER TEST, NOT PER FILE, and e2e/money.spec.ts is why: that file's value is its
// pinned figures, which are meaningless remotely, but it is also the only place
// that knows how the app renders money -- so one test in it asserts the FORMAT
// with no values in it and carries the tag, while the pins beside it do not.
// Splitting that into two files would have put the two halves of one subject in
// two places.
//
// The tag is not a substitute for the guards in e2e/fixtures.ts. It decides what
// RUNS; `storeIsDisposable` decides what a running test is CAPABLE of. A tag is a
// claim a human made, and this project does not rely on those alone.
//
// EXCEPT IN e2e/gate.spec.ts, WHICH HAS NO SUCH GUARD, and a reader who takes
// the paragraph above as universal will be wrong about EVERY test the remote run
// selects -- since Phase 6 that file is the whole of it. It imports `test` from
// `@playwright/test`, not from e2e/fixtures.ts, so neither `pristineStore` nor
// `readOnlyStore` applies to it. It is deliberate and its header gives the
// reason; what makes it acceptable is that all of them run with NO SESSION, so
// the deployment refuses them like any stranger, and the writes among them are a
// PUT and two admin calls that are SUPPOSED to be refused and whose bodies could
// not be stored even if they were not -- db/wire.ts and db/adminWire.ts each
// refuse them at the API edge, before the store, in a build with no gate at all.
// Adding `readOnlyStore` there is not on offer anyway: its revision check needs
// a signed-in `request`, which is the one thing that file must not have.

/**
 * `@preview` — this test writes nothing to the store and asserts nothing that is
 * true only of `db/seed.sql`.
 *
 * Both halves are load-bearing before you add it to a test:
 *
 *   * WRITES NOTHING. Not "cleans up after itself" — nothing. There is no reset
 *     available against a real store and no way to put a row back.
 *   * ASSERTS NOTHING DATASET-SPECIFIC. No euro figure, no project name, no row
 *     count. Landmarks, roles, accessible-name SHAPES, status codes and headers
 *     are all fine: they are properties of the app, which is what the remote run
 *     exists to check. A failure message must also be publishable, because it
 *     lands in a CI log — assert on a redacted shape rather than on a value.
 */
export const PREVIEW = '@preview';

/**
 * The selector `playwright.preview.config.ts` greps with.
 *
 * Built from the constant rather than written out again, so the config and the
 * specs cannot drift into disagreeing about the spelling — a drift whose symptom
 * would be "0 tests ran" or, worse, a wider match than intended.
 *
 * ANCHORED ON WHITESPACE, because Playwright greps the test's TITLE with its tags
 * appended, and an unanchored `@preview` cannot tell the two apart. A test merely
 * CALLED `@previewing the export` would have been selected while carrying no tag
 * at all — which contradicts this module's promise that an untagged test cannot
 * be selected. It also stops a future `@preview-write` being swept in by prefix.
 */
export const PREVIEW_GREP = new RegExp(`(^|\\s)${PREVIEW}(\\s|$)`);
