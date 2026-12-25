import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { describe, expect, it } from 'vitest';

import type { PublishRequest } from '@/lib/publishing/options/types';

import { defaultFacebook, defaultInstagram, defaultPinterest, defaultVimeo } from './draft';
import { type DraftAccount } from '@/lib/publishing/draft';
import { groupedAccounts, inSends, overallOf, pressGate, progressOf, RESEND_WAITS_MS, sendUntilAnswered, sentOf, unansweredAnswer, verdictOf, type FailedTry, type Sent } from './send-model';

const PAGE = '11111111-1111-4111-8111-111111111111';
const INSTAGRAM = '22222222-2222-4222-8222-222222222222';
const PINS = '33333333-3333-4333-8333-333333333333';
const MORE_PINS = '44444444-4444-4444-8444-444444444444';

const account = (id: string, platform: DraftAccount['platform'], pairedWith: string | null = null): DraftAccount => ({ id, platform, name: platform, blocked: null, pairedWith });

const ACCOUNTS = [account(PAGE, 'facebook'), account(INSTAGRAM, 'instagram', PAGE), account(PINS, 'pinterest'), account(MORE_PINS, 'pinterest')];

const REQUEST: PublishRequest = {
  runId: '99999999-9999-4999-8999-999999999999',
  clip: 1,
  accountIds: [PAGE, INSTAGRAM, PINS],
  when: { mode: 'now' },
  facebook: { ...defaultFacebook(), title: 'A Reel' },
  instagram: { ...defaultInstagram(), caption: 'A caption' },
  youtube: null,
  tiktok: null,
  snapchat: null,
  x: null,
  pinterest: { ...defaultPinterest(), title: 'A Pin', boards: { [PINS]: '549755885175', [MORE_PINS]: '549755885176' } },
  vimeo: null,
};

/** One request for each account, as the window sends them when a request holds one account. */
const perAccount = (request: PublishRequest, accounts: readonly DraftAccount[]) =>
  inSends(request, accounts, { width: 1 }).map((send) => ({ accountId: send.accounts[0]?.id, request: send.request }));

describe('one request for each account, so each answers on its own', () => {
  it('sends each account its own platform’s words and nobody else’s', () => {
    const [page, instagram, pins] = perAccount(REQUEST, ACCOUNTS);
    expect(page?.request).toMatchObject({ accountIds: [PAGE], facebook: { title: 'A Reel' }, instagram: null, pinterest: null });
    expect(instagram?.request).toMatchObject({ accountIds: [INSTAGRAM], facebook: null, instagram: { caption: 'A caption' }, pinterest: null });
    expect(pins?.request).toMatchObject({ accountIds: [PINS], facebook: null, instagram: null });
  });

  it('keeps the order the accounts were chosen in, and the clip, the run and the time', () => {
    const parts = perAccount(REQUEST, ACCOUNTS);
    expect(parts.map((part) => part.accountId)).toEqual([PAGE, INSTAGRAM, PINS]);
    for (const part of parts) expect(part.request).toMatchObject({ runId: REQUEST.runId, clip: 1, when: { mode: 'now' } });
  });

  it('sends a Pinterest account its own board alone', () => {
    const pins = perAccount(REQUEST, ACCOUNTS).find((part) => part.accountId === PINS);
    expect(pins?.request.pinterest?.boards).toEqual({ [PINS]: '549755885175' });
  });

  it('sends a Vimeo account its own video’s options, and nobody else Vimeo’s (ADR-136)', () => {
    const VIDEO = '66666666-6666-4666-8666-666666666666';
    const request = { ...REQUEST, accountIds: [PAGE, VIDEO], vimeo: { ...defaultVimeo(), name: 'A video' } };
    const [page, video] = perAccount(request, [...ACCOUNTS, account(VIDEO, 'vimeo')]);
    expect(page?.request.vimeo).toBeNull();
    expect(video?.request).toMatchObject({ accountIds: [VIDEO], facebook: null, instagram: null, pinterest: null, vimeo: { name: 'A video' } });
  });

  it('leaves out an account the window does not know', () => {
    const parts = perAccount({ ...REQUEST, accountIds: [PAGE, '55555555-5555-4555-8555-555555555555'] }, ACCOUNTS);
    expect(parts.map((part) => part.accountId)).toEqual([PAGE]);
  });

  it('sends a story’s account its own platform’s story choices alone (StoryX)', () => {
    const stories = { facebook: { aiLabel: true }, instagram: { aiLabel: false } };
    const request = { ...REQUEST, accountIds: [PAGE, INSTAGRAM], facebook: null, instagram: null, pinterest: null, stories };
    const [page, instagram] = perAccount(request, ACCOUNTS);
    expect(page?.request.stories).toEqual({ facebook: { aiLabel: true }, instagram: null });
    expect(instagram?.request.stories).toEqual({ facebook: null, instagram: { aiLabel: false } });
  });

  it('adds no story choices to a clip’s request', () => {
    for (const part of perAccount(REQUEST, ACCOUNTS)) expect(part.request.stories ?? null).toBeNull();
  });
});

