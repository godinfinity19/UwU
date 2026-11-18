'use client';

import Image from 'next/image';
import { useEffect, useId, useRef, useState } from 'react';

import { duration } from '@/lib/format';
import { useT } from '@/lib/prefs';
import { PUBLISH_FIELDS } from '@/lib/publishing/options/catalogue';
import { INSTAGRAM, PINTEREST, TIKTOK } from '@/lib/publishing/options/limits';
import { PLATFORM_REGISTRY, type SocialPlatformId } from '@/lib/publishing/platforms';
import { Icon } from '@/components/ui/Icon';
import { Pills } from '@/components/ui/Pills';

import { coverFromFile, coverFromVideo, seekTo } from './image';

/**
 * ── A clip's cover (ADR-117, ADR-118) ────────────────────────────────────────
 *
 * The platform's own choice, a frame of the clip, or a picture of the person's. Facebook takes a picture (the
 * thumbnails edge), so a frame is drawn from the clip's small copy, which a run kept since media 0.3.0; Instagram
 * (`thumb_offset`) and TikTok (`video_cover_timestamp_ms`) take the frame's moment and draw it themselves, so they
 * need no picture and no small copy. A Pin is refused without a cover and takes a picture too (ADR-121), so it starts on
 * the clip's first frame, drawn, and is never offered Pinterest's own choice. YouTube's own cover is chosen in YouTube
 * for now, and Snapchat's and X's APIs take none (`CoverNote`).
 */

/** The platforms whose cover this window chooses, and the latest moment each takes. */
export type CoverPlatform = 'facebook' | 'instagram' | 'tiktok' | 'pinterest';
const LATEST_MS: Record<CoverPlatform, number> = {
  facebook: INSTAGRAM.coverAtMsMax,
  instagram: INSTAGRAM.coverAtMsMax,
  tiktok: TIKTOK.coverAtMsMax,
  pinterest: PINTEREST.secondsMax * 1000,
};
/** The platforms that take a picture, so a frame is drawn: Facebook's thumbnails edge, and a Pin's cover. */
const DRAWS_PICTURE: ReadonlySet<CoverPlatform> = new Set(['facebook', 'pinterest']);

/** The cover modes each platform is offered: a Pin has no cover of its own, so it is given a frame or a picture. */
function modesOf(platform: CoverPlatform, preview: string | null): readonly CoverPick['mode'][] {
  if (platform === 'pinterest') return preview ? ['frame', 'upload'] : ['upload'];
  if (platform === 'facebook') return preview ? ['auto', 'frame', 'upload'] : ['auto', 'upload'];
  return ['auto', 'frame'];
}

/** The cover a platform starts with: its own choice, or for a Pin the clip's first frame (or a picture to pick). */
export function firstCover(platform: CoverPlatform, preview: string | null): CoverPick {
  if (platform !== 'pinterest') return AUTO_COVER;
  return preview ? { mode: 'frame', atMs: 0, image: null } : { mode: 'upload', image: null };
}

/** Whether a cover is a picture ready to be sent: a frame drawn, or a picture picked. */
export const hasPicture = (cover: CoverPick): boolean => cover.mode !== 'auto' && cover.image !== null;

export type CoverPick =
  | { readonly mode: 'auto' }
  | { readonly mode: 'frame'; readonly atMs: number; readonly image: Blob | null }
  | { readonly mode: 'upload'; readonly image: Blob | null };

export const AUTO_COVER: CoverPick = { mode: 'auto' };

type Mode = CoverPick['mode'];

/** How long the slider rests before its frame is drawn. */
const SETTLE_MS = 250;
const THUMB = 'aspect-[9/16] w-[84px] shrink-0 rounded-lg';

/** A picture's address for an image, freed when the picture changes or leaves. */
function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return undefined;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

function CoverThumb({ url }: { url: string | null }) {
  const t = useT();
  if (url) return <Image src={url} alt={t('pub.f.cover.alt')} width={84} height={149} unoptimized className={`${THUMB} object-cover ring-1 ring-ink-150`} />;
  return (
    <span aria-hidden className={`${THUMB} grid place-items-center border border-dashed border-ink-200 bg-ink-50 text-ink-400`}>
      <Icon name="thumbnail" size={20} />
    </span>
  );
}

export function CoverPicker({
  platform,
  seconds,
  preview,
  value,
  onChange,
}: {
  platform: CoverPlatform;
  /** the clip's length, as its run reported it */
  seconds: number | null;
  /** the clip's small copy, when its run kept one */
  preview: string | null;
  value: CoverPick;
  onChange: (next: CoverPick) => void;
}) {
  const t = useT();
  const name = PLATFORM_REGISTRY[platform].name;
  const modes = modesOf(platform, preview);
  const words: Record<Mode, string> = { auto: t('pub.f.cover.auto', { platform: name }), frame: t('pub.f.cover.frame'), upload: t('pub.f.cover.upload') };
  const choose = (mode: Mode): void => onChange(mode === 'auto' ? AUTO_COVER : mode === 'frame' ? { mode, atMs: 0, image: null } : { mode, image: null });
  const hint =
    platform === 'pinterest'
      ? t(preview ? 'pub.f.cover.required' : 'pub.f.cover.requiredUpload', { platform: name })
      : platform === 'facebook' && !preview
        ? t('pub.f.cover.noFrame')
        : undefined;

  return (
    <div className="flex flex-col gap-3">
      <Pills legend={t('pub.f.cover')} value={value.mode} options={modes.map((mode) => ({ value: mode, label: words[mode] }))} onChange={choose} hint={hint} />
      {value.mode === 'frame' ? (
        <FramePicker
          drawsPicture={DRAWS_PICTURE.has(platform)}
          latestMs={LATEST_MS[platform]}
          seconds={seconds}
          preview={preview}
          atMs={value.atMs}
          onChange={(atMs, image) => onChange({ mode: 'frame', atMs, image })}
        />
      ) : null}
      {value.mode === 'upload' ? <UploadPicker image={value.image} onChange={(image) => onChange({ mode: 'upload', image })} /> : null}
    </div>
  );
}

