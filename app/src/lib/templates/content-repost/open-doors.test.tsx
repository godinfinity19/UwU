import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { DoorId } from './doors';
import { OpenDoors, useFromGoogle } from './open-doors';

/** Who is offered a video's file from Google, however the video was named (ADR-253). */

const offered = (inside: boolean, trial: readonly DoorId[]): string => {
  const Said = () => <>{String(useFromGoogle(inside))}</>;
  return renderToStaticMarkup(
    <OpenDoors trial={trial}>
      <Said />
    </OpenDoors>,
  );
};

describe('a file from Google', () => {
  it('is offered inside the 29 countries, where that way is open', () => {
    expect(offered(true, ['automatic'])).toBe('true');
  });

  it('is offered to nobody outside them, nor to anyone while the way is shut', () => {
    expect([offered(false, ['automatic']), offered(true, []), offered(true, ['takeout'])]).toEqual(['false', 'false', 'false']);
  });
});
