import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseBody } from './json-body';

const said = z.strictObject({ said: z.string() });
const bytes = (text: string) => new TextEncoder().encode(text);

describe('a body read by its schema', () => {
  it('is what the schema names', () => {
    expect(parseBody(said, bytes('{"said":"سلام"}'))).toEqual({ said: 'سلام' });
  });

  it('is nothing when it is not JSON, not what the schema names, or not UTF-8, however close it comes', () => {
    for (const body of [bytes(''), bytes('{"said":'), bytes('{"said":1}'), bytes('{"said":"a","more":1}')]) expect(parseBody(said, body)).toBeNull();
    // a byte that is no UTF-8, which a forgiving reader takes as a mark of its own in the middle of the text
    const broken = bytes('{"said":"a?b"}');
    broken[broken.indexOf('?'.charCodeAt(0))] = 0xff;
    expect(parseBody(said, broken)).toBeNull();
  });
});
