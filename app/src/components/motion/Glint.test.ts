import { describe, expect, it } from 'vitest';

import { glintTiming, unitHash } from './Glint';

describe('the light on glass', () => {
  it('draws numbers in [0, 1) that follow the string and the salt', () => {
    for (const id of ['«r0»', '«r1»', '«R2amq»', ':r3:']) {
      const value = unitHash(id, 1);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      expect(unitHash(id, 1)).toBe(value);
      expect(unitHash(id, 2)).not.toBe(value);
    }
  });

  it('gives every pane a period of about three seconds and a phase inside it', () => {
    for (let i = 0; i < 200; i += 1) {
      const { period, phase } = glintTiming(`«r${i.toString(36)}»`);
      expect(period).toBeGreaterThanOrEqual(2.5);
      expect(period).toBeLessThan(3.5);
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(period);
    }
  });

  it('keeps panes out of step: neighbouring ids do not share a period', () => {
    const periods = Array.from({ length: 12 }, (_, i) => glintTiming(`«r${i}»`).period.toFixed(2));
    expect(new Set(periods).size).toBeGreaterThanOrEqual(10);
  });
});
