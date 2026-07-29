'use client';

import { useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';

/**
 * `prefers-reduced-motion`, safe to branch a *render* on.
 *
 * framer-motion's own `useReducedMotion()` is not, and the reason is worth
 * writing down because it cost a page. Its implementation reads the media query
 * **during render**:
 *
 *     !hasReducedMotionListener.current && initPrefersReducedMotion()
 *     const [shouldReduceMotion] = useState(prefersReducedMotion.current)
 *
 * and `initPrefersReducedMotion` returns early when there is no `window`. So on
 * the server the hook is `null`, while on the client it is already the real
 * `true` on the *first* render — the one that has to match the server.
 *
 * Branch the returned element on that and the two renders disagree during
 * hydration. React does not strip attributes the server wrote but the client
 * render omits: it warns in development and leaves the DOM alone in production.
 * A block whose server HTML carried `style="opacity:0"` therefore stays
 * invisible for the life of the page — and because a client-side navigation
 * renders a fresh node instead of hydrating one, leaving the route and coming
 * back "fixes" it. Which is what makes the bug read as a routing quirk instead
 * of what it is.
 *
 * Deferring by one commit makes the server and the first client render agree,
 * then swaps in the reduced-motion version. Reduced-motion users get one frame
 * of the animated variant, which is a far better failure than a blank page.
 */
export function useReduce(): boolean {
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  return mounted && reduce === true;
}