describe('how many accounts one request carries', () => {
  it('is one unless told otherwise: the server uploads one clip at a time (BUG-60)', () => {
    const sends = inSends({ ...REQUEST, accountIds: [PAGE, INSTAGRAM, PINS, MORE_PINS] }, ACCOUNTS);
    expect(sends.map((send) => send.accounts.map((account) => account.id))).toEqual([[PAGE], [INSTAGRAM], [PINS], [MORE_PINS]]);
  });
});

describe('a few accounts in one request, when a request may carry more (proposal 6)', () => {
  /** A width the window does not use today (ADR-170): the shape a measured wider one would take. */
  const WIDE = 3;
  const sendsOf = (request: PublishRequest, fits?: (platforms: ReadonlySet<string>) => boolean) =>
    inSends(request, ACCOUNTS, fits ? { width: WIDE, fits } : { width: WIDE }).map((send) => send.accounts.map((account) => account.id));

  it('sends three accounts a request, in the order they were chosen', () => {
    expect(sendsOf({ ...REQUEST, accountIds: [PAGE, INSTAGRAM, PINS, MORE_PINS] })).toEqual([[PAGE, INSTAGRAM, PINS], [MORE_PINS]]);
  });

  it('carries each request its own accounts’ platforms and boards, and nobody else’s', () => {
    const [first, second] = inSends({ ...REQUEST, accountIds: [PAGE, INSTAGRAM, PINS, MORE_PINS] }, ACCOUNTS, { width: WIDE });
    expect(first?.request).toMatchObject({ accountIds: [PAGE, INSTAGRAM, PINS], facebook: { title: 'A Reel' }, instagram: { caption: 'A caption' } });
    expect(first?.request.pinterest?.boards).toEqual({ [PINS]: '549755885175' });
    expect(second?.request).toMatchObject({ accountIds: [MORE_PINS], facebook: null, instagram: null });
    expect(second?.request.pinterest?.boards).toEqual({ [MORE_PINS]: '549755885176' });
  });

  it('starts a new request before an account whose platform’s covers would not fit in it', () => {
    const notBoth = (platforms: ReadonlySet<string>) => !(platforms.has('facebook') && platforms.has('pinterest'));
    expect(sendsOf({ ...REQUEST, accountIds: [PAGE, INSTAGRAM, PINS, MORE_PINS] }, notBoth)).toEqual([[PAGE, INSTAGRAM], [PINS, MORE_PINS]]);
  });

  it('still sends an account whose covers do not fit even alone, alone', () => {
    expect(sendsOf(REQUEST, () => false)).toEqual([[PAGE], [INSTAGRAM], [PINS]]);
  });

  it('sends a story’s accounts in one request with each platform’s own story choices (StoryX)', () => {
    const stories = { facebook: { aiLabel: true }, instagram: { aiLabel: false } };
    const [send] = inSends({ ...REQUEST, accountIds: [PAGE, INSTAGRAM], facebook: null, instagram: null, pinterest: null, stories }, ACCOUNTS, { width: WIDE });
    expect(send?.request).toMatchObject({ accountIds: [PAGE, INSTAGRAM], stories });
  });
});

describe('how one account’s request ended, read from the action’s answer', () => {
  it('is its platform’s word when the answer names the account', () => {
    const answer = { ok: true as const, value: { outcomes: [{ accountId: PAGE, status: 'processing' as const, key: null }] } };
    expect(sentOf(answer, PAGE)).toEqual({ kind: 'answered', status: 'processing', key: null });
  });

  it('is a refusal, with its words, when the request itself was refused', () => {
    expect(sentOf({ ok: false, key: 'pub.err.noOptions' }, PAGE)).toEqual({ kind: 'refused', key: 'pub.err.noOptions', params: undefined });
  });

  it('is silent when no answer came, or one came that does not name the account', () => {
    expect(sentOf(null, PAGE)).toEqual({ kind: 'silent' });
    expect(sentOf({ ok: true, value: { outcomes: [] } }, PAGE)).toEqual({ kind: 'silent' });
  });
});

