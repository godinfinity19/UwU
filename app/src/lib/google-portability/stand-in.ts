/**
 * ── A stand-in for Google, as far as this adapter talks to it ────────────────
 *
 * A `fetch` for tests, here and in the run that joins these parts: one person's grant and its export jobs, answered as
 * Google's pages describe the token endpoint and the Data Portability API (developers.google.com/data-portability,
 * read 2026-12-24), and every call recorded. It has met no real Google. Where the pages name no status (a job it does
 * not know, a retry it will not make) the 404 and the 400 are its own guess, and so is a revoke that leaves the 24
 * hours running. It does not look at the token a call carries. Any other answer is scripted with `answerNext`.
 */

export type StandInCall = { readonly url: string; readonly init: RequestInit };
export type StandInState = 'IN_PROGRESS' | 'COMPLETE' | 'FAILED' | 'CANCELLED';
export type StandInOptions = { readonly access?: 'time-based' | 'one-time' };

type Job = { state: StandInState; urls: readonly string[]; readonly retries: number };

const SCOPE = 'https://www.googleapis.com/auth/dataportability.youtube.public_videos';
/** The two lengths a person can give a time-based grant: 30 days, and 180 once prolonged. */
const MONTH_SECONDS = 2_592_000;
const HALF_YEAR_SECONDS = 15_552_000;
const DAY_MS = 86_400_000;
const RETRIES_MAX = 3;

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const refusal = (code: number, status: string, message: string, details?: readonly unknown[]): Response => json(code, { error: { code, message, status, details } });

/** What the stand-in remembers of the one person. */
type Grant = {
  readonly access: 'time-based' | 'one-time';
  readonly jobs: Map<string, Job>;
  revoked: boolean;
  seconds: number;
  issued: number;
  startedAt: number | null;
};

function tokens(grant: Grant, form: URLSearchParams): Response {
  const renewal = form.get('grant_type') === 'refresh_token';
  if (renewal && grant.revoked) return json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
  grant.revoked = false;
  grant.issued += 1;
  const answer = { access_token: `access-${grant.issued}`, expires_in: 3599, refresh_token_expires_in: grant.seconds, scope: SCOPE };
  return json(200, renewal ? answer : { ...answer, refresh_token: `refresh-${grant.issued}` });
}

function addJob(grant: Grant, retries: number): string {
  const id = `job-${grant.jobs.size + 1}`;
  grant.jobs.set(id, { state: 'IN_PROGRESS', urls: [], retries });
  return id;
}

function tooSoon(grant: Grant, startedBefore: number): Response {
  const spent = grant.access === 'one-time';
  const info = {
    '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
    reason: spent ? 'RESOURCE_EXHAUSTED_ONE_TIME' : 'RESOURCE_EXHAUSTED_TIME_BASED',
    domain: 'dataportability.googleapis.com',
    metadata: {
      previous_job_ids: [...grant.jobs.keys()].join(','),
      access_type: spent ? 'ACCESS_TYPE_ONE_TIME' : 'ACCESS_TYPE_TIME_BASED',
      ...(spent ? {} : { timestamp_after_24hrs: new Date(startedBefore + DAY_MS).toISOString() }),
    },
  };
  return refusal(429, 'RESOURCE_EXHAUSTED', 'Requested resources have already been exported.', [info]);
}

function initiate(grant: Grant): Response {
  const { startedAt } = grant;
  if (startedAt !== null && (grant.access === 'one-time' || Date.now() < startedAt + DAY_MS)) return tooSoon(grant, startedAt);
  grant.startedAt = Date.now();
  return json(200, { archiveJobId: addJob(grant, 0), accessType: grant.access === 'one-time' ? 'ACCESS_TYPE_ONE_TIME' : 'ACCESS_TYPE_TIME_BASED' });
}

function onJob(grant: Grant, id: string, action: 'retry' | 'state'): Response {
  const job = grant.jobs.get(id);
  if (!job) return refusal(404, 'NOT_FOUND', 'Archive job not found.');
  if (action === 'state') return json(200, { name: `archiveJobs/${id}/portabilityArchiveState`, state: job.state, ...(job.urls.length > 0 ? { urls: job.urls } : {}) });
  if (job.state !== 'FAILED' || job.retries >= RETRIES_MAX) return refusal(400, 'FAILED_PRECONDITION', 'This archive job cannot be retried.');
  return json(200, { archiveJobId: addJob(grant, job.retries + 1) });
}

function revoke(grant: Grant): Response {
  grant.revoked = true;
  return json(200, {});
}

/** A reset revokes too, takes the earlier archives away and lets the videos be exported again. */
function reset(grant: Grant): Response {
  grant.jobs.clear();
  grant.startedAt = null;
  return revoke(grant);
}

function answer(grant: Grant, url: URL, init: RequestInit): Response {
  if (url.pathname === '/token') return tokens(grant, new URLSearchParams(String(init.body)));
  if (url.pathname === '/revoke') return revoke(grant);
  if (grant.revoked) return refusal(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.');
  if (url.pathname === '/v1/authorization:reset') return reset(grant);
  if (url.pathname === '/v1/portabilityArchive:initiate') return initiate(grant);
  const [, id = '', retry] = /^\/v1\/archiveJobs\/([^/:]+)(?:(:retry)|\/portabilityArchiveState)$/.exec(url.pathname) ?? [];
  return onJob(grant, decodeURIComponent(id), retry ? 'retry' : 'state');
}

export function standInGoogle({ access = 'time-based' }: StandInOptions = {}) {
  const calls: StandInCall[] = [];
  const scripted: Response[] = [];
  const grant: Grant = { access, jobs: new Map(), revoked: false, seconds: MONTH_SECONDS, issued: 0, startedAt: null };

  return {
    calls,
    fetch: async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
      calls.push({ url: String(input), init });
      return scripted.shift() ?? answer(grant, new URL(String(input)), init);
    },
    /** The next call is answered with this, whatever it asks. */
    answerNext: (status: number, body: unknown, headers?: Record<string, string>): void => {
      scripted.push(json(status, body, headers));
    },
    /** A job ends: finished with its signed addresses, or failed or cancelled. */
    settle: (id: string, state: StandInState, urls: readonly string[] = []): void => {
      const job = grant.jobs.get(id);
      if (!job) throw new Error(`The stand-in has no job ${id}.`);
      job.state = state;
      job.urls = urls;
    },
    /** The person prolongs the grant to 180 days. */
    prolong: (): void => {
      grant.seconds = HALF_YEAR_SECONDS;
    },
  };
}
