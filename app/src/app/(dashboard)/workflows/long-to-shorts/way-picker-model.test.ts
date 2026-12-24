import { describe, expect, it } from 'vitest';

import { mayTurn, nextFace, restsOnChoice, type TurnState } from './way-picker-model';

/** Untouched, on screen, the page's motion running: the one state in which the face turns. */
const TURNING: TurnState = { touched: false, focused: false, hovered: false, onScreen: true, moving: true };

describe('when the face rests on the choice', () => {
  it('does not while the picker is unused and the page moves', () => {
    expect(restsOnChoice(TURNING)).toBe(false);
  });

  it('does once the picker is used', () => {
    expect(restsOnChoice({ ...TURNING, touched: true })).toBe(true);
  });

  it('does while the picker has focus', () => {
    expect(restsOnChoice({ ...TURNING, focused: true })).toBe(true);
  });

  it('does whenever the page stops moving (paused, reduced motion, hidden window)', () => {
    expect(restsOnChoice({ ...TURNING, moving: false })).toBe(true);
  });

  it('does not only because the pointer is over it or it is off screen', () => {
    expect(restsOnChoice({ ...TURNING, hovered: true })).toBe(false);
    expect(restsOnChoice({ ...TURNING, onScreen: false })).toBe(false);
  });
});

describe('when the face may turn', () => {
  it('may while the picker is unused, on screen and the page moves', () => {
    expect(mayTurn(TURNING)).toBe(true);
  });

  it('may not while it rests on the choice', () => {
    expect(mayTurn({ ...TURNING, touched: true })).toBe(false);
    expect(mayTurn({ ...TURNING, focused: true })).toBe(false);
    expect(mayTurn({ ...TURNING, moving: false })).toBe(false);
  });

  it('may not under the pointer', () => {
    expect(mayTurn({ ...TURNING, hovered: true })).toBe(false);
  });

  it('may not off screen', () => {
    expect(mayTurn({ ...TURNING, onScreen: false })).toBe(false);
  });
});

describe('the next face', () => {
  it('goes round the ways and back to the first', () => {
    expect(nextFace(0, 4)).toBe(1);
    expect(nextFace(2, 4)).toBe(3);
    expect(nextFace(3, 4)).toBe(0);
  });

  it('stays at the start when there is no way', () => {
    expect(nextFace(0, 0)).toBe(0);
  });
});
