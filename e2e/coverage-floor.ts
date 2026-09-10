// A run has to fail when it selects nothing, and say out loud what it did not
// check. Used by BOTH configs.
//
// THE HOLE THIS CLOSES, which is the one this project keeps being bitten by: a
// green tick that means "nothing ran". A Playwright run reports the number of
// tests it executed and nothing reads that number, so every mechanism that
// narrows the selection -- a tag, a `grep`, a `testMatch`, a `test.skip` -- can
// collapse to almost nothing while the exit code stays 0 and a CI job writes
// "verified" to the run summary. That is worse than a red build, because it is
// a claim.
//
// IT GUARDED ONLY THE PREVIEW RUN UNTIL PHASE 6, and the brief this work came
// from assumed it guarded both. It did not, and locally the same collapse is
// available in more ways than it is remotely: `testIgnore`/`testMatch` pairs
// across five projects, a `describe.skip` left behind after a debugging
// session, and -- new in this phase -- a spec whose whole subject is
// authorisation being quietly dropped from the projects list. So the mechanism
// is here, parameterised, and e2e/preview-coverage.ts is the preview run's
// floors on top of it.
//
// ---------------------------------------------------------------------------
// THE FOUR DECISIONS IN IT, EACH OF WHICH WAS ONCE WRONG
// ---------------------------------------------------------------------------
//
// A FLOOR PER PROJECT AND NOT A TOTAL. A total hides the failure that matters
// most: locally, `chromium` (~18) clears any sensible total on its own while
// `chromium-authz` -- the only project that checks a role decision -- has gone
// to zero. Each project is floored separately, and a project named here that the
// config no longer declares counts as ZERO, so a rename fails too.
//
// A FLOOR AND NOT AN EXACT PIN. The failure being defended against is selection
// COLLAPSING. Tagging or adding a legitimate test should not turn the run red
// and then be "fixed" by editing a number, which is how a pin teaches people to
// edit numbers. Where an exact count IS the assertion, this suite pins it in a
// test (e2e/money.spec.ts) rather than in a reporter.
//
// APPLIED TWICE, TO WHAT WAS SELECTED AND TO WHAT ACTUALLY RAN. Selection is not
// execution: a `test.describe.skip` around a spec file leaves the selected count
// untouched, so the first check alone would pass a run that printed `8 skipped`
// and verified nothing -- the same defect one layer in.
//
// A REPORTER, because it is the only hook that sees the suite AFTER filtering
// and the only one that sees per-test results. A `globalSetup` runs before test
// discovery and a test cannot see its siblings. Being in the config also means
// it covers a developer's own run and not only the CI job, which a
// `--list | jq` step in a workflow would not.
//
// ---------------------------------------------------------------------------
// `unavailable`: SAYING WHAT THIS RUN COULD NOT CHECK AT ALL
// ---------------------------------------------------------------------------
//
// A floor catches a capability that SHRANK. It cannot catch one that was never
// available: e2e/real-auth.spec.ts's Auth0 round trip needs a tenant, and the
// deployed-preview run's signed-in half needs a credential that a passkey-only
// deployment cannot hand a CI runner. Both of those legitimately skip, and a
// skip prints in grey next to a green tick.
//
// So a caller declares them, by name, with the reason -- and the lines below are
// printed unconditionally, at the start AND at the end, whatever the tests did.
// They do NOT fail the run: a structural absence is not a regression, and a
// permanently red job teaches people to ignore it. What they do is make it
// impossible to read the run's exit code as a claim about something it never
// touched.

import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

export interface CoverageFloorOptions {
  /** Prefixes the selection line, so two configs' output is distinguishable in one log. */
  readonly label: string;
  /** The least each named project may select, and separately, may execute. */
  readonly floors: Readonly<Record<string, number>>;
  /**
   * Reporters that must still be in the config's list.
   *
   * A CLI `--reporter` REPLACES the config's list rather than appending to it,
   * so one flag switches this floor off -- and, in the preview config, the
   * artefact scrubber with it. e2e/preview.ts's `refuseUnvettedFlags` refuses
   * that flag for the remote run; this is the second lock on the same door, and
   * the only one the local run has.
   */
  readonly requiredReporters?: readonly string[];
  /** Capabilities this run structurally could not exercise, each as one sentence. */
  readonly unavailable?: readonly string[];
  /** Appended to a shortfall message: what to look at, in this config's terms. */
  readonly advice?: string;
}

const DEFAULT_ADVICE =
  'The per-project `testMatch`/`testIgnore` in the config and the tests themselves have to ' +
  'agree — and a selected test that skips is not a test that ran. A passing run with ' +
  'nothing in it is not a verified anything.';

export default class CoverageFloor implements Reporter {
  private readonly options: CoverageFloorOptions;
  private readonly shortfalls: string[] = [];
  /** Tests that actually produced a result, per project. Skipped ones are not in it. */
  private readonly executed = new Map<string, number>();

