/**
 * Hero feature — public API. The dashboard renders <HeroSection/>; the WebGL
 * orb and its CSS poster are internal implementation details reached only
 * through it (kept lazy to protect LCP).
 */
export { HeroSection } from './hero-section'
export type { HeroSectionProps, HeroStat } from './hero-section'
