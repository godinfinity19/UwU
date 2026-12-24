import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { exchangePortabilityCode, startExport, readExportState, retryExport, resetPortabilityAuthorization, revokePortabilityGrant, isExportLimit } = await import('.');
const { standInGoogle } = await import('./stand-in');

const NOW = Date.parse('2026-12-24T06:00:00.000Z');
const TOMORROW = Date.parse('2026-12-25T06:00:00.000Z');
const TOKEN = 'access-1';
const ADDRESS = 'https://storage.googleapis.com/dataportability-archive/1.zip?X-Goog-Signature=abc';

function google(options: Parameters<typeof standInGoogle>[0] = {}) {
  const stand = standInGoogle(options);
  vi.stubGlobal('fetch', stand.fetch);
  return stand;
}

/** An export already started, as `job-1`. */
async function started(options: Parameters<typeof standInGoogle>[0] = {}) {
  const stand = google(options);
  await startExport(TOKEN);
  return stand;
}

/** A new consent of the same person. */
const exchange = () => exchangePortabilityCode({ app: { clientId: 'id', clientSecret: 'words' }, redirectUri: 'https://dashboard.example.com/back', code: '4/abc', verifier: 'v'.repeat(43), nowMs: Date.now() });

/** The refusal of a repeated export as Google's pages show it. */
const tooSoon = (status: string, metadata: Record<string, string>, reason = 'RESOURCE_EXHAUSTED_TIME_BASED') => ({
  error: {
    code: 429,
    message: 'Requested resources have already been exported.',
    status,
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'dataportability.googleapis.com', metadata }],
  },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('starting an export', () => {
  it('asks for the public videos with the person’s token and answers the job and the access the grant gives', async () => {
    const stand = google();
    expect(await startExport(TOKEN)).toEqual({ ok: true, value: { jobId: 'job-1', access: 'time-based' } });
    expect(stand.calls).toHaveLength(1);
    expect(stand.calls[0]?.url).toBe('https://dataportability.googleapis.com/v1/portabilityArchive:initiate');
    expect(stand.calls[0]?.init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { authorization: 'Bearer access-1' } });
    expect(JSON.parse(String(stand.calls[0]?.init.body))).toEqual({ resources: ['youtube.public_videos'] });
  });

  it('says when the grant allows one export only', async () => {
    google({ access: 'one-time' });
    expect(await startExport(TOKEN)).toMatchObject({ ok: true, value: { access: 'one-time' } });
  });

  it.each(['ACCESS_TYPE_NEW', 'A'.repeat(5000), null, 7])('keeps the job whatever access Google names that its pages do not (%#)', async (accessType) => {
    google().answerNext(200, { archiveJobId: 'job-7', accessType });
    expect(await startExport(TOKEN)).toEqual({ ok: true, value: { jobId: 'job-7', access: null } });
  });

  it.each([
    ['no job', {}],
    ['a job id too long', { archiveJobId: 'j'.repeat(257) }],
    ['a job id that would leave its place in the path', { archiveJobId: '..' }],
    ['a job id no path can carry', { archiveJobId: 'job-\ud800' }],
  ])('reads %s as a malformed answer', async (_, body) => {
    google().answerNext(200, body);
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('never sends a start twice when its answer is lost, since the second would be refused as too soon', async () => {
    const send = vi.fn(async () => {
      throw new TypeError('connection reset');
    });
    vi.stubGlobal('fetch', send);
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'unreachable' } });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('a start Google refuses', () => {
  it('says when the next export may start, and which jobs were started, inside 24 hours of the last', async () => {
    await started();
    vi.setSystemTime(NOW + 60_000);
    const again = await startExport(TOKEN);
    expect(again).toEqual({
      ok: false,
      error: { kind: 'limit', detail: 'Requested resources have already been exported.', retryAt: TOMORROW, access: 'time-based', previousJobIds: ['job-1'] },
    });
    expect(!again.ok && isExportLimit(again.error)).toBe(true);
  });

  it('reads the same refusal under the status FAILED_PRECONDITION, which one of Google’s pages gives it', async () => {
    google().answerNext(400, tooSoon('FAILED_PRECONDITION', { timestamp_after_24hrs: '2026-12-25T06:00:00Z', previous_job_ids: 'job-1,job-2' }));
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'limit', retryAt: TOMORROW, access: 'time-based', previousJobIds: ['job-1', 'job-2'] } });
  });

  it('waits the page’s 24 hours when the time Google names cannot be read', async () => {
    google().answerNext(429, tooSoon('RESOURCE_EXHAUSTED', { timestamp_after_24hrs: 'soon' }));
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'limit', retryAt: TOMORROW, previousJobIds: [] } });
  });

  it.each([
    ['ids too many to read', { previous_job_ids: 'j '.repeat(10_000) }],
    ['a time too long to read', { timestamp_after_24hrs: '2'.repeat(65) }],
  ])('is still known with %s', async (_, metadata) => {
    google().answerNext(429, tooSoon('RESOURCE_EXHAUSTED', metadata));
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'limit', retryAt: TOMORROW, access: 'time-based', previousJobIds: [] } });
  });

  it('names every job of a grant that exported once a day for its 180 days', async () => {
    const jobs = Array.from({ length: 180 }, () => crypto.randomUUID());
    google().answerNext(429, tooSoon('RESOURCE_EXHAUSTED', { previous_job_ids: jobs.join(',') }));
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { access: 'time-based', previousJobIds: jobs } });
  });

  it('never waits longer than the page’s 24 hours, whatever time Google names', async () => {
    google().answerNext(429, tooSoon('RESOURCE_EXHAUSTED', { timestamp_after_24hrs: '9999-12-31T00:00:00Z' }));
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'limit', retryAt: TOMORROW } });
  });

  it.each([
    ['in brackets', '[job-1 job-2]'],
    ['as a JSON list', '["job-1", "job-2"]'],
    ['beside what is no job id', `.., job-1, ${'j'.repeat(257)}, job-2`],
  ])('reads the jobs already started %s', async (_, previous_job_ids) => {
    google().answerNext(429, tooSoon('RESOURCE_EXHAUSTED', { previous_job_ids }));
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { previousJobIds: ['job-1', 'job-2'] } });
  });

  it('starts the next one at the time the refusal named, and not a moment before', async () => {
    await started();
    vi.setSystemTime(TOMORROW - 1);
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'limit', retryAt: TOMORROW } });
    vi.setSystemTime(TOMORROW);
    expect(await startExport(TOKEN)).toMatchObject({ ok: true, value: { jobId: 'job-2' } });
  });

  it('names no time for a one-time grant already used, which only a reset and a new consent can free', async () => {
    await started({ access: 'one-time' });
    vi.setSystemTime(TOMORROW + 60_000);
    const again = await startExport(TOKEN);
    expect(again).toEqual({
      ok: false,
      error: { kind: 'limit', detail: 'Requested resources have already been exported.', access: 'one-time', previousJobIds: ['job-1'] },
    });
  });

  it('reads any other 429 as a plain limit, with the wait its header names', async () => {
    google().answerNext(429, { error: { code: 429, message: 'Too many requests.', status: 'RESOURCE_EXHAUSTED' } }, { 'retry-after': '30' });
    const answer = await startExport(TOKEN);
    expect(answer).toEqual({ ok: false, error: { kind: 'limit', detail: 'Too many requests.', retryAt: NOW + 30_000 } });
    expect(!answer.ok && isExportLimit(answer.error)).toBe(false);
  });

  const ERROR = tooSoon('FAILED_PRECONDITION', {}).error;
  const DETAIL = ERROR.details[0];

  it.each([
    ['another API’s refusal', { details: [{ ...DETAIL, domain: 'googleapis.com' }] }],
    ['a message too long', { message: 'm'.repeat(2001) }],
    ['more details than an answer holds', { details: Array.from({ length: 21 }, () => DETAIL) }],
  ])('does not take %s for this API’s used-up export', async (_, change) => {
    google().answerNext(400, { error: { ...ERROR, ...change } });
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'rejected', status: 400 } });
  });

  it('reads an unticked scope as a permission', async () => {
    google().answerNext(403, { error: { code: 403, message: 'The requested resources are not authorized by the OAuth token.', status: 'PERMISSION_DENIED' } });
    expect(await startExport(TOKEN)).toEqual({ ok: false, error: { kind: 'permission', detail: 'The requested resources are not authorized by the OAuth token.' } });
  });
});

