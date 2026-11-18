import { describe, expect, it } from 'vitest';

import { tabStops, wrapTo, type Candidate } from './tab-stops';

const control = (id: string): Candidate & { id: string } => ({ id, radio: null });
const radio = (id: string, name: string, checked = false): Candidate & { id: string } => ({ id, radio: { name, checked } });
const ids = (stops: readonly { id: string }[]): string[] => stops.map((stop) => stop.id);

describe('what Tab stops on, of the controls in a dialog', () => {
  it('stops on every control that is not a radio, in their order', () => {
    expect(ids(tabStops([control('close'), control('field'), control('send')]))).toEqual(['close', 'field', 'send']);
  });

  it('stops once on a group of radios: on the one that is checked', () => {
    const stops = tabStops([control('close'), radio('now', 'when'), radio('later', 'when', true), control('send')]);
    expect(ids(stops)).toEqual(['close', 'later', 'send']);
  });

  it('stops on the first radio of a group none of which is checked', () => {
    const stops = tabStops([radio('a', 'cover'), radio('b', 'cover'), radio('c', 'cover')]);
    expect(ids(stops)).toEqual(['a']);
  });

  it('keeps two groups apart by their names', () => {
    const stops = tabStops([radio('now', 'when', true), radio('later', 'when'), radio('frame', 'cover'), radio('upload', 'cover', true)]);
    expect(ids(stops)).toEqual(['now', 'upload']);
  });

  it('treats a radio without a name as a control of its own', () => {
    expect(ids(tabStops([radio('alone', ''), radio('too', '')]))).toEqual(['alone', 'too']);
  });
});

describe('where focus goes when Tab would leave the dialog', () => {
  it('goes to the first stop when nothing stands after where focus is', () => {
    expect(wrapTo({ before: 3, after: 0 }, false)).toBe('first');
  });

  it('goes to the last stop when nothing stands before where focus is, going backwards', () => {
    expect(wrapTo({ before: 0, after: 3 }, true)).toBe('last');
  });

  it('leaves the move to the browser while a stop stands that way', () => {
    expect(wrapTo({ before: 1, after: 2 }, false)).toBeNull();
    expect(wrapTo({ before: 1, after: 2 }, true)).toBeNull();
  });

  it('holds focus where it is when the dialog has one stop', () => {
    expect(wrapTo({ before: 0, after: 0 }, false)).toBe('first');
    expect(wrapTo({ before: 0, after: 0 }, true)).toBe('last');
  });
});
