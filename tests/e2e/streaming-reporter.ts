import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/**
 * Prints each failed/timed-out test (with its error) the moment it ends.
 *
 * Playwright's built-in `list` reporter prints failure details only in the
 * final summary, so a job cancelled at its timeout (docker shard jobs run
 * under a hard 15m ceiling) loses the failure that mattered — exactly how
 * the arenas chapel failure in run 49060017675 was masked. This reporter
 * streams failures to the log as they happen; the summary reporters still
 * provide the final tally.
 */
export default class StreamingReporter implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    if (
      result.status !== 'failed' &&
      result.status !== 'timedOut' &&
      result.status !== 'interrupted'
    ) {
      return;
    }
    const title = test.titlePath().join(' > ');
    console.log(
      `[streaming-reporter] ${result.status.toUpperCase()} ${title} (${result.duration}ms)`,
    );
    for (const error of result.errors) {
      console.log(error.stack ?? error.message);
    }
  }
}
