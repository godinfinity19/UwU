/**
 * The minute's jobs, side by side (ADR-091 rule 5, ADR-117): the health check and the scheduler share the Worker's
 * cron, and neither may stop the other. Each runs to its end; a minute in which any failed still fails, naming
 * each, so Cloudflare logs the failed invocation instead of a quiet minute that did half its work.
 * Framework-free: the Worker's entry bundles it.
 */
export async function runEach(jobs: Readonly<Record<string, () => Promise<unknown>>>): Promise<void> {
  const names = Object.keys(jobs)
  const settled = await Promise.allSettled(names.map((name) => jobs[name]?.()))
  const failed = names.flatMap((name, i) => {
    const result = settled[i]
    return result?.status === 'rejected' ? [{ name, reason: result.reason as unknown }] : []
  })
  for (const { name, reason } of failed) console.error(`[live] the minute's ${name} failed`, reason)
  if (failed.length > 0) {
    throw new AggregateError(
      failed.map(({ reason }) => reason),
      `the minute's ${failed.map(({ name }) => name).join(' and ')} failed`,
    )
  }
}
