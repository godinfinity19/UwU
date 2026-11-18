import { describe, expect, it } from 'vitest';

import { NO_COVERS, type Covers } from './cover-model';
import { coverShelf } from './cover-shelf';

const RUN = '99999999-9999-4999-8999-999999999999';
const OTHER_RUN = '88888888-8888-4888-8888-888888888888';

const moment = (atMs: number): Covers => ({ shared: { mode: 'frame', atMs, image: null }, own: {} });

describe('a clip’s cover, kept with the clip', () => {
  it('has none for a clip nobody chose one for, and says so the same way every time', () => {
    const shelf = coverShelf();
    expect(shelf.get(RUN, 1)).toBe(NO_COVERS);
    expect(shelf.get(RUN, 1)).toBe(shelf.get(RUN, 1));
  });

  it('gives a clip’s cover back by its run and its number', () => {
    const shelf = coverShelf();
    const chosen = moment(4_200);
    shelf.set(RUN, 2, chosen);
    expect(shelf.get(RUN, 2)).toBe(chosen);
  });

  it('never hands one clip’s cover to another clip, of the run or of another run', () => {
    const shelf = coverShelf();
    shelf.set(RUN, 2, moment(4_200));
    expect(shelf.get(RUN, 3)).toBe(NO_COVERS);
    expect(shelf.get(OTHER_RUN, 2)).toBe(NO_COVERS);
  });

  it('tells whoever listens that a cover changed, until they leave', () => {
    const shelf = coverShelf();
    let heard = 0;
    const leave = shelf.subscribe(() => {
      heard += 1;
    });
    shelf.set(RUN, 1, moment(1_000));
    expect(heard).toBe(1);
    leave();
    shelf.set(RUN, 1, moment(2_000));
    expect(heard).toBe(1);
  });

  it('drops the cover of the clip touched longest ago once it holds more than its limit', () => {
    const shelf = coverShelf(2);
    shelf.set(RUN, 1, moment(1_000));
    shelf.set(RUN, 2, moment(2_000));
    shelf.set(RUN, 3, moment(3_000));
    expect(shelf.get(RUN, 1)).toBe(NO_COVERS);
    expect(shelf.get(RUN, 2)).toEqual(moment(2_000));
    expect(shelf.get(RUN, 3)).toEqual(moment(3_000));
  });

  it('counts a clip whose cover was changed as touched now', () => {
    const shelf = coverShelf(2);
    shelf.set(RUN, 1, moment(1_000));
    shelf.set(RUN, 2, moment(2_000));
    shelf.set(RUN, 1, moment(1_500));
    shelf.set(RUN, 3, moment(3_000));
    expect(shelf.get(RUN, 2)).toBe(NO_COVERS);
    expect(shelf.get(RUN, 1)).toEqual(moment(1_500));
  });
});
