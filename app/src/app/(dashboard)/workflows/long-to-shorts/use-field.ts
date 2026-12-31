import { useEffect, useRef, useState } from 'react';

import { reportTrouble } from '@/lib/observability/client';

import { holdTo, type CheckFile } from './named-video';
import {
  IDLE,
  SAMPLE_STATE,
  afterSample,
  chosenOf,
  keptOf,
  letGo,
  readyOf,
  searchFor,
  type FieldReady,
  type FieldState,
  type Find,
  type KeptState,
} from './source-field-model';

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/** What the field asks of the page, and tells it. */
export type FieldAsks = {
  readonly find: Find;
  readonly checkFile: CheckFile;
  /** told each time what there is to start on changes */
  readonly onReady: (ready: FieldReady | null) => void;
  /** told each time the video a fresh mounting of the field should open on changes */
  readonly onKept: (kept: KeptState | null) => void;
};

/**
 * ── The one field's state (`source-field.tsx`) ──────────────────────────────
 *
 * What it holds, and the one ask under way: a file being looked for on the channel, or held to the chosen video. Another
 * ask, or letting go, ends the one before it, whose answer then changes nothing. Its rules are `source-field-model.ts`
 * and `named-video.ts`.
 */
export function useField({ hasSample, initial, ...asks }: FieldAsks & { hasSample: boolean; initial?: FieldState }) {
  const [state, setState] = useState<FieldState>(() => initial ?? (hasSample ? SAMPLE_STATE : IDLE));
  // a sample that has just gone is gone at once, before the effect below has said so
  const view = state.kind === 'sample' && !hasSample ? IDLE : state;
  const asking = useRef<AbortController | null>(null);

  useEffect(() => setState((was) => afterSample(was, hasSample)), [hasSample]);
  const told = useRef(asks);
  useEffect(() => {
    told.current = asks;
  });
  useEffect(() => {
    told.current.onKept(keptOf(view));
    told.current.onReady(readyOf(view));
  }, [view]);
  useEffect(() => () => asking.current?.abort(), []);

  const hold = (next: FieldState): void => {
    asking.current?.abort();
    setState(next);
  };
  const ask = (meanwhile: FieldState, answer: (signal: AbortSignal) => Promise<FieldState | null>): void => {
    hold(meanwhile);
    const control = new AbortController();
    asking.current = control;
    void answer(control.signal).then((next) => {
      if (next && !control.signal.aborted) setState(next);
    });
  };

  return {
    view,
    giveFile: (file: File): void => {
      const chosen = chosenOf(view);
      if (chosen) {
        ask({ kind: 'looking', name: file.name, chosen }, (signal) =>
          holdTo(chosen, file, asks.checkFile, { signal, troubled: (error) => reportTrouble('source.check', error, { online: navigator.onLine }) }),
        );
        return;
      }
      ask({ kind: 'looking', name: file.name }, (signal) =>
        searchFor(file, asks.find, { signal, sleep: wait, troubled: (error, { why, asked }) => reportTrouble('source.find', error, { why, asked, online: navigator.onLine }) }),
      );
    },
    /** the last thing taken goes: a file before the video it was held to */
    putDown: (): void => hold(letGo(view)),
    /** everything goes */
    empty: (): void => hold(IDLE),
  };
}
