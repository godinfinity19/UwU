import { describe, expect, it } from 'vitest';

import { keepTyped } from './keep-typed';

/** As much of a form as the ref touches: its events and its data attributes. */
const formSaying = (done?: string) => Object.assign(new EventTarget(), { dataset: { done } }) as unknown as HTMLFormElement;
/** The browser empties a form unless something cancelled its `reset`. */
const isEmptied = (form: HTMLFormElement) => form.dispatchEvent(new Event('reset', { cancelable: true }));

describe('keepTyped', () => {
  it('keeps what was typed when the server refused, or has not answered a first time', () => {
    for (const done of ['false', undefined]) {
      const form = formSaying(done);
      keepTyped(form);
      expect(isEmptied(form)).toBe(false);
    }
  });

  it('lets a success empty the form', () => {
    const form = formSaying();
    keepTyped(form);
    form.dataset.done = 'true';
    expect(isEmptied(form)).toBe(true);
  });

  it('goes with the form', () => {
    const form = formSaying();
    keepTyped(form)();
    expect(isEmptied(form)).toBe(true);
  });
});
