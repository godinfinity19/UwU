import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { isDoorOpenFor, trialDoorsOf } = await import('./door-trials');

const TRIAL = '9180f8c4-ea4e-4b30-93c4-129b8880d3ce';
const OTHER = '00000000-0000-0000-0000-000000000001';

afterEach(() => vi.unstubAllEnvs());

describe('a way open for one named workspace before it opens for everyone', () => {
  it('is open for the workspace named, and for no other', () => {
    vi.stubEnv('DOOR_TRIALS', `takeout:${TRIAL}`);
    expect(isDoorOpenFor(TRIAL, 'takeout')).toBe(true);
    expect(trialDoorsOf(TRIAL)).toEqual(['takeout']);
    expect(isDoorOpenFor(OTHER, 'takeout')).toBe(false);
    expect(trialDoorsOf(OTHER)).toEqual([]);
  });

  it('opens each way by its own name', () => {
    vi.stubEnv('DOOR_TRIALS', `automatic:${TRIAL} takeout:${OTHER}`);
    expect(trialDoorsOf(TRIAL)).toEqual(['automatic']);
    expect(isDoorOpenFor(TRIAL, 'takeout')).toBe(false);
  });

  it('reads the list with commas, line breaks and capitals', () => {
    vi.stubEnv('DOOR_TRIALS', ` takeout:${TRIAL.toUpperCase()},\n automatic:${TRIAL} `);
    expect(trialDoorsOf(TRIAL)).toEqual(['automatic', 'takeout']);
  });

  it.each([undefined, '', '   ', 'takeout', 'takeout:', `takeout:not-an-id`, `everything:${TRIAL}`, `:${TRIAL}`, `*:${TRIAL}`, 'takeout:*'])('opens nothing for %j', (raw) => {
    if (raw !== undefined) vi.stubEnv('DOOR_TRIALS', raw);
    expect(trialDoorsOf(TRIAL)).toEqual([]);
  });

  it('is open for every workspace once the registry says it is built', () => {
    expect(isDoorOpenFor(OTHER, 'upload')).toBe(true);
    // a built way is nobody's trial
    vi.stubEnv('DOOR_TRIALS', `upload:${TRIAL}`);
    expect(trialDoorsOf(TRIAL)).toEqual([]);
  });
});
