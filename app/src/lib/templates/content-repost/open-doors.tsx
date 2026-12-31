'use client';

import { createContext, useCallback, useContext, type ReactNode } from 'react';

import { doorState, type DoorId } from './doors';

/**
 * Which ways of adding a video a page draws open: the ones the registry says are built, and the ones this workspace
 * tries before everyone (`door-trials.ts`, read by the server with the page). It only draws: the server asks again for
 * itself at every step.
 */
const Trial = createContext<readonly DoorId[]>([]);

export function OpenDoors({ trial, children }: { trial: readonly DoorId[]; children: ReactNode }) {
  return <Trial.Provider value={trial}>{children}</Trial.Provider>;
}

export function useDoorOpen(): (id: DoorId) => boolean {
  const trial = useContext(Trial);
  return useCallback((id) => doorState(id) === 'built' || trial.includes(id), [trial]);
}

/**
 * Whether a page offers its person a video's file from Google, however they named the video: `inside` the countries
 * Google does so in, and only where that way is open (ADR-253). Anyone else brings the file.
 */
export function useFromGoogle(inside: boolean): boolean {
  return useDoorOpen()('automatic') && inside;
}