/**
 * A platform whose cover this window does not choose: one whose API takes a cover the product does not send yet
 * (YouTube's), or one whose API takes none (Snapchat's), as the catalogue says. Said plainly, never drawn as a control
 * that does nothing (ADR-058).
 */
export function CoverNote({ platform }: { platform: SocialPlatformId }) {
  const t = useT();
  const coming = PUBLISH_FIELDS[platform].some((field) => field.id === 'cover' && field.state === 'soon');
  return (
    <p className="flex items-center gap-2 rounded-lg border border-dashed border-ink-200 bg-white/60 px-4 py-3 text-body text-ink-700">
      <Icon name="info" size={14} className="shrink-0 text-ink-500" />
      {t(coming ? 'pub.f.cover.soon' : 'pub.f.cover.none', { platform: PLATFORM_REGISTRY[platform].name })}
    </p>
  );
}

/**
 * A moment of the clip, chosen on a slider over its small copy. Once the slider rests, the moment is kept, and its
 * frame drawn when the platform takes a picture; a frame drawn for a moment already left behind is dropped.
 */
function FramePicker({
  drawsPicture,
  latestMs,
  seconds,
  preview,
  atMs,
  onChange,
}: {
  drawsPicture: boolean;
  /** the latest moment the platform takes as a cover */
  latestMs: number;
  seconds: number | null;
  preview: string | null;
  atMs: number;
  onChange: (atMs: number, image: Blob | null) => void;
}) {
  const t = useT();
  const id = useId();
  const hintId = useId();
  const video = useRef<HTMLVideoElement | null>(null);
  const turn = useRef(0);
  const report = useRef(onChange);
  useEffect(() => {
    report.current = onChange;
  });
  const [at, setAt] = useState(atMs / 1000);
  const limit = Math.max(0, Math.min(seconds ?? 0, latestMs / 1000));

  useEffect(() => {
    const mine = ++turn.current;
    const timer = setTimeout(() => {
      void (async () => {
        const element = video.current;
        if (element) await seekTo(element, at);
        const image = element && drawsPicture ? await coverFromVideo(element) : null;
        if (mine === turn.current) report.current(Math.round(at * 1000), image);
      })();
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [at, drawsPicture]);

  return (
    <div className="flex items-start gap-4">
      {preview ? (
        <video ref={video} src={preview} muted playsInline preload="auto" aria-hidden tabIndex={-1} className={`${THUMB} bg-ink-100 object-cover ring-1 ring-ink-150`} />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={id} className="eyebrow">
            {t('pub.f.cover.frameLabel')}
          </label>
          <span className="font-mono text-mono-sm tabular-nums text-ink-700">{t('pub.f.cover.at', { time: duration(at) })}</span>
        </div>
        <input
          id={id}
          type="range"
          min={0}
          max={limit}
          step={0.1}
          value={Math.min(at, limit)}
          disabled={limit === 0}
          onChange={(event) => setAt(Number(event.target.value))}
          aria-valuetext={duration(at)}
          aria-describedby={hintId}
          className="h-6 w-full cursor-pointer accent-ink-900"
        />
        <p id={hintId} className="text-xs text-ink-600">
          {t('pub.f.cover.frameHint')}
        </p>
      </div>
    </div>
  );
}

/** A picture of the person's: read and made small enough here, or refused with why. */
export function UploadPicker({ image, onChange, legend }: { image: Blob | null; onChange: (image: Blob | null) => void; legend?: string }) {
  const t = useT();
  const hintId = useId();
  const statusId = useId();
  const url = useObjectUrl(image);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);

  return (
    <div className="flex items-start gap-4">
      <CoverThumb url={url} />
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        {legend ? <span className="eyebrow">{legend}</span> : null}
        <label className="relative inline-flex h-[38px] cursor-pointer items-center gap-2 rounded-full border border-ink-200 bg-white px-4 text-body font-medium text-ink-800 transition-colors duration-150 ease-brand hover:border-ink-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40">
          <input
            type="file"
            accept="image/jpeg,image/png"
            aria-describedby={`${hintId} ${statusId}`}
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // the same file chosen twice still answers
              event.target.value = '';
              if (!file) return;
              setReading(true);
              void coverFromFile(file).then((made) => {
                setReading(false);
                setFailed(made === null);
                onChange(made);
              });
            }}
          />
          <Icon name={reading ? 'spinner' : 'upload'} size={15} className={reading ? 'animate-spin motion-reduce:animate-none' : undefined} />
          {t('pub.f.cover.pick')}
        </label>
        <p id={hintId} className="text-xs text-ink-600">
          {t('pub.f.cover.uploadHint')}
        </p>
        <p id={statusId} role="status" className="text-xs text-critical-ink">
          {failed ? t('pub.f.cover.failed') : ''}
        </p>
      </div>
    </div>
  );
}
