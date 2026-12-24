/**
 * The page-side look for a link React and the page no longer agree on (W-148). Two elements are tied by an id, and
 * when a page's scripts arrive late React in the browser can work out another one than the server wrote: it keeps the
 * server's on the element that was there and writes its own on whatever it draws or changes afterwards. An element
 * whose attribute is not the one React holds for it is therefore a link about to break, or broken. `useSteadyId`
 * (`src/lib/steady-id.ts`) is the cure; this is how a place that missed it is found. Reading React's own keys is fit
 * for a check, never for the product.
 *
 * Runs in the page (`page.evaluate`), so it holds everything it needs.
 *
 * @returns {string[]} a line for each attribute that disagrees, with both ids
 */
export function brokenIds() {
  const most = 8;
  const links = [
    ['id', 'id'],
    ['htmlFor', 'for'],
    ['aria-labelledby', 'aria-labelledby'],
    ['aria-describedby', 'aria-describedby'],
    ['aria-controls', 'aria-controls'],
    ['aria-activedescendant', 'aria-activedescendant'],
    ['name', 'name'],
  ];
  /** @type {string[]} */
  const found = [];
  let isReadable = false;
  for (const element of document.querySelectorAll('*')) {
    const key = Object.keys(element).find((name) => name.startsWith('__reactProps$'));
    if (!key) continue;
    isReadable = true;
    // a drawing's gradient and the `url()` that reads it are written together and keep the first id (source-icons.tsx)
    if (element.closest('defs')) continue;
    const held = /** @type {Record<string, unknown>} */ (/** @type {any} */ (element)[key]);
    for (const [prop, attribute] of links) {
      const own = held[prop];
      const written = element.getAttribute(attribute);
      if (typeof own !== 'string' || written === own) continue;
      found.push(`<${element.tagName.toLowerCase()}> has ${attribute}="${written}" in the page while React holds "${own}"`);
    }
  }
  // the key is React's private name: an upgrade that changes it must not pass every page in silence
  if (!isReadable) return ['no element holds React\'s own props (__reactProps$), so no id could be compared'];
  return found.length > most ? [...found.slice(0, most), `${found.length - most} more ids like these`] : found;
}
