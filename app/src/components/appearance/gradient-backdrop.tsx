/**
 * The default canvas layer — the one backdrop for the whole product.
 * Under Vision UI (ADR-035) `.ocean-bg` in globals.css paints the system's
 * `cover` gradient: the deep navy "space" wash every blurred surface refracts
 * (the class name is historical; renaming it would churn every stored `pillar`
 * preference).
 * Pure CSS: zero JS, zero image bytes, zero WebGL. It paints in the first frame,
 * so it adds nothing to LCP / Core Web Vitals.
 */
export function GradientBackdrop(): JSX.Element {
  return <div aria-hidden className="ocean-bg" />
}

export default GradientBackdrop
