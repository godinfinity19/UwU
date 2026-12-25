/**
 * How much the front lets in at once, and how much of it is whose. The numbers are what the process has room for
 * (`infra/api/compose.yaml`; `container.test.ts` adds them up), and more than anybody needs: a tab sends its file one
 * stretch at a time, a publish window up to three writes.
 */
import { STRETCH_MAX_BYTES } from '../src/lib/templates/content-repost/source-file'

import type { Share } from './places'

const MIB = 1024 * 1024

/** Pages are counted, and bodies weighed by their bytes. */
type Room = Omit<Share, 'of'>

/** Each less than the one before, so nobody takes it all. */
export interface Rooms {
  readonly all: Room
  /** For one address. An office has one, and so do all the engines on a server of ours. */
  readonly address: Room
  /** For one session, however many tabs it has. */
  readonly session?: Room
  /** For everybody together who brings no session. */
  readonly stranger?: Room
}

/** A page somebody asks for, or a link of one that a browser fetches ahead of any press. */
export type Drawn = 'page' | 'link'
/** What an engine asks the model, its sound above all; a stretch of a run's file; any other body that may be large. */
export type Heavy = 'sound' | 'file' | 'write'

/** Every page is drawn on the one thread the app runs on: past a few at a time none is ready sooner. */
export const DRAWN: Readonly<Record<Drawn, Rooms>> = {
  page: {
    all: { places: 8, line: 120 },
    address: { places: 6, line: 80 },
    session: { places: 3, line: 40 },
  },
  link: {
    all: { places: 4, line: 60 },
    address: { places: 3, line: 40 },
    session: { places: 2, line: 20 },
  },
}

/** The most of one body. Its door in the app takes no more: the model's gateway, a run's file, a server action. */
export const LARGEST: Readonly<Record<Heavy, number>> = {
  sound: 4.5 * MIB,
  file: STRETCH_MAX_BYTES,
  write: 2 * MIB,
}

/**
 * At the front, where a body stands once: while it comes, and while it waits for the app. No two addresses fill the
 * room for files or the one for writes; the sounds of one engine come too many at once to say so of theirs.
 */
export const AT_DOOR: Readonly<Record<Heavy, Rooms>> = {
  // one engine sends six hours of video at once, thirty-six sounds of ten minutes, and runs may meet
  sound: {
    all: { places: 140 * MIB, line: 100 },
    address: { places: 128 * MIB, line: 80 },
  },
  file: {
    all: { places: 96 * MIB, line: 100 },
    address: { places: 32 * MIB, line: 40 },
    session: { places: 24 * MIB, line: 20 },
    stranger: { places: 8 * MIB, line: 10 },
  },
  write: {
    all: { places: 32 * MIB, line: 100 },
    address: { places: 10 * MIB, line: 40 },
    session: { places: 8 * MIB, line: 20 },
    stranger: { places: 6 * MIB, line: 10 },
  },
}

/** In the app, where it stands `COPIES` times. */
export const IN_APP: Readonly<Record<Heavy, Rooms>> = {
  sound: {
    all: { places: 48 * MIB, line: 100 },
    address: { places: 44 * MIB, line: 80 },
  },
  file: {
    all: { places: 56 * MIB, line: 100 },
    address: { places: 40 * MIB, line: 40 },
    session: { places: 24 * MIB, line: 20 },
  },
  write: {
    all: { places: 16 * MIB, line: 100 },
    address: { places: 12 * MIB, line: 40 },
    session: { places: 10 * MIB, line: 20 },
  },
}

/**
 * What a body takes of the app's memory while it is there, for each of its bytes: Next keeps one and copies it for the
 * middleware, its door makes it whole, `fetch` copies that and TLS as well; a sound is turned into text on its way to
 * be heard, a third longer. A little more than was measured: with every room here full the container held 1148 MiB of
 * the 1295 this makes of it (`infra/api/tests/rehearsal/sounds.part.mjs`).
 */
export const COPIES: Readonly<Record<Heavy, number>> = { sound: 7.5, file: 6, write: 6 }