  /**
   * `Partial` AND MERGED, so a subclass can fix its floors while a config still
   * passes `unavailable` for the run it is about to do.
   *
   * Playwright constructs a reporter with the second element of its
   * `[path, options]` tuple, and that element is plain JSON from a config file
   * -- so `label` and `floors` have to have defaults rather than be required at
   * the type level, because nothing type-checks the config's tuple.
   */
  constructor(options: Partial<CoverageFloorOptions> = {}) {
    this.options = { label: 'selection', floors: {}, ...options };
  }

  /**
   * Count what the filter actually selected, per project, and say so.
   *
   * The line is printed unconditionally, before the first browser starts, so the
   * log records what this run was going to check even when it passes. The
   * SHORTFALL is what `onEnd` acts on; printing is not the enforcement.
   */
  onBegin(config: FullConfig, suite: Suite): void {
    const wired = config.reporter.map(([name]) => name).join(' ');
    for (const required of this.options.requiredReporters ?? []) {
      if (!wired.includes(required)) {
        this.shortfalls.push(
          `the ${required} reporter is not hooked up; this run's reporter list is "${wired}"`,
        );
      }
    }

    const selected = new Map<string, number>();
    for (const projectSuite of suite.suites) {
      const name = projectSuite.project()?.name ?? projectSuite.title;
      selected.set(name, (selected.get(name) ?? 0) + projectSuite.allTests().length);
    }

    const floors = this.options.floors;
    const summary = Object.keys(floors)
      .map((project) => `${project}=${selected.get(project) ?? 0}/${floors[project]}`)
      .join(' ');
    console.log(`${this.options.label}: ${summary}`);
    this.announceUnavailable();

    for (const [project, floor] of Object.entries(floors)) {
      const count = selected.get(project) ?? 0;
      if (count < floor) {
        this.shortfalls.push(`${project} selected ${count} tests, expected at least ${floor}`);
      }
    }
  }

  /**
   * Tally what RAN, because selection is not execution.
   *
   * `status === 'skipped'` is what a skip produces; `'passed'`, `'failed'`,
   * `'timedOut'` and `'interrupted'` all mean a browser really did the work,
   * which is the claim being floored. A FAILED test still counts as executed --
   * the run is red anyway, and a shortfall message on top of real failures would
   * only obscure them.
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
   * the run's outcome, and it is the only one that changes the EXIT CODE --
   * which is the thing a CI job branches on. Throwing from `onBegin` would abort
   * with a stack trace and no summary; printing an error and letting the run
   * pass is how this defect got here in the first place.
   *
   * `async` BECAUSE THE INTERFACE SAYS SO: `Reporter.onEnd` returns `void` or a
   * promise, never a bare object. An earlier draft returned one synchronously,
   * which Playwright honoured at runtime -- the exit code moved -- while `tsc`
   * refused it. Worth recording, because a config references a reporter by PATH
   * (the only form `reporter` accepts), so nothing in a config type-checks this
   * class; the `implements Reporter` clause above is the entire check.
   */
  async onEnd(_result: FullResult): Promise<{ status: FullResult['status'] } | undefined> {
    // `--list` RUNS NOTHING, so the executed floor cannot apply to it. Without
    // this, `--list` exits 1 reporting that every project ran zero tests --
    // which it did, on purpose. Found by running it.
    //
    // FROM `argv`, because there is no better source: Playwright swaps only its
    // OWN reporters in list mode (`mode === "list" ? listModeReporter : ...`)
    // and passes a custom one no marker at all, so `FullConfig` cannot answer
    // this.
    if (!process.argv.includes('--list')) {
      for (const [project, floor] of Object.entries(this.options.floors)) {
        const count = this.executed.get(project) ?? 0;
        if (count < floor) {
          this.shortfalls.push(`${project} RAN ${count} tests, expected at least ${floor}`);
        }
      }
    }

    // LAST, SO IT IS THE FINAL THING IN THE LOG. A structural absence printed
    // above a wall of passing tests is a line nobody reads.
    this.announceUnavailable();

    if (this.shortfalls.length === 0) return undefined;
    console.error(
      'This run verified less than it claims:\n' +
        this.shortfalls.map((line) => `  - ${line}`).join('\n') +
        `\n${this.options.advice ?? DEFAULT_ADVICE}`,
    );
    // `failed` rather than `interrupted`: the run completed and its answer is
    // no. The run's own status is deliberately ignored -- a shortfall is a
    // failure even when every selected test passed, which is the whole point.
    return { status: 'failed' };
  }

  /** The declared blind spots, verbatim, on stderr so they survive a piped stdout. */
  private announceUnavailable(): void {
    const unavailable = this.options.unavailable ?? [];
    if (unavailable.length === 0) return;
    console.error(
      'NOT VERIFIED BY THIS RUN:\n' + unavailable.map((line) => `  - ${line}`).join('\n'),
    );
  }
}
