import { describe, expect, it } from 'vitest';

import { fitsCapacity, type Resources } from './capacity';

/**
 * A grant never orders a server: an install reserves room on a server the organisation already has, and a second
 * product shares it while there is room (V6 slice 5, ADR-184; V6 review R04; `NewVisionRust/MASTER-PLAN.md` §4 "A
 * server is not a product" and §5 step 3, "fit the release's resource profile against remaining CPU, memory, scratch
 * bytes and stage concurrency").
 */

const server: Resources = { millicpus: 4_000, memoryMb: 8_192, scratchMb: 200_000, stages: 3 };
const longToShorts: Resources = { millicpus: 2_000, memoryMb: 4_096, scratchMb: 120_000, stages: 1 };
const dailyReport: Resources = { millicpus: 250, memoryMb: 512, scratchMb: 1_000, stages: 1 };

describe('room on a server', () => {
  it('fits a second product beside the first while every resource has room', () => {
    expect(fitsCapacity(server, [longToShorts], dailyReport)).toEqual({ fits: true });
  });

  it('names every resource that would run out, in one fixed order', () => {
    expect(fitsCapacity(server, [longToShorts, longToShorts], dailyReport)).toEqual({
      fits: false,
      short: ['millicpus', 'memoryMb', 'scratchMb'],
    });
    expect(fitsCapacity(server, [longToShorts], longToShorts)).toEqual({ fits: false, short: ['scratchMb'] });
    expect(fitsCapacity(server, [dailyReport, dailyReport, dailyReport], dailyReport)).toEqual({
      fits: false,
      short: ['stages'],
    });
  });

  it('fits exactly up to the server’s size and not one unit past it', () => {
    const rest: Resources = { millicpus: 2_000, memoryMb: 4_096, scratchMb: 80_000, stages: 2 };
    expect(fitsCapacity(server, [longToShorts], rest).fits).toBe(true);
    expect(fitsCapacity(server, [longToShorts], { ...rest, scratchMb: 80_001 }).fits).toBe(false);
  });

  it('refuses any profile that is not a whole, non-negative amount, wherever it sits', () => {
    const bad: Resources[] = [
      { ...dailyReport, millicpus: -1 },
      { ...dailyReport, memoryMb: 0.5 },
      { ...dailyReport, scratchMb: Number.NaN },
      { ...dailyReport, stages: Number.POSITIVE_INFINITY },
    ];
    for (const profile of bad) {
      expect(fitsCapacity(server, [], profile)).toEqual({ fits: false, short: ['malformed'] });
      expect(fitsCapacity(server, [profile], dailyReport)).toEqual({ fits: false, short: ['malformed'] });
      expect(fitsCapacity(profile, [], dailyReport)).toEqual({ fits: false, short: ['malformed'] });
    }
  });
});
