import { describe, expect, it } from 'vitest';

import { cardStateOf } from './history-model';

/**
 * How a video's card in History says where it stands (ADR-148, the owner's word of 2026-12-04): green where its clips
 * went out, yellow where they wait for the person (none sent yet, or one that did not go out), red where the run
 * failed, and the run's own word while it waits or works.
 */
describe('cardStateOf', () => {
  const nothing = { went: [], waiting: [], failed: 0 } as const;

  it('wears the run’s own word while it waits or works, or when it failed or was stopped', () => {
    expect(cardStateOf('queued', undefined)).toEqual({ tone: 'working', word: 'runs.status.queued' });
    expect(cardStateOf('running', undefined)).toEqual({ tone: 'working', word: 'runs.status.running' });
    expect(cardStateOf('failed', nothing)).toEqual({ tone: 'bad', word: 'runs.status.failed' });
    expect(cardStateOf('cancelled', undefined)).toEqual({ tone: 'quiet', word: 'runs.status.cancelled' });
  });

  it('wears the word it is handed while the run waits or works, and none once it ended', () => {
    expect(cardStateOf('running', undefined, 'runs.status.waitingFile')).toEqual({ tone: 'working', word: 'runs.status.waitingFile' });
    expect(cardStateOf('queued', undefined, 'runs.status.uploading')).toEqual({ tone: 'working', word: 'runs.status.uploading' });
    expect(cardStateOf('failed', nothing, 'runs.status.waitingFile')).toEqual({ tone: 'bad', word: 'runs.status.failed' });
  });

  it('asks for the person’s review when the clips are made and none was sent, or one did not go out', () => {
    expect(cardStateOf('succeeded', undefined)).toEqual({ tone: 'review', word: 'lts.card.review' });
    expect(cardStateOf('succeeded', nothing)).toEqual({ tone: 'review', word: 'lts.card.review' });
    expect(cardStateOf('succeeded', { went: ['instagram'], waiting: [], failed: 1 })).toEqual({ tone: 'review', word: 'lts.card.notSent' });
  });

  it('says only that the run succeeded when where its clips went could not be read', () => {
    expect(cardStateOf('succeeded', null)).toEqual({ tone: 'ok', word: 'runs.status.succeeded' });
    expect(cardStateOf('failed', null)).toEqual({ tone: 'bad', word: 'runs.status.failed' });
  });

  it('is green once a clip is up, or on its way, and nothing failed', () => {
    expect(cardStateOf('succeeded', { went: ['instagram', 'facebook'], waiting: [], failed: 0 })).toEqual({ tone: 'ok', word: 'lts.card.published' });
    expect(cardStateOf('succeeded', { went: [], waiting: ['tiktok'], failed: 0 })).toEqual({ tone: 'ok', word: 'lts.card.onItsWay' });
  });
});
