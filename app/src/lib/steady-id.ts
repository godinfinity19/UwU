'use client';

// eslint-disable-next-line no-restricted-syntax -- reason: the one hook that may: it is made from useId
import { useId, useSyncExternalStore } from 'react';

/** Nothing to subscribe to: whether the page was taken over never changes once it is true. */
const noSubscription = () => () => {};
const inBrowser = () => true;
const onServer = () => false;

/**
 * False on the server and while React takes the server's page over, true from then on. A component drawn only in the
 * browser reads true at once, and is not drawn a second time.
 */
export function useTakenOver(): boolean {
  return useSyncExternalStore(noSubscription, inBrowser, onServer);
}

/**
 * An id for elements that point at each other (a label and its field, a tab and its panel). Use it wherever `useId`
 * would tie two elements together.
 *
 * `useId` alone is not enough: when a page's scripts arrive late, React in the browser can work out another id than
 * the server wrote. It keeps the server's on the element already on the page and writes its own on whatever it draws
 * or changes afterwards, so the link breaks: a window with no name, a list that never says which option is active
 * (W-148). So once the page is taken over the id changes, and React writes the new one on every element that carries
 * it, whatever the server had said. The server's page is exactly `useId`'s.
 *
 * What looks such an element up in the document as the page opens waits for `useTakenOver()`: in the render that brings
 * the second id, the page still holds the first.
 */
export function useSteadyId(): string {
  const id = useId();
  // `useId` ends every id of its own with "_", so this one is never another component's
  return useTakenOver() ? `${id}live` : id;
}
