import { beforeEach, describe, expect, it, vi } from 'vitest';

const ADDRESS = '203.0.113.7';
const gateway = vi.hoisted(() => ({
  answerModelAsk: vi.fn(),
  withinKnocks: vi.fn(),
}));
const address = vi.hoisted(() => ({ callerAddress: vi.fn() }));
vi.mock('@/lib/engine-model/gateway', () => ({ ...gateway, BODY_MAX_BYTES: 1000 }));
vi.mock('@/lib/net/caller-address', () => address);

const { POST } = await import('./route');

/** A request as an engine sends it: a form, and the length it says. */
const asked = (headers: Record<string, string>, body: FormData | string = new FormData()): Request =>
  new Request('https://dashboard.example.com/api/engine-model', { method: 'POST', headers, body });

beforeEach(() => {
  gateway.answerModelAsk.mockReset();
  gateway.withinKnocks.mockReset().mockResolvedValue(true);
  address.callerAddress.mockReset().mockReturnValue(ADDRESS);
});

describe('the model gateway\'s route (ADR-166, ADR-167)', () => {
  it('refuses a body whose length it is not told, or is told in a form it does not read, before it reads anything', async () => {
    const unread: Record<string, string>[] = [{}, { 'content-length': 'abc' }, { 'content-length': '-1' }, { 'content-length': '1e3' }, { 'content-length': '' }];
    for (const headers of unread) {
      const request = asked(headers);
      const answer = await POST(request);
      expect(answer.status).toBe(411);
      expect(await answer.json()).toEqual({ refused: 'length' });
      expect(request.bodyUsed).toBe(false);
    }
    expect(gateway.withinKnocks).not.toHaveBeenCalled();
  });

  it('refuses a body larger than any ask before it counts or reads it', async () => {
    const request = asked({ 'content-length': '1001' });
    const answer = await POST(request);
    expect(answer.status).toBe(413);
    expect(await answer.json()).toEqual({ refused: 'too-large' });
    expect(request.bodyUsed).toBe(false);
    expect(gateway.withinKnocks).not.toHaveBeenCalled();
  });

  it('counts every address\'s knocks before it reads a body, a pass or no pass', async () => {
    gateway.withinKnocks.mockResolvedValue(false);
    const request = asked({ 'content-length': '1000', 'cf-connecting-ip': ADDRESS });
    const answer = await POST(request);
    expect(answer.status).toBe(429);
    expect(await answer.json()).toEqual({ refused: 'knocks' });
    expect(address.callerAddress).toHaveBeenCalledWith(request.headers);
    expect(gateway.withinKnocks).toHaveBeenCalledWith(ADDRESS);
    expect(request.bodyUsed).toBe(false);
  });

  it('says a body it cannot read is unreadable, and asks the gateway nothing', async () => {
    const answer = await POST(asked({ 'content-length': '10' }, 'no form'));
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ refused: 'unreadable' });
    expect(gateway.answerModelAsk).not.toHaveBeenCalled();
  });

  it('hands a readable ask to the gateway and answers what it said, never to be cached', async () => {
    const form = new FormData();
    form.set('shape', 'hook');
    gateway.answerModelAsk.mockResolvedValue({ status: 200, body: { n: 2, hook: 'ساب شغله ليه؟', destination: '', language: 'ar', held: null, peak: null } });
    const answer = await POST(asked({ 'content-length': '512' }, form));
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(await answer.json()).toEqual({ n: 2, hook: 'ساب شغله ليه؟', destination: '', language: 'ar', held: null, peak: null });
    expect([...gateway.answerModelAsk.mock.calls[0]?.[0].entries()]).toEqual([['shape', 'hook']]);
  });

  it('answers a painted scene as the picture itself, its type said and nothing sniffed, never to be cached', async () => {
    const scene = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);
    gateway.answerModelAsk.mockResolvedValue({ status: 200, picture: { bytes: scene, type: 'image/png' } });
    const answer = await POST(asked({ 'content-length': '512' }));
    expect(answer.status).toBe(200);
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      'cache-control': 'no-store', 'content-type': 'image/png', 'content-length': '9', 'x-content-type-options': 'nosniff',
    });
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(scene);
  });
});
