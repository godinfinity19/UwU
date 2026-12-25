/** Which of the API's two homes a process is: the Worker, or our own server. */
export type ServedBy = 'worker' | 'ovh'

/**
 * This process's own. The image of our server says so in `UWU_SERVED_BY`; every other build of the app counts as
 * the Worker, whose bindings are then looked for. Never read from `API_HOME`, which says where requests are sent and
 * not who answers: OpenNext puts the Worker's settings into `process.env` too.
 */
export function servedBy(): ServedBy {
  // nosemgrep: no-raw-process-env — apart from lib/env.ts so that instrumentation.ts learns this one word without loading zod and every other setting, about 15 ms of each cold start of the Worker
  return process.env.UWU_SERVED_BY?.trim() === 'ovh' ? 'ovh' : 'worker'
}
