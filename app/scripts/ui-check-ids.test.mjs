// Run with `npm run deploy:test` (app/). The UI gate's look for a link React and the page no longer agree on, on a
// stand-in document: an element is what it says in the page and the props React keeps on it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { brokenIds } from './ui-check-ids.mjs';

/**
 * @param {string} tag
 * @param {Record<string, string>} written what the page holds
 * @param {Record<string, unknown> | null} held React's own props, null on an element React never drew
 */
function element(tag, written, held, { inDefs = false } = {}) {
  return {
    tagName: tag.toUpperCase(),
    getAttribute: (name) => written[name] ?? null,
    closest: (selector) => (inDefs && selector === 'defs' ? {} : null),
    ...(held ? { __reactProps$x1: held } : {}),
  };
}

function look(...elements) {
  globalThis.document = /** @type {any} */ ({ querySelectorAll: () => elements });
  return brokenIds();
}

describe('the ids of a page against the ids React holds for them', () => {
  it('finds nothing where the page and React agree, on an element React never drew, or one without an id', () => {
    assert.deepEqual(
      look(
        element('button', { id: '_R_1_', 'aria-controls': '_R_2_' }, { id: '_R_1_', 'aria-controls': '_R_2_' }),
        element('meta', { name: 'viewport' }, null),
        element('div', {}, { className: 'card' }),
      ),
      [],
    );
  });

  it('names both ids of an element the server wrote and React holds another for', () => {
    assert.deepEqual(look(element('button', { id: '_R_4p5tlb_' }, { id: '_R_169fdb_' })), [
      '<button> has id="_R_4p5tlb_" in the page while React holds "_R_169fdb_"',
    ]);
  });

  it('finds the same on an attribute that points at another element', () => {
    const held = { htmlFor: 'b', 'aria-labelledby': 'b', 'aria-describedby': 'b', 'aria-controls': 'b', 'aria-activedescendant': 'b', name: 'b' };
    const written = { for: 'a', 'aria-labelledby': 'a', 'aria-describedby': 'a', 'aria-controls': 'a', 'aria-activedescendant': 'a', name: 'a' };

    assert.deepEqual(look(element('input', written, held)), [
      '<input> has for="a" in the page while React holds "b"',
      '<input> has aria-labelledby="a" in the page while React holds "b"',
      '<input> has aria-describedby="a" in the page while React holds "b"',
      '<input> has aria-controls="a" in the page while React holds "b"',
      '<input> has aria-activedescendant="a" in the page while React holds "b"',
      '<input> has name="a" in the page while React holds "b"',
    ]);
  });

  it('says so when no element holds what React keeps on it, rather than finding nothing', () => {
    assert.deepEqual(look(element('button', { id: 'a' }, null)), ['no element holds React\'s own props (__reactProps$), so no id could be compared']);
  });

  it('leaves a drawing alone: its gradient and the url that reads it are written together', () => {
    assert.deepEqual(look(element('linearGradient', { id: 'a' }, { id: 'b' }, { inDefs: true })), []);
  });

  it('keeps a page full of them to eight lines and a count of the rest', () => {
    const found = look(...Array.from({ length: 11 }, (_, i) => element('p', { id: `a${i}` }, { id: `b${i}` })));

    assert.equal(found.length, 9);
    assert.equal(found[8], '3 more ids like these');
  });
});
