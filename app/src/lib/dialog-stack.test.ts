import { describe, expect, it } from 'vitest';

import { createDialogStack } from './dialog-stack';

describe('the dialogs open on a page, one over another', () => {
  it('lets only the one on top answer the keys', () => {
    const stack = createDialogStack<string>();
    stack.open('details');
    expect(stack.isTop('details')).toBe(true);
    stack.open('player');
    expect(stack.isTop('player')).toBe(true);
    expect(stack.isTop('details')).toBe(false);
  });

  it('gives the keys back to the one under it when the top one closes', () => {
    const stack = createDialogStack<string>();
    stack.open('details');
    stack.open('player');
    stack.close('player');
    expect(stack.isTop('details')).toBe(true);
    stack.close('details');
    expect(stack.isTop('details')).toBe(false);
  });

  it('keeps its order when one under the top closes first', () => {
    const stack = createDialogStack<string>();
    stack.open('a');
    stack.open('b');
    stack.close('a');
    expect(stack.isTop('b')).toBe(true);
    stack.close('b');
    expect(stack.isTop('a')).toBe(false);
  });

  it('takes a dialog opened twice as on top once, and closes it once', () => {
    const stack = createDialogStack<string>();
    stack.open('a');
    stack.open('b');
    stack.open('a');
    expect(stack.isTop('a')).toBe(true);
    stack.close('a');
    expect(stack.isTop('b')).toBe(true);
  });

  it('ignores closing one that was never open', () => {
    const stack = createDialogStack<string>();
    stack.open('a');
    stack.close('never');
    expect(stack.isTop('a')).toBe(true);
  });
});
