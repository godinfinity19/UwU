import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addLineKey,
  AUTOMATIC_COUNTRIES,
  automaticOpen,
  automationStanding,
  doorsFor,
  firstBuiltDoor,
  inAutomaticCountries,
} from './automatic';
import type * as Doors from './doors';

const state = vi.hoisted(() => ({ open: false }));

vi.mock('./doors', async (original) => {
  const real = await original<typeof Doors>();
  return { ...real, doorState: (id: Doors.DoorId) => (id === 'automatic' && state.open ? 'built' : real.doorState(id)) };
});

beforeEach(() => {
  state.open = false;
});

describe('the countries of the automatic way (ADR-173)', () => {
  it('are the 29: the EU’s 27, Switzerland and the United Kingdom', () => {
    const expected = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE CH GB'.split(' ');
    expect(expected).toHaveLength(29);
    expect([...AUTOMATIC_COUNTRIES].sort()).toEqual(expected.sort());
  });

  it.each(['DE', 'de', 'CH', 'GB'])('counts %s inside, in either case', (country) => {
    expect(inAutomaticCountries(country)).toBe(true);
  });

  it.each(['EG', 'US', 'NO', 'IS', 'XX', 'T1', '', null, undefined])('counts %j outside', (country) => {
    expect(inAutomaticCountries(country)).toBe(false);
  });
});

describe('the doors a person is shown', () => {
  it('leaves the automatic way out for a person outside the 29', () => {
    expect(doorsFor(false)).not.toContain('automatic');
    expect(doorsFor(false)[0]).toBe('upload');
  });

  it('puts the automatic way first for a person inside them', () => {
    expect(doorsFor(true)[0]).toBe('automatic');
  });
});

describe('while the automatic way is not built', () => {
  it('says so', () => {
    expect(automaticOpen()).toBe(false);
  });

  it('keeps the usual line about adding a video, inside and outside', () => {
    expect(addLineKey(true)).toBe('lts.add.body');
    expect(addLineKey(false)).toBe('lts.add.body');
  });

  it('shows an automation that is on as paused, and one that is off as locked', () => {
    expect(automationStanding(true)).toBe('paused');
    expect(automationStanding(false)).toBe('locked');
  });

  it('starts a person inside on the upload', () => {
    expect(firstBuiltDoor(true)).toBe('upload');
  });
});

describe('once the automatic way is built', () => {
  beforeEach(() => {
    state.open = true;
  });

  it('says so', () => {
    expect(automaticOpen()).toBe(true);
  });

  it('tells only a person inside that their video comes in by itself', () => {
    expect(addLineKey(true)).toBe('lts.add.body.automatic');
    expect(addLineKey(false)).toBe('lts.add.body');
  });

  it('shows an automation as on or off', () => {
    expect(automationStanding(true)).toBe('on');
    expect(automationStanding(false)).toBe('off');
  });

  it('starts a person inside on the automatic way, and one outside still on the upload', () => {
    expect(firstBuiltDoor(true)).toBe('automatic');
    expect(firstBuiltDoor(false)).toBe('upload');
  });
});
