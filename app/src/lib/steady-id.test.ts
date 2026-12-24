// eslint-disable-next-line no-restricted-syntax -- reason: useId's own answer is what the hook is held to
import { createElement, useId, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSteadyId } from './steady-id';

/**
 * The tests have no document to hydrate in. React's server renderer gives the server's answer as it is; for the
 * moment after the page was taken over, `useSyncExternalStore` is told to answer as it does in the browser. That two
 * elements then agree on a real page is the browser's to show (`scripts/ui-check-ids.mjs`).
 */
const page = vi.hoisted(() => ({ takenOver: false }));

vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  const useStore: typeof react.useSyncExternalStore = (subscribe, inBrowser, onServer) =>
    page.takenOver ? inBrowser() : react.useSyncExternalStore(subscribe, inBrowser, onServer);
  return { ...react, useSyncExternalStore: useStore };
});

/** A label and its field, tied by the id the hook under test gives. */
function field(useAnId: () => string): () => ReactElement {
  return function Field() {
    const id = useAnId();
    return createElement('p', null, createElement('label', { htmlFor: id }), createElement('input', { id }));
  };
}

const render = (useAnId: () => string): string => renderToStaticMarkup(createElement(field(useAnId)));
const written = (html: string): string[] => Array.from(html.matchAll(/(?:for|id)="([^"]*)"/g), (match) => match[1] ?? '');

describe('an id that two elements of a page agree on', () => {
  beforeEach(() => {
    page.takenOver = false;
  });

  it("is exactly useId's answer in the page the server writes", () => {
    expect(render(useSteadyId)).toBe(render(useId));
  });

  it('is another one, made from the first and the same on both elements, once the page was taken over', () => {
    const [first] = written(render(useId));

    page.takenOver = true;
    const [onLabel, onInput] = written(render(useSteadyId));

    expect(onLabel).toBe(`${first}live`);
    expect(onInput).toBe(onLabel);
  });
});
