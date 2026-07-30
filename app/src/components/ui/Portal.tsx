'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Render children at the end of `<body>`, outside whatever tree asked for them.
 *
 * ## Why every overlay in this app needs it
 *
 * `position: fixed` is normally resolved against the viewport — but **not** when
 * an ancestor establishes a containing block, which any element with a
 * `transform`, `filter`, `backdrop-filter`, `perspective`, `contain` or
 * `will-change` does. Framer Motion sets `transform` on every animated element,
 * so every card inside a `RevealItem` is one.
 *
 * The result was a real bug: opening the edit dialog from a clip card rendered
 * the "full-screen" overlay *inside the card*, clipped by its `overflow-hidden`.
 * Nothing about the dialog's own CSS was wrong — it was correct CSS resolved
 * against the wrong box. No amount of z-index fixes that; the element has to
 * leave the subtree.
 *
 * ## SSR
 *
 * `document` does not exist on the server, so the first render returns null and
 * the portal mounts in an effect. Overlays are never part of the initial paint,
 * so nothing is lost — and this avoids the hydration mismatch that reaching for
 * `document` during render would cause.
 */
export function Portal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;
  return createPortal(children, document.body);
}