describe('how one account’s publication stands', () => {
  it('is done when it is up, kept as a draft, or waiting for its time', () => {
    for (const status of ['published', 'draft', 'scheduled'] as const) expect(verdictOf({ kind: 'answered', status, key: null })).toBe('done');
  });

  it('is moving while its platform still holds it', () => {
    for (const status of ['uploading', 'processing', 'testing'] as const) expect(verdictOf({ kind: 'answered', status, key: null })).toBe('moving');
  });

  it('is failed when its platform refused it, when the request was refused, and when no answer came', () => {
    expect(verdictOf({ kind: 'answered', status: 'failed', key: 'pub.err.rejected' })).toBe('failed');
    expect(verdictOf({ kind: 'refused', key: 'err.invalid' })).toBe('failed');
    expect(verdictOf({ kind: 'silent' })).toBe('failed');
  });

  it('asks for a look when it went but came back with a note', () => {
    expect(verdictOf({ kind: 'answered', status: 'processing', key: 'pub.err.limit' })).toBe('attention');
    expect(verdictOf({ kind: 'answered', status: 'published', key: 'pub.err.limit' })).toBe('attention');
  });
});

describe('how the whole sending went', () => {
  const sent = (...kinds: Sent[]): readonly Sent[] => kinds;
  const up: Sent = { kind: 'answered', status: 'published', key: null };
  const moving: Sent = { kind: 'answered', status: 'processing', key: null };
  const refused: Sent = { kind: 'answered', status: 'failed', key: 'pub.err.rejected' };

  it('went well when every account took the clip', () => {
    expect(overallOf(sent(up, moving))).toBe('ok');
  });

  it('needs a look when some took it and some did not, or one came back with a note', () => {
    expect(overallOf(sent(up, refused))).toBe('review');
    expect(overallOf(sent(up, { kind: 'answered', status: 'published', key: 'pub.err.limit' }))).toBe('review');
  });

  it('failed when no account took it', () => {
    expect(overallOf(sent(refused, { kind: 'silent' }))).toBe('failed');
    expect(overallOf(sent())).toBe('failed');
  });
});

describe('how far the sending is', () => {
  it('is the share of accounts that have answered', () => {
    expect(progressOf(0, 4)).toBe(0);
    expect(progressOf(1, 4)).toBe(0.25);
    expect(progressOf(4, 4)).toBe(1);
  });

  it('is nothing for no accounts, and never past the whole', () => {
    expect(progressOf(0, 0)).toBe(0);
    expect(progressOf(5, 4)).toBe(1);
  });
});

describe('the accounts as the window stands them side by side', () => {
  it('stands an Instagram account with the Page it is linked to, the Page first', () => {
    const groups = groupedAccounts([account(INSTAGRAM, 'instagram', PAGE), account(PINS, 'pinterest'), account(PAGE, 'facebook')]);
    expect(groups.map((group) => group.map((member) => member.id))).toEqual([[PAGE, INSTAGRAM], [PINS]]);
  });

  it('leaves an account alone when what it is linked to is not there', () => {
    const groups = groupedAccounts([account(INSTAGRAM, 'instagram', PAGE), account(PINS, 'pinterest')]);
    expect(groups.map((group) => group.map((member) => member.id))).toEqual([[INSTAGRAM], [PINS]]);
  });
});