describe('asking how an export is', () => {
  it('answers in progress with no addresses, then complete with the signed ones', async () => {
    const stand = await started();
    expect(await readExportState(TOKEN, 'job-1')).toEqual({ ok: true, value: { state: 'in-progress', urls: [] } });
    stand.settle('job-1', 'COMPLETE', [ADDRESS]);
    expect(await readExportState(TOKEN, 'job-1')).toEqual({ ok: true, value: { state: 'complete', urls: [ADDRESS] } });
    expect(stand.calls.at(-1)?.url).toBe('https://dataportability.googleapis.com/v1/archiveJobs/job-1/portabilityArchiveState');
    expect(stand.calls.at(-1)?.init).toMatchObject({ method: 'GET', redirect: 'manual', headers: { authorization: 'Bearer access-1' } });
  });

  it.each([
    ['FAILED', 'failed'],
    ['CANCELLED', 'cancelled'],
  ] as const)('answers a %s job as %s', async (theirs, ours) => {
    const stand = await started();
    stand.settle('job-1', theirs);
    expect(await readExportState(TOKEN, 'job-1')).toEqual({ ok: true, value: { state: ours, urls: [] } });
  });

  it('keeps a job id from leaving its own place in the path', async () => {
    const stand = google();
    await readExportState(TOKEN, '../authorization:reset?x=');
    expect(stand.calls[0]?.url).toBe('https://dataportability.googleapis.com/v1/archiveJobs/..%2Fauthorization%3Areset%3Fx%3D/portabilityArchiveState');
  });

  it.each([
    ['the unused state', { state: 'STATE_UNSPECIFIED' }],
    ['an unknown state', { state: 'PAUSED' }],
    ['an address that is not https', { state: 'COMPLETE', urls: ['http://storage.googleapis.com/a.zip'] }],
    ['an address too long', { state: 'COMPLETE', urls: [`https://storage.googleapis.com/${'a'.repeat(4096)}`] }],
    ['too many addresses', { state: 'COMPLETE', urls: Array.from({ length: 501 }, () => ADDRESS) }],
  ])('reads %s as a malformed answer', async (_, body) => {
    google().answerNext(200, body);
    expect(await readExportState(TOKEN, 'job-1')).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('reads a job Google does not know as rejected', async () => {
    google();
    expect(await readExportState(TOKEN, 'job-9')).toMatchObject({ ok: false, error: { kind: 'rejected', status: 404 } });
  });
});

describe('trying a failed export again', () => {
  it('starts a new job, three times at most', async () => {
    const stand = await started();
    for (const [failed, next] of [['job-1', 'job-2'], ['job-2', 'job-3'], ['job-3', 'job-4']] as const) {
      stand.settle(failed, 'FAILED');
      expect(await retryExport(TOKEN, failed)).toEqual({ ok: true, value: { jobId: next } });
    }
    stand.settle('job-4', 'FAILED');
    expect(await retryExport(TOKEN, 'job-4')).toMatchObject({ ok: false, error: { kind: 'rejected' } });
    expect(stand.calls[1]?.url).toBe('https://dataportability.googleapis.com/v1/archiveJobs/job-1:retry');
    expect(stand.calls[1]?.init).toMatchObject({ method: 'POST', body: undefined });
  });

  it('is rejected for a job that has not failed', async () => {
    await started();
    expect(await retryExport(TOKEN, 'job-1')).toMatchObject({ ok: false, error: { kind: 'rejected', status: 400 } });
  });
});

describe('resetting the authorization', () => {
  it('ends the grant, and its token is read as expired afterwards', async () => {
    const stand = await started();
    expect(await resetPortabilityAuthorization(TOKEN)).toEqual({ ok: true, value: undefined });
    expect(stand.calls[1]?.url).toBe('https://dataportability.googleapis.com/v1/authorization:reset');
    expect(stand.calls[1]?.init).toMatchObject({ method: 'POST', body: undefined });
    expect(await readExportState(TOKEN, 'job-1')).toMatchObject({ ok: false, error: { kind: 'expired' } });
  });

  it('frees the videos for another export after a new consent, which a revoked grant alone does not', async () => {
    await started();
    await revokePortabilityGrant('refresh-1');
    await exchange();
    expect(await startExport(TOKEN)).toMatchObject({ ok: false, error: { kind: 'limit', access: 'time-based' } });
    await resetPortabilityAuthorization(TOKEN);
    await exchange();
    expect(await startExport(TOKEN)).toMatchObject({ ok: true });
  });
});
