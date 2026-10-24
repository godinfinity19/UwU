/**
 * The hero's picture: the automation factory rendered in Blender from
 * `scripts/eco-factory/` (ADR-086). Its 12-second loop is published from
 * `fromFrame` on (both arms carrying a cube, as in the approved reference): a
 * transparent still in two widths, and the same loop as a transparent VP9 video
 * that a desktop plays over it. The video's first frame is the still, so it
 * fades in over its own picture.
 *
 * The files are derived from the render and from this file: `npm run eco:hero`
 * stamps every source's hash into `scripts/eco-factory/stamp.json`, and
 * `still.test.ts` fails when one has changed since (ISSUES `ME-36`).
 */
export const ECO_STILL = {
  large: '/brand/eco-hero.webp',
  small: '/brand/eco-hero-640.webp',
  video: '/brand/eco-hero.webm',
  size: 1120,
  fromFrame: 168,
} as const;
