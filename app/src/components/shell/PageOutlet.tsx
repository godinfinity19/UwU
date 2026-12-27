import { Fragment, type ReactElement, type ReactNode } from 'react';

/**
 * Where a layout puts its page: `<main><PageOutlet>{children}</PageOutlet></main>`, never `<main>{children}</main>`.
 *
 * What Next hands a layout names the `error.tsx` beside it, so until that file's script is here the whole page is late.
 * React in the browser waits for a late part at whatever holds it. Where that is an element and the script comes just
 * then, the React that Next 15.5 runs goes on from inside the element instead of from its start, finds every part one
 * level off, throws away the server's page and draws it again (#418, ISSUES W-309; mended in react/react#35494).
 * Holding the page in anything but an element, it goes on from the right place.
 *
 * The key is what makes the fragment hold: without one React sees through it to the element. It is a fragment and not
 * only this component because a layout that runs on the server sends what its components drew, not the components.
 */
export function PageOutlet({ children }: { children: ReactNode }): ReactElement {
  return <Fragment key="page">{children}</Fragment>;
}