describe('a press while the one before it is still at work', () => {
  /** Work that ends only when the test says so, and counts how often it was started. */
  const slowWork = (): { work: () => Promise<void>; end: () => void; started: () => number } => {
    let count = 0;
    let finish: () => void = () => undefined;
    return {
      work: () => {
        count += 1;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
      end: () => finish(),
      started: () => count,
    };
  };

  it('is ignored: two presses made together send the clip once', async () => {
    const gate = pressGate();
    const sending = slowWork();
    const first = gate.run(sending.work);
    const second = gate.run(sending.work);
    sending.end();
    await Promise.all([first, second]);
    expect(sending.started()).toBe(1);
  });

  it('is taken again once the work has ended', async () => {
    const gate = pressGate();
    const sending = slowWork();
    const first = gate.run(sending.work);
    sending.end();
    await first;
    const again = gate.run(sending.work);
    sending.end();
    await again;
    expect(sending.started()).toBe(2);
  });

  it('is taken again after work that failed, and the failure is not swallowed', async () => {
    const gate = pressGate();
    await expect(gate.run(() => Promise.reject(new Error('the frame could not be drawn')))).rejects.toThrow('the frame could not be drawn');
    const sending = slowWork();
    const again = gate.run(sending.work);
    sending.end();
    await again;
    expect(sending.started()).toBe(1);
  });
});

describe('a request that got no answer at all (BUG-59)', () => {
  const ANSWER = { ok: true as const, value: { outcomes: [] } };
  const REFUSED = { ok: false as const, key: 'err.forbidden' as const };

  /** Sends that end as the test lists them: an answer, or a request the network dropped; each takes 300 ms of a fake clock. */
  function sends(script: readonly ('answer' | 'refused' | 'dropped')[]) {
    let clock = 0;
    let sent = 0;
    const pauses: number[] = [];
    return {
      send: async () => {
        const step = script[sent];
        sent += 1;
        clock += 300;
        if (step === 'dropped') throw new TypeError('Failed to fetch');
        if (step === 'refused') return REFUSED;
        if (step === 'answer') return ANSWER;
        throw new Error('sent past the script');
      },
      pause: async (ms: number) => {
        pauses.push(ms);
        clock += ms;
      },
      now: () => clock,
      sent: () => sent,
      pauses,
    };
  }

  it('is answered at once most of the time, and nothing is paused or kept', async () => {
    const s = sends(['answer']);
    expect(await sendUntilAnswered(s.send, s)).toEqual({ answer: ANSWER, failed: [] });
    expect(s.sent()).toBe(1);
    expect(s.pauses).toEqual([]);
  });

  it('is sent again after a pause when it got no answer, since the server takes a clip once per account', async () => {
    const s = sends(['dropped', 'answer']);
    const settled = await sendUntilAnswered(s.send, s);
    expect(settled.answer).toEqual(ANSWER);
    expect(settled.failed).toHaveLength(1);
    expect(settled.failed[0]?.error).toBeInstanceOf(TypeError);
    expect(settled.failed[0]?.afterMs).toBe(300);
    expect(s.pauses).toEqual([RESEND_WAITS_MS[0]]);
  });

  it('is given up after its last pause, with every try that failed kept to be told', async () => {
    const s = sends(['dropped', 'dropped', 'dropped', 'answer']);
    const settled = await sendUntilAnswered(s.send, s);
    expect(settled.answer).toBeNull();
    expect(settled.failed).toHaveLength(RESEND_WAITS_MS.length + 1);
    expect(s.sent()).toBe(RESEND_WAITS_MS.length + 1);
    expect(s.pauses).toEqual([...RESEND_WAITS_MS]);
  });

  it('is never sent again after an answer, even a refusal: only silence is', async () => {
    const s = sends(['refused', 'answer']);
    expect(await sendUntilAnswered(s.send, s)).toEqual({ answer: REFUSED, failed: [] });
    expect(s.sent()).toBe(1);
  });

  it('is not sent again when no second try can cure it: a page from an earlier build waits for a reload', async () => {
    const s = sends(['dropped', 'answer']);
    const settled = await sendUntilAnswered(s.send, { ...s, mayRetry: () => false });
    expect(settled.answer).toBeNull();
    expect(settled.failed).toHaveLength(1);
    expect(s.sent()).toBe(1);
    expect(s.pauses).toEqual([]);
  });
});

describe('what a request no try answered leaves its accounts (BUG-59)', () => {
  const tried = (error: unknown): FailedTry => ({ afterMs: 120, error });
  const EARLIER_BUILD = new UnrecognizedActionError('Server Action "abc" was not found on the server.');

  it('leaves nothing to go on after the network: each account says to look before sending again', () => {
    expect(unansweredAnswer([tried(new TypeError('Failed to fetch'))])).toBeNull();
    expect(sentOf(unansweredAnswer([tried(new TypeError('Failed to fetch'))]), 'acc-1')).toEqual({ kind: 'silent' });
  });

  it('says the page is from an earlier build when that is why: such a request never reached code that knows it, so nothing went', () => {
    const answer = unansweredAnswer([tried(new TypeError('Failed to fetch')), tried(EARLIER_BUILD)]);
    expect(answer).toEqual({ ok: false, key: 'err.stale.body' });
    expect(verdictOf(sentOf(answer, 'acc-1'))).toBe('failed');
  });

  it('judges by the last try, the one the window was left with', () => {
    expect(unansweredAnswer([tried(EARLIER_BUILD), tried(new TypeError('Failed to fetch'))])).toBeNull();
  });

  it('has nothing to say when nothing failed', () => {
    expect(unansweredAnswer([])).toBeNull();
  });
});
