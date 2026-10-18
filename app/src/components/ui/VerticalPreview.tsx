'use client';

import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { duration, hoursSince, span } from '@/lib/format';
import { T } from '@/lib/motion';
import type { Clip, SourceVideo } from '@/lib/types';
import { deriveQuality } from '@/lib/studio/derive';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * The 9:16 preview.
 *
 * Two things here are the whole point.
 *
 * **1 — the link expires, so the component knows when.** Media is private and
 * reachable only through a presigned URL that lives for one hour. A card left
 * open for sixty-one minutes silently becomes a broken video, and a broken
 * video looks like a broken product. So the preview holds its own expiry, and
 * five minutes before the end it stops offering playback and offers a refresh
 * instead. Expiry becomes a state with a button, not an error with a shrug.
 *
 * **2 — it tells the truth about resolution.** A 9:16 crop out of a 16:9 frame
 * is 607px wide at 1080p, and the pipeline scales it to 1080. That is always an
 * enlargement. CRF 17 keeps it faithful but cannot add detail that was never
 * recorded, and saying so on the card costs nothing next to finding out after
 * publishing.
 */

type Props = {
  clip: Clip;
  source?: SourceVideo | undefined;
  /** when the presigned URL dies; null while one has not been minted */
  expiresAt?: string | null;
  onRefresh?: () => void;
  size?: 'sm' | 'md';
  className?: string;
};

const REFRESH_WINDOW_MIN = 5;

export function VerticalPreview({ clip, source, expiresAt = null, onRefresh, size = 'md', className }: Props) {
  const reduce = useReduce();
  const [playing, setPlaying] = useState(false);

  const minutesLeft = expiresAt === null ? null : Math.round(-hoursSince(expiresAt) * 60);
  const stale = minutesLeft !== null && minutesLeft <= REFRESH_WINDOW_MIN;
  const quality = source ? deriveQuality(source) : { known: false as const };

  /* A preview that was playing when its link went stale has to stop, or the
     element ends up requesting a dead URL and the browser logs a network error
     the user never caused. */
  useEffect(() => {
    if (stale) setPlaying(false);
  }, [stale]);

  return (
    <figure
      className={cn(
        'group/prev relative isolate overflow-hidden rounded-lg border border-ink-150 bg-ink-900',
        size === 'sm' ? 'w-[92px]' : 'w-full',
        className,
      )}
      style={{ aspectRatio: '9 / 16' }}
    >
      {/* The tinted field. In the design source this WAS the preview; here it is the
          backdrop the real poster sits on, and the fallback when there is no poster
          to show — an older clip outside the loader's signing window, or a row whose
          encode has not landed yet. Either way it is a designed state, never a
          broken image. */}
      <span
        aria-hidden
        className="absolute inset-0"
        style={{
          background: `linear-gradient(158deg, ${source?.tint ?? 'var(--ink-700)'} 0%, var(--ink-900) 72%)`,
        }}
      />

      {/* The real frame. `clip.thumbnailUrl` is a short-lived signed URL for a
          private object, so it is read off the clip rather than passed in — every
          existing call site gets real media without changing. */}
      {clip.thumbnailUrl ? (
        // reason: next/image is wrong for a signed URL. The optimiser fetches the
        // source itself and caches the result by path, so it would bake in a
        // signature that expires within the hour and then serve a broken image
        // from cache; it would also need a remotePatterns entry per storage host.
        // The element is decorative (alt=""), lazy, and sized by the 9:16 figure,
        // so the LCP concern the rule guards against does not apply here.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={clip.thumbnailUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}

      <span aria-hidden className="hatch absolute inset-0 opacity-25" />
      <span aria-hidden className="grain absolute inset-0" />
      <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-1/2" />

      {/* play / refresh — one slot, whichever the state calls for */}
      {size === 'md' ? (
        <div className="absolute inset-0 grid place-items-center">
          {stale ? (
            <button
              type="button"
              onClick={onRefresh}
              className="on-ink flex flex-col items-center gap-2 rounded-lg border border-white/25 bg-ink-900/70 px-4 py-3 text-white backdrop-blur-[6px] transition-colors duration-150 ease-brand hover:bg-ink-900/85"
            >
              <Icon name="refresh" size={18} />
              <span className="text-xs font-medium">Refresh preview</span>
              <span className="font-mono text-mono-sm text-white/60">Link valid for 1 hour</span>
            </button>
          ) : (
            <motion.button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? 'Pause' : 'Play'}
              initial={false}
              animate={reduce ? undefined : { scale: playing ? 0.9 : 1 }}
              transition={T.fast}
              className="grid h-[46px] w-[46px] place-items-center rounded-full border border-white/35 bg-ink-900/45 text-white backdrop-blur-[6px] transition-colors duration-150 ease-brand hover:border-white/70 hover:bg-ink-900/65"
            >
              <Icon name={playing ? 'pause' : 'play'} size={18} className={playing ? '' : 'ms-[2px]'} />
            </motion.button>
          )}
        </div>
      ) : null}

      {/* the honest readout, bottom of frame */}
      <figcaption className="on-ink absolute inset-x-0 bottom-0 flex flex-col gap-[3px] p-2">
        <span className="ltr-num font-mono text-mono-sm text-white/85 tabular-nums">
          {size === 'md' ? span(clip.startSec, clip.endSec) : duration(clip.endSec - clip.startSec)}
        </span>
        {size === 'md' ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-[2px] font-mono text-mono-sm text-white/55">
            <span className="ltr-num tabular-nums">1080×1920</span>
            {quality.known ? (
              <>
                <span aria-hidden>·</span>
                <span className={cn('ltr-num tabular-nums', quality.soft && 'text-warning-lift')}>
                  from {quality.cropWidth}px · ×{quality.upscale.toFixed(2)} upscale
                </span>
              </>
            ) : (
              <>
                <span aria-hidden>·</span>
                <span>Source resolution unknown</span>
              </>
            )}
          </span>
        ) : null}
      </figcaption>

      {/* the expiry counter is only interesting while it still means something */}
      {minutesLeft !== null && !stale && size === 'md' ? (
        <span className="absolute end-2 top-2 rounded-sm border border-white/20 bg-ink-900/55 px-[6px] py-[2px] font-mono text-mono-sm text-white/70 tabular-nums backdrop-blur-[4px]">
          Link {minutesLeft}m
        </span>
      ) : null}
    </figure>
  );
}
