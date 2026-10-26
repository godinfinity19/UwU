import type { EngineId } from '@/lib/engines/registry';

/**
 * The engines whose own logo is in the repository, as a vector file under
 * `public/brand/engines/`, used as a solid shape filled with the logo's salmon (ADR-093)
 * (`EngineMark`, ADR-090). An engine left out wears its initial instead.
 *
 * Only official files go here, taken from each company's brand or press page
 * by the owner: a logo is never redrawn (ISSUES `W-38`). Some brands ask that
 * their mark keep its own colours; filling it with ours is the owner's decision
 * per brand, recorded beside its line.
 */
export const ENGINE_GLYPHS: Partial<Record<EngineId, string>> = {};
