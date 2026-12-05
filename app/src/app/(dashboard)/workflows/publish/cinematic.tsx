'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { duration } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

import { useClipsSource } from '../clips-source';

import type { PreviewHandle } from './clip-preview';
import type { Covers } from './cover-model';
import { coverFromPainted } from './image';
import { useObjectUrl } from './object-url';

/**
 * ── The clip's cinematic cover, made in the window (ADR-151) ─────────────────
 *
 * The owner's order of 2026-12-05: the cover is the moment the speaker smiles, the speaker cut out and set in a new
 * scene, and no face ever changed. Three steps, two on the server and one here between them: the editor names the
 * moment from the clip's small copy (`pickCoverMoment`), this window draws that frame from the video it plays, and the
 * editor paints the cover from it and compares it with the frame (`paintCover`). The job lives with the window, not
 * with the cover step, so moving between the steps never throws a cover away, and a cover that lands after the window
 * closed still reaches the clip, whose covers the page keeps. Nothing is made until the person asks: each cover costs.
 */

export type CinematicStage = 'idle' | 'finding' | 'painting' | 'made' | 'held' | 'noFace' | 'failed';

export type Cinematic = {
  readonly stage: CinematicStage;
  /** why the last ask failed, in the page's words */
  readonly failure: MessageKey | null;
  /** the moment the cover is painted from, once the editor has named it */
  readonly atMs: number | null;
  /** whether the speaker smiles at that moment, or it is only the clearest one of their face */
  readonly smiling: boolean;
  /** the last cover made for this clip, kept so choosing it again needs no second painting */
  readonly made: { readonly atMs: number; readonly image: Blob } | null;
  readonly busy: boolean;
  readonly make: () => void;
};

type State = Omit<Cinematic, 'busy' | 'make' | 'made'>;

/** Whether the editor is there today to paint a cover: read once as the window opens, and false until it answers. */
export function useEditorReady(): boolean {
  const { editor } = useClipsSource();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!editor) return undefined;
    let live = true;
    editor
      .read()
      .then((answer) => {
        if (live) setReady(answer.ok && answer.value.ready);
      })
      .catch(() => {
        // not heard: the cinematic cover is not offered, and every other cover is
      });
    return () => {
      live = false;
    };
  }, [editor]);
  return ready;
}

/** The cinematic cover's job for one clip, run by the window that holds the clip's one video. */
export function useCinematic({
  runId,
  clip,
  preview,
  covers,
  onCovers,
}: {
  runId: string;
  clip: number;
  preview: { readonly current: PreviewHandle | null };
  covers: Covers;
  onCovers: (next: Covers) => void;
}): Cinematic {
  const { editor } = useClipsSource();
  const kept = covers.shared.mode === 'cinematic' && covers.shared.image ? { atMs: covers.shared.atMs, image: covers.shared.image } : null;
  const [made, setMade] = useState(kept);
  const [state, setState] = useState<State>(() => ({ stage: kept ? 'made' : 'idle', failure: null, atMs: kept?.atMs ?? null, smiling: kept !== null }));
  const latest = useRef({ covers, onCovers });
  const turn = useRef(0);
  useEffect(() => {
    latest.current = { covers, onCovers };
  });

  const make = useCallback(() => {
    if (!editor) return;
    const mine = ++turn.current;
    const current = (): boolean => mine === turn.current;
    const failed = (failure: MessageKey): void => {
      if (current()) setState((now) => ({ ...now, stage: 'failed', failure }));
    };
    void (async () => {
      setState({ stage: 'finding', failure: null, atMs: null, smiling: false });
      const moment = await editor.pick(runId, clip).catch(() => null);
      if (!current()) return;
      if (!moment) return failed('editor.err.unavailable');
      if (!moment.ok) return failed(moment.key);
      const { atMs, face, smiling } = moment.value;
      if (!face) return setState({ stage: 'noFace', failure: null, atMs, smiling: false });
      setState({ stage: 'painting', failure: null, atMs, smiling });

      // the frame is drawn from the video the window plays: only the page holds the clip's picture
      const frame = (await preview.current?.frameAt(atMs / 1000)) ?? null;
      if (!current()) return;
      if (!frame) return failed('pub.cover.err.frame');
      const form = new FormData();
      form.set('run', runId);
      form.set('frame', frame, 'frame.jpg');
      const painted = await editor.paint(form).catch(() => null);
      if (!current()) return;
      if (!painted) return failed('editor.err.unavailable');
      if (!painted.ok) return failed(painted.key);
      if ('held' in painted.value) return setState({ stage: 'held', failure: null, atMs, smiling });
      const image = await coverFromPainted(painted.value.image);
      if (!current()) return;
      if (!image) return failed('editor.err.failed');

      setMade({ atMs, image });
      setState({ stage: 'made', failure: null, atMs, smiling });
      // the cover lands as the clip's, unless the person chose another kind while it was being made
      const now = latest.current;
      if (now.covers.shared.mode === 'cinematic') now.onCovers({ ...now.covers, shared: { mode: 'cinematic', atMs, image } });
    })();
  }, [editor, runId, clip, preview]);

  return { ...state, made, busy: state.stage === 'finding' || state.stage === 'painting', make };
}

