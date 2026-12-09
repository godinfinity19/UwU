import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What YouTube offers every video, kept for a day (ADR-157): both lists read with the asking account's own token and
 * in the reader's language, given from what was kept for the rest of the day, read again after it, and nothing kept
 * of a read that failed. Each test loads the module afresh, so nothing one test kept is seen by the next. The two
 * readers are stubs at the edge of this code; their own tests are in `youtube.test.ts`.
 */

const state = vi.hoisted(() => ({
  categories: { listYouTubeCategories: vi.fn() },
  languages: { listYouTubeLanguages: vi.fn() },
}));

vi.mock('server-only', () => ({}));
vi.mock('./categories', () => state.categories);
vi.mock('./languages', () => state.languages);

const NOW = Date.parse('2026-12-10T09:00:00.000Z');
const A_DAY_MS = 24 * 60 * 60_000;
const CATEGORIES = [{ id: '22', title: 'People & Blogs' }];
const LANGUAGES = [{ code: 'fr', name: 'French' }];

const fresh = async () => (await import('./lists')).readYouTubeLists;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  state.categories.listYouTubeCategories.mockReset().mockResolvedValue({ ok: true, value: CATEGORIES });
  state.languages.listYouTubeLanguages.mockReset().mockResolvedValue({ ok: true, value: LANGUAGES });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('readYouTubeLists', () => {
  it('reads both lists with the asking account’s token, in the reader’s language', async () => {
    const readYouTubeLists = await fresh();
    expect(await readYouTubeLists('access-1', 'ar')).toEqual({ ok: true, value: { categories: CATEGORIES, languages: LANGUAGES } });
    expect(state.categories.listYouTubeCategories).toHaveBeenCalledWith('access-1', 'ar');
    expect(state.languages.listYouTubeLanguages).toHaveBeenCalledWith('access-1', 'ar');
  });

  it('answers another account in the same language from what it kept, for a day, then reads again', async () => {
    const readYouTubeLists = await fresh();
    await readYouTubeLists('access-1', 'en');
    vi.setSystemTime(NOW + A_DAY_MS - 1);
    expect(await readYouTubeLists('access-2', 'en')).toEqual({ ok: true, value: { categories: CATEGORIES, languages: LANGUAGES } });
    expect(state.categories.listYouTubeCategories).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW + A_DAY_MS);
    await readYouTubeLists('access-2', 'en');
    expect(state.categories.listYouTubeCategories).toHaveBeenCalledTimes(2);
    expect(state.categories.listYouTubeCategories).toHaveBeenLastCalledWith('access-2', 'en');
  });

  it('keeps each language apart', async () => {
    const readYouTubeLists = await fresh();
    await readYouTubeLists('access-1', 'en');
    await readYouTubeLists('access-1', 'ar');
    expect(state.languages.listYouTubeLanguages).toHaveBeenCalledTimes(2);
  });

  it('keeps nothing when either list could not be read, and says why', async () => {
    const readYouTubeLists = await fresh();
    state.languages.listYouTubeLanguages.mockResolvedValueOnce({ ok: false, error: { kind: 'expired', detail: 'invalid_grant' } });
    expect(await readYouTubeLists('access-1', 'en')).toEqual({ ok: false, error: { kind: 'expired', detail: 'invalid_grant' } });
    expect(await readYouTubeLists('access-2', 'en')).toMatchObject({ ok: true });
    expect(state.languages.listYouTubeLanguages).toHaveBeenLastCalledWith('access-2', 'en');
  });
});
