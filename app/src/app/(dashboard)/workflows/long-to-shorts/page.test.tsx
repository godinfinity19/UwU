import { beforeEach, describe, expect, it, vi } from 'vitest';

import Page from './page';

/** The country the request came from, as Cloudflare's `cf-ipcountry` header says it; null sends no header. */
const request = vi.hoisted(() => ({ country: null as string | null }));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(request.country === null ? {} : { 'cf-ipcountry': request.country }),
}));
vi.mock('../../engines/access', () => ({ session: async () => ({ ok: false, key: 'x' }) }));
vi.mock('@/lib/publishing/run-publishing', () => ({ readPublishedByRun: vi.fn() }));
vi.mock('./long-to-shorts-view', () => ({ LongToShortsView: () => null }));

const insideFor = async (country: string | null): Promise<boolean> => {
  request.country = country;
  const element = await Page({ searchParams: Promise.resolve({}) });
  return element.props.inside as boolean;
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