/** Each step of the making, as the person reads it while it runs. */
const STEPS: readonly { readonly stage: 'finding' | 'painting'; readonly words: MessageKey }[] = [
  { stage: 'finding', words: 'pub.cover.cine.finding' },
  { stage: 'painting', words: 'pub.cover.cine.painting' },
];

/** The steps of the making, the one under way turning, the ones done ticked. */
function Making({ stage }: { stage: 'finding' | 'painting' }) {
  const t = useT();
  const at = STEPS.findIndex((step) => step.stage === stage);
  return (
    <ol className="flex flex-col gap-2">
      {STEPS.map((step, index) => {
        const done = index < at;
        const now = index === at;
        return (
          <li key={step.stage} className="flex items-center gap-2.5 text-sm" aria-current={now ? 'step' : undefined}>
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-ink-700 ring-1 ring-ink-150">
              <Icon name={done ? 'check' : now ? 'spinner' : 'wand'} size={13} className={now ? 'animate-spin motion-reduce:animate-none' : undefined} />
            </span>
            <span className={now ? 'font-medium text-ink-900' : 'text-ink-600'}>{t(step.words)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The cinematic cover as the cover step shows it: what it is before it is asked for, its steps while it is made, the
 * cover once it is, and why not when it was held. `onUseMoment` sets the frame it was painted from as the cover.
 */
export function CinematicMaker({ cinematic, onUseMoment }: { cinematic: Cinematic; onUseMoment: (atMs: number) => void }) {
  const t = useT();
  const url = useObjectUrl(cinematic.stage === 'made' ? (cinematic.made?.image ?? null) : null);
  const { stage, atMs, failure } = cinematic;
  const at = atMs === null ? '' : duration(atMs / 1000);

  return (
    <div className="sheet-tile flex flex-col gap-3 p-3.5">
      <div role="status" aria-live="polite" className="flex flex-col gap-3">
        {stage === 'idle' ? <p className="text-sm text-ink-700">{t('pub.cover.cine.lede')}</p> : null}
        {stage === 'finding' || stage === 'painting' ? <Making stage={stage} /> : null}
        {stage === 'made' && url ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- reason: the cover the editor painted, read from memory by its object address */}
            <img src={url} alt={t('pub.cover.cine.alt')} className="aspect-[9/16] w-20 shrink-0 rounded-md object-cover ring-1 ring-ink-150" />
            <p className="min-w-0 flex-1 text-sm text-ink-700">{t(cinematic.smiling ? 'pub.cover.cine.made' : 'pub.cover.cine.madeClearest', { time: at })}</p>
          </div>
        ) : null}
        {stage === 'held' ? <p className="text-sm text-ink-700">{t('pub.cover.cine.held')}</p> : null}
        {stage === 'noFace' ? <p className="text-sm text-ink-700">{t('pub.cover.cine.noFace')}</p> : null}
        {stage === 'failed' && failure ? <p className="text-sm text-critical-ink">{t(failure)}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* held back with `aria-disabled` while the cover is made, never removed or `disabled`: the button pressed
            from the keyboard keeps the focus, and the status above says what is under way */}
        <Button
          size="sm"
          variant={stage === 'idle' ? 'tonal' : 'paper'}
          icon={stage === 'idle' ? 'wand' : 'refresh'}
          aria-disabled={cinematic.busy || undefined}
          className="aria-disabled:cursor-not-allowed"
          onClick={cinematic.busy ? undefined : cinematic.make}
        >
          {t(stage === 'idle' ? 'pub.cover.cine.make' : 'pub.cover.cine.again')}
        </Button>
        {(stage === 'held' || stage === 'noFace') && atMs !== null ? (
          <Button size="sm" variant="ghost" icon="film" onClick={() => onUseMoment(atMs)}>
            {t('pub.cover.cine.useMoment')}
          </Button>
        ) : null}
      </div>
      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="info" size={13} className="mt-px shrink-0" />
        {t('pub.cover.cine.note')}
      </p>
    </div>
  );
}
