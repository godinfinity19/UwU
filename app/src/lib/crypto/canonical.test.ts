import { describe, expect, it } from 'vitest';

import { canonicalJson } from './canonical';

describe('the canonical text of a value', () => {
  it('orders members by their names, names that look like numbers too', () => {
    expect(canonicalJson({ b: 1, '10': 2, '9': 3, a: { d: null, c: [true, 'x'] } })).toBe('{"10":2,"9":3,"a":{"c":[true,"x"],"d":null},"b":1}');
  });

  it('leaves out a member that is undefined, so an absent member and an unset one are one value', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }));
  });
});
