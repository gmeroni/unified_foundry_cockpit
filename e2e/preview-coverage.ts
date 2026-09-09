// The deployed-preview run has to fail when it selects nothing. `playwright.preview.config.ts`.
//
// THE HOLE THIS CLOSES, which is the one this project keeps being bitten by: a
// green tick that means "nothing ran". The remote subset is chosen by a `grep`
// on the `@preview` tag (e2e/tags.ts), and that selection has three ways to
// collapse to nothing without anybody noticing:
//
//   * the tag is renamed in e2e/tags.ts and not on the tests, or vice versa;
//   * a Playwright upgrade changes how `grep` sees tags (it matches the title
//     WITH tags appended, which is an implementation detail of the runner, not a
//     documented contract this repo controls);
//   * somebody splits a spec file and the `testIgnore`/`testMatch` pair in the
//     preview config stops covering it.
//
// AND PLAYWRIGHT'S OWN "no tests found" GUARD DOES NOT CATCH IT, because the
// `setup` project deliberately carries no `grep` -- it must run signed-in
// regardless, and the preview config says why. So a total collapse of the tag
// still leaves ONE test selected, the run reports `1 passed`, exits 0, and the
// CI job writes "Deployed preview: **verified**" to the run summary. That is a
// worse outcome than a red build, because it is a claim.
//
// e2e/tags.ts used to say the loss showed up "loudly, because the remote run
// reports how many tests it ran". A count printed in a log is not loud; nothing
// was reading it. This file is what makes that sentence true.
//
// WHY A FLOOR PER PROJECT AND NOT A TOTAL. A total hides the failure that
// matters most: `setup` (1) plus `chromium-unauthenticated` (10) clears any
// sensible total on its own, while `chromium` -- the signed-in half, and the only
// half that proves the deployed app can read Neon and render a page -- has gone
// to zero. Each project is floored separately, and a project named here that the
// config no longer declares counts as zero, so a rename fails too.
//
// WHY A FLOOR AND NOT AN EXACT PIN. The failure being defended against is
// selection COLLAPSING. Tagging a legitimate new test should not turn the run
// red and then be "fixed" by editing a number, which is how a pin like that
// teaches people to edit numbers. Where an exact count IS the assertion, this
// suite pins it in a test (e2e/money.spec.ts) rather than in a reporter.
//
// AND THE FLOOR IS APPLIED TWICE, to what was SELECTED and to what actually RAN.
// Selection is not execution: a `test.describe.skip` around a spec file leaves
// the selected count untouched, so the first check alone would pass a run that
// printed `8 skipped` and verified nothing -- the same defect one layer in.
//
// WHY A REPORTER. It is the only hook that sees the suite AFTER filtering, and
// the only one that sees per-test results. A `globalSetup` runs before test
// discovery and a test cannot see its siblings. Being in the config also means it
// covers a developer's `npm run test:e2e:preview` and not only the CI job --
// which a `--list | jq` step in the workflow would not.
//
// IT ALSO CHECKS THAT IT IS ITSELF STILL HOOKED UP, along with
// e2e/preview-artefacts.ts. A CLI `--reporter` REPLACES the config's reporter
// list rather than appending to it, so one flag switches off this floor and the
// artefact scrubber at once. `refuseUnvettedFlags` in e2e/preview.ts refuses that
// flag; the check in `onBegin` is the second lock, and it covers a bad edit to
// the config too.

import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

/**
 * The least each project of `playwright.preview.config.ts` may select.
 *
 * Read off the run, not calculated: `setup` is the one sign-in, `chromium` is
 * e2e/smoke.spec.ts entire (6) plus the two format tests in e2e/money.spec.ts,
 * and `chromium-unauthenticated` is e2e/gate.spec.ts entire (10). Raise a floor
 * when a whole file joins the subset; do not lower one to make a run go green.
 */
const FLOORS: Readonly<Record<string, number>> = {
  setup: 1,
  chromium: 8,
  'chromium-unauthenticated': 10,
};

export default class PreviewCoverage implements Reporter {
  private readonly shortfalls: string[] = [];
  /** Tests that actually produced a result, per project. Skipped ones are not in it. */
  private readonly executed = new Map<string, number>();

