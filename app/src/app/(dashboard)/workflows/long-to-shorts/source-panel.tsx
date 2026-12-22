'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { fileSize } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';

import { uploadSource, type Held, type SourceWay, type UploadStop, type WayAnswer } from '../source-upload';

/**
 * ── The video's own file, added to the run that waits for it (ADR-173, YT-4) ─
 *
 * The person picks the file, and it goes to the run in stretches (`source-upload.ts`) while the page is open, with
 * how much is in said as it goes. An upload that stopped is tried again with the same file: it goes on where the
 * run stopped, never from the start. The bytes go to the person's own server, through the run's route.
 */

type Sending =
  | { readonly state: 'idle' }
  | { readonly state: 'sending'; readonly received: number; readonly total: number }
  | { readonly state: 'done' }
  | { readonly state: 'stopped'; readonly stop: UploadStop };

const retryAfterOf = (res: Response): number | null => {
  const seconds = Number(res.headers.get('retry-after') ?? '');
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
};

/** The run's route, as the upload meets it: what it said, read only as far as the numbers. */
async function answerOf(res: Response): Promise<WayAnswer> {
  if (res.status !== 200) return { status: res.status, retryAfterSeconds: retryAfterOf(res) };
  const body: unknown = await res.json().catch(() => null);
  const received = typeof body === 'object' && body !== null ? (body as Partial<Held>) : null;
  const isHeld = received && typeof received.received === 'number' && (typeof received.total === 'number' || received.total === null);
  return { status: isHeld ? 200 : 502, received: isHeld ? (received as Held) : null };
}

function wayTo(runId: string): SourceWay {
  const address = `/api/clips/${encodeURIComponent(runId)}/source`;
  return {
    ask: async () => answerOf(await fetch(address, { cache: 'no-store' })),
    send: async (offset, total, bytes) =>
      answerOf(await fetch(`${address}?${new URLSearchParams({ offset: String(offset), total: String(total) })}`, { method: 'POST', body: bytes })),
  };
}

export function SourcePanel({ runId }: { runId: string }) {
  const t = useT();
  const locale = useLocale();
  const hintId = useId();
  const [sending, setSending] = useState<Sending>({ state: 'idle' });
  const [file, setFile] = useState<File | null>(null);
  const stopper = useRef<AbortController | null>(null);

  // the page leaving stops the upload: the run keeps what came in, and the same file goes on from there
  useEffect(() => () => stopper.current?.abort(), []);

  const send = async (chosen: File) => {
    stopper.current?.abort();
    const stop = new AbortController();
    stopper.current = stop;
    setFile(chosen);
    setSending({ state: 'sending', received: 0, total: chosen.size });
    const end = await uploadSource(chosen, wayTo(runId), {
      signal: stop.signal,
      onProgress: (received, total) => setSending({ state: 'sending', received, total }),
    });
    if (stopper.current === stop) setSending(end.ok ? { state: 'done' } : { state: 'stopped', stop: end.stop });
  };

  if (sending.state === 'done') {
    return (
      <p role="status" className="flex items-center gap-2 text-body text-ink-900">
        <Icon name="check" size={14} strokeWidth={2.25} className="shrink-0 text-success-ink" />
        {t('source.done')}
      </p>
    );
  }

  if (sending.state === 'sending') {
    const share = sending.total > 0 ? Math.floor((sending.received / sending.total) * 100) : 0;
    return (
      <div className="flex flex-col gap-2">
        <div
          role="progressbar"
          aria-label={t('source.sending.label')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={share}
          className="h-1.5 overflow-hidden rounded-full bg-ink-900/10"
        >
          <span className="bg-brand-mark block h-full rounded-full transition-[width] motion-reduce:transition-none" style={{ width: `${share}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="tnum text-xs text-ink-700">
            {t('source.sending', { sent: fileSize(sending.received, locale), total: fileSize(sending.total, locale) })}
          </p>
          <button type="button" onClick={() => stopper.current?.abort()} className="rounded-sm text-xs font-medium text-brand-700 hover:underline">
            {t('source.stop')}
          </button>
        </div>
        <p className="text-xs text-ink-600">{t('source.keepOpen')}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {sending.state === 'stopped' && sending.stop === 'stopped' ? (
        // the person's own stop is no failure: said plainly, not as an alarm
        <p role="status" className="text-body text-ink-700">
          {t('source.why.stopped')}
        </p>
      ) : sending.state === 'stopped' ? (
        <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
          {t(`source.why.${sending.stop}`)}
        </p>
      ) : null}
      {/* the picker wears the window's paper capsule (as the cover's does): the input lies over its own words */}
      <label className="relative inline-flex h-[38px] w-fit cursor-pointer items-center gap-2 rounded-full border border-ink-200 bg-white px-5 text-body font-medium text-ink-800 transition-colors duration-150 ease-brand hover:border-ink-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40">
        <input
          type="file"
          accept="video/*"
          aria-describedby={hintId}
          className="absolute inset-0 cursor-pointer opacity-0"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // the same file chosen twice still answers
            event.target.value = '';
            if (chosen) void send(chosen);
          }}
        />
        <Icon name="upload" size={15} />
        {t(sending.state === 'stopped' && file ? 'source.again' : 'source.add')}
      </label>
      <p id={hintId} className="text-xs text-ink-600">
        {t('source.hint')}
      </p>
    </div>
  );
}
