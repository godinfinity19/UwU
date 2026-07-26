/**
 * The default canvas layer — the one backdrop for the whole product.
 * The «Apple» system (ADR-033) allows no decorative gradients, so `.ocean-bg`
 * in globals.css now paints a FLAT parchment fill (the class name is historical;
 * renaming it would churn every stored `pillar` preference).
 * Pure CSS: zero JS, zero image bytes, zero WebGL. It paints in the first frame,
 * so it adds nothing to LCP / Core Web Vitals.
 */
export function GradientBackdrop(): JSX.Element {
  return <div aria-hidden className="ocean-bg" />
}

export default GradientBackdrop
