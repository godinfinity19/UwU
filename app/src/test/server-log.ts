import { vi } from 'vitest';

import type * as Reporter from '@/lib/observability/server';

/**
 * What the server writes to its log from here on, as one text, a line each. At either level: a failure that is told
 * is written by the reporter and a note by the code that keeps it (ADR-203), and a test of what the log says of a
 * failure is not a test of which of the two wrote it.
 */
export function serverLog(): () => string {
  const spies = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')].map((spy) => spy.mockClear().mockImplementation(() => undefined));
  return () => spies.flatMap((spy) => spy.mock.calls).map((line) => line.map(String).join(' ')).join('\n');
}

/**
 * The reporter as it is, handing `keep` everything it is told first: where, line, level, tags. For a suite's
 * `vi.mock('@/lib/observability/server', …)` that reads both what was told and what the log says.
 */
export async function reporterHeard(original: () => Promise<typeof Reporter>, keep: (told: unknown[]) => void): Promise<typeof Reporter> {
  const actual = await original();
  return {
    ...actual,
    reportServerTrouble: (...told) => {
      keep(told);
      actual.reportServerTrouble(...told);
    },
  };
}
