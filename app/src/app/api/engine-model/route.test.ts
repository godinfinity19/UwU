import { beforeEach, describe, expect, it, vi } from 'vitest';

const ADDRESS = '203.0.113.7';
const gateway = vi.hoisted(() => ({
  answerHookAsk: vi.fn(),
  withinKnocks: vi.fn(),
  callerAddress: vi.fn(),
}));
vi.mock('@/lib/engine-model/gateway', () => ({ ...gateway, BODY_MAX_BYTES: 1000 }));

const { POST } = await import('./route');

/** A request as the route reads it: its headers, and a body read only through `formData`. */
function asked(headers: Record<string, string>, body: FormData | Error = new FormData()): { request: Request; formData: ReturnType<typeof vi.fn> } {
  const formData = vi.fn(async () => {
    if (body instanceof Error) throw body;
    return body;
  });
  return { request: { headers: new Headers(headers), formData } as unknown as Request, formData };
}

beforeEach(() => {
  gateway.answerHookAsk.mockReset();
  gateway.withinKnocks.mockReset().mockResolvedValue(true);
  gateway.callerAddress.mockReset().mockReturnValue(ADDRESS);
});

describe('the model gateway\'s route (ADR-166)', () => {
  it('refuses a body whose length it is not told, or is told in a form it does not read, before it reads anything', async () => {
    const unread: Record<string, string>[] = [{}, { 'content-length': 'abc' }, { 'content-length': '-1' }, { 'content-length': '1e3' }, { 'content-length': '' }];
    for (const headers of unread) {
      const { request, formData } = asked(headers);

      const answer = await POST(request);
      expect(answer.status).toBe(411);
      expect(await answer.json()).toEqual({ refused: 'length' });
      expect(formData).not.toHaveBeenCalled();
    }
    expect(gateway.withinKnocks).not.toHaveBeenCalled();
  });

  it('refuses a body larger than any ask before it counts or reads it', async () => {
    const { request, formData } = asked({ 'content-length': '1001' });
    const answer = await POST(request);
    expect(answer.status).toBe(413);
    expect(await answer.json()).toEqual({ refused: 'too-large' });
    expect(formData).not.toHaveBeenCalled();
    expect(gateway.withinKnocks).not.toHaveBeenCalled();
  });

  it('counts every address\'s knocks before it reads a body, a pass or no pass', async () => {
    gateway.withinKnocks.mockResolvedValue(false);
    const { request, formData } = asked({ 'content-length': '1000', 'cf-connecting-ip': ADDRESS });
    const answer = await POST(request);
    expect(answer.status).toBe(429);
    expect(await answer.json()).toEqual({ refused: 'knocks' });
    expect(gateway.callerAddress).toHaveBeenCalledWith(request.headers);
    expect(gateway.withinKnocks).toHaveBeenCalledWith(ADDRESS);
    expect(formData).not.toHaveBeenCalled();
  });

  it('says a body it cannot read is unreadable, and asks the gateway nothing', async () => {
    const { request } = asked({ 'content-length': '10' }, new TypeError('not multipart'));
    const answer = await POST(request);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ refused: 'unreadable' });
    expect(gateway.answerHookAsk).not.toHaveBeenCalled();
  });

  it('hands a readable ask to the gateway and answers what it said, never to be cached', async () => {
    const form = new FormData();
    form.set('shape', 'hook');
    gateway.answerHookAsk.mockResolvedValue({ status: 200, body: { n: 2, hook: 'ساب شغله ليه؟', destination: '', language: 'ar', held: null, peak: null } });
    const answer = await POST(asked({ 'content-length': '512' }, form).request);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(await answer.json()).toEqual({ n: 2, hook: 'ساب شغله ليه؟', destination: '', language: 'ar', held: null, peak: null });
    expect(gateway.answerHookAsk).toHaveBeenCalledWith(form);
  });
});
