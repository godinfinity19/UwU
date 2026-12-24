import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Page from './page';

/** The country the request came from, as Cloudflare's `cf-ipcountry` header says it; null sends no header. */
const request = vi.hoisted(() => ({ country: null as string | null, orgId: null as string | null }));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(request.country === null ? {} : { 'cf-ipcountry': request.country }),
}));
vi.mock('server-only', () => ({}));
vi.mock('../../engines/access', () => ({ session: async () => (request.orgId === null ? { ok: false, key: 'x' } : { orgId: request.orgId }) }));
vi.mock('@/lib/publishing/run-publishing', () => ({ readPublishedByRun: async () => ({}) }));
vi.mock('./long-to-shorts-view', () => ({ LongToShortsView: () => null }));

const insideFor = async (country: string | null): Promise<boolean> => {
  request.country = country;
  const element = await Page({ searchParams: Promise.resolve({}) });
  return element.props.children.props.inside as boolean;
};

describe('the Long to Shorts page and the visitor’s country', () => {
  beforeEach(() => {
    request.country = null;
  });

  it('counts a visitor from one of the 29 as inside', async () => {
    expect(await insideFor('DE')).toBe(true);
  });

  it.each(['EG', 'XX', 'T1'])('counts %s as outside', async (country) => {
    expect(await insideFor(country)).toBe(false);
  });

  it('counts a request with no country header as outside', async () => {
    expect(await insideFor(null)).toBe(false);
  });
});

describe('the Long to Shorts page and a way its workspace tries first', () => {
  const TRIAL = '9180f8c4-ea4e-4b30-93c4-129b8880d3ce';
  const trialFor = async (orgId: string | null): Promise<unknown> => {
    request.orgId = orgId;
    return (await Page({ searchParams: Promise.resolve({}) })).props.trial;
  };

  beforeEach(() => vi.stubEnv('DOOR_TRIALS', `takeout:${TRIAL}`));
  afterEach(() => vi.unstubAllEnvs());

  it('opens it for that workspace', async () => {
    expect(await trialFor(TRIAL)).toEqual(['takeout']);
  });

  it('opens nothing for another workspace, nor for a person with none', async () => {
    expect(await trialFor('00000000-0000-4000-8000-000000000001')).toEqual([]);
    expect(await trialFor(null)).toEqual([]);
  });
});
