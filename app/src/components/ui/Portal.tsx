'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Nothing to subscribe to: whether this is the browser never changes after the page is live. */
const noSubscription = () => () => {};
const inBrowser = () => true;
const onServer = () => false;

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
 * ## SSR, and why not an effect
 *
 * `document` does not exist on the server, so the server and the hydrating
 * render return null (`onServer`), which keeps hydration exact. Every later
 * render is in the browser, so an overlay opened on a live page portals its
 * children in the same commit as the state that opened it.
 *
 * It used to mount from a `useEffect`, one commit late. `useDialog` moves focus
 * to the dialog's first control on the next frame, and in most loads that frame
 * came before the late commit: focus stayed on the button that opened the
 * dialog, behind the backdrop, or fell to `<body>` (ISSUES `CL-71`).
 */
export function Portal({ children }: { children: ReactNode }) {
  const live = useSyncExternalStore(noSubscription, inBrowser, onServer);
  if (!live) return null;
  return createPortal(children, document.body);
}