  /**
   * Count what the filter actually selected, per project, and say so.
   *
   * The line is printed unconditionally, before the first browser starts, so the
   * log records what this run was going to check even when it passes. The
   * SHORTFALL is what `onEnd` acts on; printing is not the enforcement.
   *
   * ALSO CHECKS THAT BOTH REPORTERS ARE STILL HOOKED UP, which is not this
   * class's subject but is the only place that can see it. A CLI `--reporter`
   * REPLACES the config's list rather than appending to it, so one flag removes
   * this floor and e2e/preview-artefacts.ts's scrubber together --
   * `refuseUnvettedFlags` in e2e/preview.ts refuses the flag, and this is the
   * second lock on the same door, covering a bad edit to the config as well.
   */
  onBegin(config: FullConfig, suite: Suite): void {
    const wired = config.reporter.map(([name]) => name).join(' ');
    for (const required of ['preview-coverage', 'preview-artefacts']) {
      if (!wired.includes(required)) {
        this.shortfalls.push(
          `the ${required} reporter is not hooked up; the preview run's reporter list is "${wired}"`,
        );
      }
    }

    const selected = new Map<string, number>();
    for (const projectSuite of suite.suites) {
      const name = projectSuite.project()?.name ?? projectSuite.title;
      selected.set(name, (selected.get(name) ?? 0) + projectSuite.allTests().length);
    }

    const summary = Object.keys(FLOORS)
      .map((project) => `${project}=${selected.get(project) ?? 0}/${FLOORS[project]}`)
      .join(' ');
    console.log(`@preview selection: ${summary}`);

    for (const [project, floor] of Object.entries(FLOORS)) {
      const count = selected.get(project) ?? 0;
      if (count < floor) {
        this.shortfalls.push(`${project} selected ${count} tests, expected at least ${floor}`);
      }
    }
  }

  /**
   * Tally what RAN, because selection is not execution.
   *
   * `Suite.allTests()` in `onBegin` counts tests that a `test.skip`, a
   * `test.describe.skip` or a body-level `test.skip(condition)` will never
   * execute. Wrap e2e/smoke.spec.ts in `test.describe.skip` and the selected
   * count is still 8: the run prints `8 skipped`, exits 0, and the CI job writes
   * "Deployed preview: verified" to the summary. That is the same defect this
   * file exists to close, moved one layer in, so the floor is applied to both
   * numbers.
   *
   * `status === 'skipped'` is what a skip produces; `'passed'`, `'failed'`,
   * `'timedOut'` and `'interrupted'` all mean a browser really went to the
   * deployment, which is the claim being floored. A FAILED test still counts as
   * executed -- the run is red anyway, and a shortfall message on top of real
   * failures would only obscure them.
   */
  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === 'skipped') return;
    // Retries produce several results for one test; count the test once.
    if (result.retry > 0) return;
    const name = test.parent.project()?.name ?? '<unknown>';
    this.executed.set(name, (this.executed.get(name) ?? 0) + 1);
  }

  /**
   * Fail the run on a shortfall, whatever the tests themselves did.
   *
   * Returning a status is Playwright's documented way for a reporter to decide
   * the run's outcome, and it is the only one that changes the EXIT CODE -- which
   * is the thing the CI job branches on. Throwing from `onBegin` would abort with
   * a stack trace and no summary; printing an error and letting the run pass is
   * how this defect got here in the first place.
   *
   * `async` BECAUSE THE INTERFACE SAYS SO: `Reporter.onEnd` returns `void` or a
   * promise, never a bare object. The first draft returned one synchronously,
   * which Playwright honoured at runtime -- the exit code moved -- while `tsc`
   * refused it. Worth recording, because the config references this class by PATH
   * (that is the only form `reporter` accepts), so nothing in the config
   * type-checks it; the `implements Reporter` clause above is the entire check.
   */
  async onEnd(_result: FullResult): Promise<{ status: FullResult['status'] } | undefined> {
    // `--list` RUNS NOTHING, so the executed floor cannot apply to it. Without
    // this, `npm run test:e2e:preview -- --list` exits 1 reporting that every
    // project ran zero tests -- which it did, on purpose. Found by running it.
    //
    // FROM `argv`, because there is no better source: Playwright swaps only its
    // OWN reporters in list mode (`mode === "list" ? listModeReporter : ...`) and
    // passes a custom one no marker at all, so `FullConfig` cannot answer this.
    // argv is already how this config knows how it was invoked --
    // `refuseUnvettedFlags` in e2e/preview.ts vets the same array, and it permits
    // `--list` with no value form, so an exact match is exact.
    if (!process.argv.includes('--list')) {
      for (const [project, floor] of Object.entries(FLOORS)) {
        const count = this.executed.get(project) ?? 0;
        if (count < floor) {
          this.shortfalls.push(`${project} RAN ${count} tests, expected at least ${floor}`);
        }
      }
    }
    if (this.shortfalls.length === 0) return undefined;
    console.error(
      'This @preview run verified less than it claims:\n' +
        this.shortfalls.map((line) => `  - ${line}`).join('\n') +
        '\nThe tag in e2e/tags.ts, the per-project `grep` and `testMatch` in ' +
        'playwright.preview.config.ts, and the tags on the tests have to agree — and a ' +
        'selected test that skips is not a test that ran. A passing run with nothing in ' +
        'it is not a verified deployment.',
    );
    // `failed` rather than `interrupted`: the run completed and its answer is no.
    // The run's own status is deliberately ignored -- a shortfall is a failure
    // even when every selected test passed, which is the whole point.
    return { status: 'failed' };
  }
}
