/**
 * Room on a server the organisation already has (V6 slice 5, ADR-184). An install reserves a release's resource
 * profile on an allocation, and a second product shares the allocation while every resource has room: a grant never
 * orders, resizes or charges for a server (`NewVisionRust/MASTER-PLAN.md` §4 and §5 step 3).
 *
 * Every amount is a whole number of its unit, so a sum of many profiles is exact: CPU in thousandths of a core, as
 * container runtimes count it, memory and scratch space in mebibytes, and stages as the processing steps a server
 * runs at once.
 */

export type Resources = {
  readonly millicpus: number;
  readonly memoryMb: number;
  readonly scratchMb: number;
  readonly stages: number;
};

const RESOURCE_NAMES = ['millicpus', 'memoryMb', 'scratchMb', 'stages'] as const satisfies readonly (keyof Resources)[];

export type Shortage = (typeof RESOURCE_NAMES)[number] | 'malformed';

/** Whether a profile fits, and when it does not, every resource it would run out of, in `RESOURCE_NAMES` order. */
export type Fit = { readonly fits: true } | { readonly fits: false; readonly short: readonly Shortage[] };

function isWholeProfile(profile: Resources): boolean {
  return RESOURCE_NAMES.every((name) => Number.isSafeInteger(profile[name]) && profile[name] >= 0);
}

/**
 * Fits `wanted` beside what is `installed` on `server`. A profile that is not whole and non-negative fits nowhere, so a
 * bad manifest is refused rather than rounded into room that is not there.
 */
export function fitsCapacity(server: Resources, installed: readonly Resources[], wanted: Resources): Fit {
  if (![server, wanted, ...installed].every(isWholeProfile)) return { fits: false, short: ['malformed'] };

  const short = RESOURCE_NAMES.filter((name) => {
    const taken = installed.reduce((sum, profile) => sum + profile[name], 0);
    return taken + wanted[name] > server[name];
  });
  return short.length === 0 ? { fits: true } : { fits: false, short };
}
