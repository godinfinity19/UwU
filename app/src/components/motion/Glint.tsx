'use client';

// eslint-disable-next-line no-restricted-syntax -- reason: no element points at it; a pane's rhythm is drawn from the first id, so the sweep never changes under a reader
import { useId, type CSSProperties } from 'react';

import { cn } from '@/lib/cn';

/** The shortest and longest time between two sweeps: about three seconds, never in step. */
const PERIOD_MIN_S = 2.5;
const PERIOD_SPREAD_S = 1;

/**
 * A number in [0, 1) from a string and a salt: FNV-1a over the characters, then
 * MurmurHash3's finaliser, without which ids that differ in their last character
 * (`«r1»`, `«r2»`) land close together and their panes would shine in step.
 * React's `useId` is the string: different for every pane, so each pane gets
 * timings of its own. Where the browser works out another than the server wrote
 * (W-148), the page keeps the server's rhythm, which nothing points at.
 */
export function unitHash(text: string, salt: number): number {
  let hash = 0x811c9dc5 ^ salt;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 0x1_0000_0000;
}

/** A pane's period and phase, in seconds: the sweep repeats every `period`, and starts `phase` into it. */
export function glintTiming(id: string): { period: number; phase: number } {
  const period = PERIOD_MIN_S + unitHash(id, 1) * PERIOD_SPREAD_S;
  return { period, phase: unitHash(id, 2) * period };
}

/**
 * Light crossing a pane of glass (ADR-090, `.glint` in globals.css): a soft band
 * with a fringe of colour at its edges and a flare where it meets the top edge,
 * once every three seconds or so. Placed as the first child of a pane that is
 * `relative`; it sits under the pane's words. Each pane has its own period and
 * phase, so the panes on a screen never shine together. Decorative.
 */
export function Glint({ tone = 'glass' }: { tone?: 'glass' | 'ink' }) {
  const { period, phase } = glintTiming(useId());
  const style = { '--glint-period': `${period.toFixed(2)}s`, '--glint-delay': `-${phase.toFixed(2)}s` } as CSSProperties;
  return <span aria-hidden className={cn('glint', tone === 'ink' && 'glint-ink')} style={style} />;
}
