import { describe, expect, it, vi } from 'vitest';

import { createWindowStack, placeOf, type WindowEntry } from './window-stack';

/**
 * One window at a time (ADR-149): a window opened from another takes its place with a way back, and a click outside
 * closes them all, the top one first.
 */

const entry = (title: string, close = vi.fn()): WindowEntry => ({ key: {}, title: () => title, close });

describe('createWindowStack', () => {
  it('keeps the windows in the order they opened, and the same array until one opens or closes', () => {
    const stack = createWindowStack();
    const details = entry('Details');
    const publish = entry('Publish');
    stack.push(details);
    const once = stack.entries();
    expect(stack.entries()).toBe(once);
    stack.push(publish);
    expect(stack.entries().map((shown) => shown.title())).toEqual(['Details', 'Publish']);
    stack.remove(publish.key);
    expect(stack.entries().map((shown) => shown.title())).toEqual(['Details']);
  });

  it('tells its listeners when a window opens or closes, and not when nothing changed', () => {
    const stack = createWindowStack();
    const heard = vi.fn();
    const stop = stack.subscribe(heard);
    const details = entry('Details');
    stack.push(details);
    stack.remove({});
    stack.remove(details.key);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    stack.push(details);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('moves a window opened again to the top instead of keeping it twice', () => {
    const stack = createWindowStack();
    const details = entry('Details');
    const publish = entry('Publish');
    stack.push(details);
    stack.push(publish);
    stack.push(details);
    expect(stack.entries().map((shown) => shown.title())).toEqual(['Publish', 'Details']);
  });

  it('closes every window, the top one first', () => {
    const stack = createWindowStack();
    const order: string[] = [];
    stack.push(entry('Details', vi.fn(() => order.push('details'))));
    stack.push(entry('Publish', vi.fn(() => order.push('publish'))));
    stack.closeAll();
    expect(order).toEqual(['publish', 'details']);
  });
});

describe('placeOf', () => {
  const details = entry('Details');
  const publish = entry('Publish');

  it('gives the first window no way back, and hides it while another stands on it', () => {
    expect(placeOf([details], details.key)).toEqual({ below: null, covered: false });
    expect(placeOf([details, publish], details.key)).toEqual({ below: null, covered: true });
  });

  it('gives a window opened from another the way back to it', () => {
    expect(placeOf([details, publish], publish.key)).toEqual({ below: details, covered: false });
  });

  it('knows a window about to open stands over the top one, before it is in the stack', () => {
    expect(placeOf([details], publish.key)).toEqual({ below: details, covered: false });
    expect(placeOf([], details.key)).toEqual({ below: null, covered: false });
  });
});
