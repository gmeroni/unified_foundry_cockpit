// What the deployed-preview run leaves on disk, which is meant to be nothing.
// `playwright.preview.config.ts`.
//
// THE THING THIS EXISTS FOR, and it was found by running a failing test rather
// than by reading. `playwright.preview.config.ts` sets `screenshot: 'off'`,
// `video: 'off'` and `trace: 'off'`, and e2e/preview.ts argues at length that
// those three plus `refuseLeakyFlags` mean the run cannot write a client's data
// or a credential to a file. That enumeration is INCOMPLETE. The runner also
// writes `error-context.md` into the output directory for every test that fails
// -- and its body is a full ARIA snapshot of the page, which on the deployment is
// the client's project names, role labels and euro figures. Measured on the
// version in package.json (1.63): a probe produced a 634-line one from a spec
// failure and a 5,409-byte one from a failed sign-in. Which release introduced it
// is not recorded here because it was not checked; that it is present in the
// version this repo pins was.
//
// NONE OF THE THREE SWITCHES CONTROLS IT. It is written in
// `playwright/lib/index.js`'s `didFinishTest`, guarded only by
// `testInfo.errors.length > 0`, and there is no CONFIG option for it --
// `errorContext` in the public types is a field you READ off an error, not a
// setting.
//
// THERE IS AN ENVIRONMENT VARIABLE, THOUGH, and this file used to claim there was
// nothing. `PLAYWRIGHT_NO_COPY_PROMPT` makes `_takePageSnapshot` return
// immediately, so the `# Page snapshot` section is never built and the client's
// page never enters the runner's memory at all. `playwright.preview.config.ts`
// sets it, which is a better place to stand than deleting a file that briefly
// existed.
//
// SO WHY IS THIS FILE STILL HERE. Three reasons, and none of them is caution for
// its own sake:
//
//   * That variable is undocumented and belongs to somebody else's package. If a
//     release renames or drops it, the snapshot comes back and nothing says so.
//   * `error-context.md` is still WRITTEN either way -- the error message and a
//     code frame -- and an attachment on disk in a job that might one day gain an
//     upload step is worth removing whatever is in it.
//   * The session cookie below is not an attachment and no environment variable
//     touches it.
//
// AND IT DEFEATS A DEFENCE THAT WAS ALREADY PAID FOR. e2e/money.spec.ts redacts
// every digit out of its `@preview` failure message so the message is publishable
// (`redactMoney`); the runner then writes the whole page next to it. Redacting the
// front door while the back door is open is worse than not redacting, because it
// reads as though the problem were handled.
//
// WHY A REPORTER AND NOT A `globalTeardown`. `onTestEnd` runs in the main process
// as each test finishes, so the file is gone before the next test starts rather
// than at the end of a run that may be cancelled, time out, or be killed by a
// runner going away. A teardown is the hook that does not run on exactly the
// paths where this matters.
//
// SYNCHRONOUS `rmSync`, AND THAT IS NOT A STYLE CHOICE. `Reporter.onTestEnd` is
// declared to return `void`, not a promise, and the runner dispatches it through
// a synchronous wrapper -- so an `async` body is fire-and-forget: the deletion is
// not ordered against anything, and a rejection (a locked file, EPERM) becomes an
// unhandled promise rejection, which on Node 22 terminates the process and skips
// the `onEnd` below that removes the session cookie. The first draft of this file
// was `async` and would have claimed a guarantee the runner does not give.
//
// WHY NOT ON THE LOCAL CONFIG. There, `error-context.md` is a page of the
// committed eight-project seed and is the single most useful thing in a failing
// run. The asymmetry is the whole point: the local suite may keep its evidence
// because its evidence is publishable, and this one may not.
//
// WHAT IS DELIBERATELY NOT LOST. The failure MESSAGES still go to `list` on
// stdout, and the specs that run remotely are written so that those are
// publishable -- redacted figures, status codes, accessible-name shapes. Debugging
// a red deployed run means reading the log and then reproducing it locally, which
// is what `npm run test:e2e` is for.
//
// AND THE TRAP, for whoever adds a reporter to the preview config next: `html` and
// `blob` both COPY attachment files when they build their output, and by then
// these are gone. The symptom would be that reporter erroring or quietly dropping
// them, not a leak -- but it would look like a bug in the reporter rather than a
// deliberate deletion here, so this is the paragraph to have read. Neither belongs
// in this config anyway: an HTML report of a run against real client data is the
// artefact this whole file exists to not produce.

import { dirname } from 'node:path';
import { rmSync } from 'node:fs';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { STORAGE_STATE } from './auth';

export default class PreviewArtefacts implements Reporter {
  private removed = 0;

  /**
   * Delete every file the runner attached to a finished test.
   *
   * BY PATH RATHER THAN BY NAME. Matching `name === 'error-context'` would cover
   * today's artefact and nothing else; the defect being fixed is precisely that
   * somebody enumerated the artefacts and the list was short. Any attachment with
   * a `path` is a file this run wrote about a page of client data, so the rule is
   * "all of them" and a future Playwright adding a fourth needs no change here.
   *
   * `force: true` because an attachment may carry a path Playwright never got
   * round to writing, and a missing file is the outcome this wants anyway.
   */
  onTestEnd(_test: TestCase, result: TestResult): void {
    for (const attachment of result.attachments) {
      if (attachment.path === undefined) continue;
      rmSync(attachment.path, { force: true, recursive: true });
      this.removed += 1;
    }
  }

  /**
   * And the session cookie, which is not an attachment and outlives every test.
   *
   * `test-results/.auth/state.json` holds a live `__Host-` session for the
   * deployment from the moment the setup project signs in. Playwright clears the
   * output directory at the START of a run, so without this it sits on the runner
   * until the next run -- and .github/workflows/ci.yml's own comment names it as
   * the reason nobody may add an artefact-upload step. Deleting it here means
   * that rule is enforced by something other than the comment.
   *
   * THE DIRECTORY TOO, not just the file. An empty `.auth/` is harmless, but
   * "the output directory holds nothing this run put there" is a property worth
   * being able to check with one look rather than one look and a caveat.
   *
   * WHAT THIS DOES NOT COVER, stated because the CI comment used to overstate it:
   * `onEnd` does not run if the job is CANCELLED or the runner is killed, and
   * Playwright writes `test-results/.last-run.json` after the last reporter hook
   * -- a status and a list of test IDs, 96 bytes, no page content. Ephemeral
   * runners make both moot; a developer's laptop is where the caveat is real.
   */
  onEnd(_result: FullResult): void {
    rmSync(STORAGE_STATE, { force: true });
    rmSync(dirname(STORAGE_STATE), { force: true, recursive: true });
    console.log(
      `removed ${this.removed} test attachment(s) and the stored session; ` +
        'a deployed-preview run leaves no page snapshot on disk',
    );
  }
}
