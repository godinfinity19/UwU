import { useEffect, useRef, useState } from 'react';

import { reportTrouble } from '@/lib/observability/client';
import type { NamedVideo } from '@/lib/templates/content-repost/find';

import { holdTo, nameByLink, type CheckFile, type ReadLink } from './named-video';
import {
  IDLE,
  SAMPLE_STATE,
  afterSample,
  chosenOf,
  draftOf,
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
  readonly readLink: ReadLink;
  readonly checkFile: CheckFile;
  /** told each time what there is to start on changes */
  readonly onReady: (ready: FieldReady | null) => void;
  /** told each time the video a fresh mounting of the field should open on changes */
  readonly onKept: (kept: KeptState | null) => void;
};

/**
 * ── The one field's state (`source-field.tsx`) ──────────────────────────────
 *
 * What it holds, the text typed in it, and the one ask under way: a link being read, or a file being looked for on the
 * channel or held to the named video. Another ask, or letting go, ends the one before it, whose answer then changes
 * nothing. A file that comes while a link is being read is no other ask: it waits for the video that link names. Its
 * rules are `source-field-model.ts` and `named-video.ts`.
 */
export function useField({ hasSample, initial, ...asks }: FieldAsks & { hasSample: boolean; initial?: FieldState }) {
  const [state, setState] = useState<FieldState>(() => initial ?? (hasSample ? SAMPLE_STATE : IDLE));
  const [draft, setDraft] = useState(() => draftOf(initial));
  // a sample that has just gone is gone at once, before the effect below has said so
  const view = state.kind === 'sample' && !hasSample ? IDLE : state;
  const asking = useRef<AbortController | null>(null);
  /** the file that came while the link under way was still being read */
  const waiting = useRef<File | null>(null);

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
    waiting.current = null;
    setState(next);
  };
  const ask = (meanwhile: FieldState, answer: (signal: AbortSignal) => Promise<FieldState | null>): void => {
    hold(meanwhile);
    const control = new AbortController();
    asking.current = control;
    void answer(control.signal).then((next) => {
      if (!next || control.signal.aborted) return;
      setState(next);
      setDraft(draftOf(next));
    });
  };

  const checking = (chosen: NamedVideo, file: File): FieldState => ({ kind: 'looking', name: file.name, chosen });
  const check = (chosen: NamedVideo, file: File, signal: AbortSignal): Promise<FieldState | null> =>
    holdTo(chosen, file, asks.checkFile, { signal, troubled: (error) => reportTrouble('source.check', error, { online: navigator.onLine }) });
  const read = async (link: string, signal: AbortSignal): Promise<FieldState | null> => {
    const named = await nameByLink(link, asks.readLink, { signal, troubled: (error) => reportTrouble('source.link', error, { online: navigator.onLine }) });
    const file = waiting.current;
    const video = named && chosenOf(named);
    if (!video || !file) return named;
    setState(checking(video, file));
    setDraft('');
    return check(video, file, signal);
  };

  return {
    view,
    draft,
    /** a link given whole, or a text its person says is one */
    giveLink: (text: string): void => {
      const link = text.trim();
      if (link === '') return;
      setDraft(link);
      // a held Enter key says the same link many times a second, and each ask is one of the workspace's allowance
      if (view.kind === 'reading' && view.link === link) return;
      ask({ kind: 'reading', link }, (signal) => read(link, signal));
    },
    giveFile: (file: File): void => {
      if (view.kind === 'reading') {
        waiting.current = file;
        return;
      }
      const chosen = chosenOf(view);
      setDraft('');
      if (chosen) {
        ask(checking(chosen, file), (signal) => check(chosen, file, signal));
        return;
      }
      ask({ kind: 'looking', name: file.name }, (signal) =>
        searchFor(file, asks.find, { signal, sleep: wait, troubled: (error, { why, asked }) => reportTrouble('source.find', error, { why, asked, online: navigator.onLine }) }),
      );
    },
    /** the text as it is typed: what was said of the one before it no longer stands */
    type: (text: string): void => {
      setDraft(text);
      if (view.kind === 'reading' || view.kind === 'refused') hold(IDLE);
    },
    /** the last thing taken goes: a file before the video it was held to */
    putDown: (): void => {
      setDraft('');
      hold(letGo(view));
    },
    /** everything goes */
    empty: (): void => {
      setDraft('');
      hold(IDLE);
    },
  };
}
