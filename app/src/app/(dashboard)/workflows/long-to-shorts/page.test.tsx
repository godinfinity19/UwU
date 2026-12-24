import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Page from './page';

/** The country the request came from, as Cloudflare's `cf-ipcountry` header says it; null sends no header. */
const request = vi.hoisted(() => ({ country: null as string | null, orgId: null as string | null }));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(request.country === null ? {} : { 'cf-ipcountry': request.country }),
}));
vi.mock('server-only', () => ({}));
const listed = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/google-way', () => ({ readListed: listed.read }));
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

describe('the Long to Shorts page and the way back from Google', () => {
  const ORG = '9180f8c4-ea4e-4b30-93c4-129b8880d3ce';
  const ROW = '55555555-5555-4555-8555-555555555555';
  const LISTED = { rowId: ROW, videoId: 'dQw4w9WgXcQ', accountId: 'a', title: 'A talk', picture: '/p', seconds: 60 };
  const propsFor = async (params: Record<string, string>): Promise<Record<string, unknown>> => {
    request.orgId = ORG;
    request.country = 'EG';
    return (await Page({ searchParams: Promise.resolve(params) })).props.children.props;
  };

  beforeEach(() => {
    vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`);
    listed.read.mockReset().mockResolvedValue({ ...LISTED, channelId: 'UC', publicAt: 'x' });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('says how it went and holds the picked video, and no more of its row than the field shows', async () => {
    expect((await propsFor({ google: 'given', video: ROW })).back).toEqual({ outcome: 'given', picked: LISTED });
    expect(listed.read).toHaveBeenCalledWith(ORG, ROW);
  });

  it.each([
    ['a word that is not ours', { google: 'anything', video: ROW }, null],
    ['no word at all', { video: ROW }, null],
    ['a video that is no id', { google: 'denied', video: 'x' }, { outcome: 'denied', picked: null }],
  ])('takes %s for what it is', async (_what, params, back) => {
    expect((await propsFor(params as Record<string, string>)).back).toEqual(back);
    expect(listed.read).not.toHaveBeenCalled();
  });

  it('holds no video the workspace’s lists do not', async () => {
    listed.read.mockResolvedValue(null);
    expect((await propsFor({ google: 'failed', video: ROW })).back).toEqual({ outcome: 'failed', picked: null });
  });

  it('says nothing while the way is shut, and offers the way to a workspace that tries it from any country', async () => {
    expect((await propsFor({})).inside).toBe(true);
    vi.stubEnv('DOOR_TRIALS', `takeout:${ORG}`);
    expect(await propsFor({ google: 'given', video: ROW })).toMatchObject({ back: null, inside: false });
  });
});
