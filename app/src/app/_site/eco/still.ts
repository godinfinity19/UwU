/**
 * The still the hero's scene renders of itself (`npm run eco:still`), in two
 * widths, and the moment it shows: the engines spread around the core, runs in
 * flight both ways. The live scene starts at that same moment, so it fades in
 * over its own picture.
 *
 * The stills are derived from `scene.ts` and this file: `npm run eco:still`
 * stamps the two files' hashes into `scripts/eco-still/stamp.json`, and
 * `still.test.ts` fails when either has changed since (ISSUES `ME-36`).
 */
export const ECO_STILL = { large: '/brand/eco-hero.webp', small: '/brand/eco-hero-640.webp', size: 1120, time: 6.4 } as const;
