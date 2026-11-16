import { describe, expect, it } from 'vitest';

import { litBox, placeNote } from './place';

const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

describe('the part of the page a tour lights', () => {
  it('is the part with a little air around it', () => {
    expect(litBox({ top: 300, left: 200, width: 400, height: 40 }, DESKTOP)).toEqual({ top: 292, left: 192, width: 416, height: 56 });
  });

  it('never reaches past the window: a part at its edge is lit up to the edge', () => {
    expect(litBox({ top: 2, left: 0, width: 1280, height: 60 }, DESKTOP)).toEqual({ top: 0, left: 0, width: 1280, height: 70 });
    expect(litBox({ top: 700, left: 1000, width: 400, height: 100 }, DESKTOP)).toEqual({ top: 692, left: 992, width: 288, height: 28 });
  });
});

describe('where a tour’s note sits', () => {
  const NOTE = 200;

  it('is under the lit part when it fits there, its start on the part’s start', () => {
    expect(placeNote({ top: 100, left: 240, width: 500, height: 56 }, DESKTOP, NOTE, 'ltr')).toEqual({ position: 'fixed', top: 170, left: 240, width: 360 });
  });

  it('is above a part near the window’s bottom', () => {
    expect(placeNote({ top: 600, left: 240, width: 500, height: 56 }, DESKTOP, NOTE, 'ltr')).toEqual({ position: 'fixed', top: 386, left: 240, width: 360 });
  });

  it('ends on the part’s end in a right-to-left page', () => {
    expect(placeNote({ top: 100, left: 240, width: 500, height: 56 }, DESKTOP, NOTE, 'rtl')).toMatchObject({ left: 380, width: 360 });
  });

  it('is narrowed to a phone and kept off its edges', () => {
    expect(placeNote({ top: 120, left: 8, width: 374, height: 48 }, PHONE, NOTE, 'ltr')).toEqual({ position: 'fixed', top: 182, left: 16, width: 358 });
    expect(placeNote({ top: 120, left: 300, width: 80, height: 48 }, PHONE, NOTE, 'ltr')).toMatchObject({ left: 16, width: 358 });
  });

  it('stays inside the window beside a part taller than the room it leaves', () => {
    const placed = placeNote({ top: 40, left: 100, width: 600, height: 660 }, DESKTOP, NOTE, 'ltr');
    expect(placed.top).toBeGreaterThanOrEqual(16);
    expect(placed.top + NOTE).toBeLessThanOrEqual(DESKTOP.height - 16);
  });

  it('takes the side with more room when the note fits on neither', () => {
    // 150 px above the part, 60 below: neither holds a note of 200, and above is the larger
    const placed = placeNote({ top: 180, left: 100, width: 300, height: 450 }, DESKTOP, NOTE, 'ltr');
    expect(placed.top).toBe(16);
  });
});
