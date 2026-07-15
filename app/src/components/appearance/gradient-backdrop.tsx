/**
 * «Deep Ocean» backdrop — the one backdrop for the whole product (ADR-026).
 * Pure CSS (`.ocean-bg` in globals.css): zero JS, zero image bytes, zero WebGL.
 * It paints in the first frame, so it adds nothing to LCP / Core Web Vitals.
 */
export function GradientBackdrop(): JSX.Element {
  return <div aria-hidden className="ocean-bg" />
}

export default GradientBackdrop
