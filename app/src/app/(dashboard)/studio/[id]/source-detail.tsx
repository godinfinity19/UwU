'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { startClipJob } from '@/app/(dashboard)/pipeline/actions';

import { cn } from '@/lib/cn';
import { duration, fullDate } from '@/lib/format';
import { useLabels, usePrefs, useT } from '@/lib/prefs';
import { deriveQuality } from '@/lib/studio/derive';
import { useStudio } from '@/lib/studio/provider';
import { ClipCard } from '@/components/clips/ClipCard';
import { CoverImage } from '@/components/media/cover-image';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { SourceMap } from '@/components/ui/SourceMap';
import { ErrorState } from '@/components/ui/States';
import { ClaimNotice } from '../studio-sources';

/** The per-request signed media for one clip — never in the cached snapshot. */
export type ClipMedia = {
  /** presigned poster; null before the encode lands, or after R2's 10-day sweep */
  thumbUrl: string | null;
  /** presigned MP4 — the only way to actually watch the encode */
  previewUrl: string | null;
  /** the public post URL, for platforms that expose one */
  postUrl: string | null;
  postPlatform: string | null;
};

/**
 * One source, and the clips that came out of it.
 *
 * The map at the top is the point of the page: it shows *which parts* of the
 * recording were used, which is the only way to see whether the model is mining
 * one good stretch three times or actually reading the whole hour.
 *
 * Every action here reaches a Server Action or is a real navigation. The reference
 * toasted "opening on YouTube" and "back in the queue" and did neither; the first
 * is now the source's own URL and the second re-runs `startClipJob` on it, which
 * is the same path the paste-a-link sheet uses and deliberately bypasses the
 * pipeline's dedup — an explicit human retry must not be silently skipped.
 */
export function SourceDetail({
  sourceId,
  cover,
  media,
}: {
  sourceId: string;
  cover: string | null;
  media: Record<string, ClipMedia>;
}): React.ReactElement {
  const { view, retry, toast } = useStudio();
  const { locale } = usePrefs();
  const t = useT();
  const L = useLabels();
  const router = useRouter();
  const [hovered, setHovered] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const source = view.sources.all.find((s) => s.id === sourceId);

  /**
   * The server already proved this id exists and belongs to the org — it would
   * have 404'd otherwise. So a miss here means only one thing: the row is older
   * than the snapshot's cap. Saying that and offering a refetch is honest; a
   * `notFound()` would tell the owner their video was deleted.
   */
  if (!source) {
    return (
      <ErrorState
        headline={t('studio.details')}
        cause="The source exists in the database but is outside the latest data snapshot — refresh the page."
        onRetry={retry}
      />
    );
  }

  const clips = view.clips.all.filter((c) => c.sourceId === source.id);
  const quality = deriveQuality(source);
  const short = source.status === 'done' && clips.length < 3;

  /* A real re-run, not a queue animation: the same trigger the manual-URL sheet
     fires, on this source's own link. Its message says whether the run started
     and whether this video had been cut before, so it is shown verbatim. */
  const reprocess = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const form = new FormData();
    form.set('url', source.url);
    const res = await startClipJob(null, form);
    setBusy(false);
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not start processing.');
    if (res?.ok) router.refresh();
  };

  return (
    <>
      <PageHeader
        title={source.title}
        back={{ href: '/studio', label: t('nav.studio') }}
        lede={`${t('unit.clips', { n: clips.length })} · ${duration(source.durationSec)} · ${fullDate(source.createdAt, locale)}`}
        actions={
          <>
            <ExternalAction href={source.url} icon="external" label={t('action.originalSource')} />
            {source.status === 'error' ? (
              <Button variant="solid" icon="refresh" disabled={busy} onClick={() => void reprocess()}>
                {t('action.reprocess')}
              </Button>
            ) : null}
          </>
        }
      />

      {source.status === 'processing' && source.claimedAt !== null ? <ClaimNotice source={source} /> : null}

      {source.error !== null ? (
        <Callout tone="bad" icon="alert" title={t('studio.downloadFailed')}>
          {/* the worker's words, verbatim — a translated error is an error you
              cannot search for */}
          <p className="ltr-num font-mono text-mono-lg leading-relaxed">{source.error}</p>
        </Callout>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHead title={t('studio.map.title')} sub={t('studio.map.sub')} />
          {clips.length > 0 ? (
            <SourceMap source={source} clips={clips} activeId={hovered} onHover={setHovered} />
          ) : (
            <p className="py-6 text-center text-body text-ink-500">{t('studio.map.noClips')}</p>
          )}
        </Card>

        <Card className="lg:col-span-4">
          <CardHead title={t('studio.details')} />

          {/**
           * The one real image on this page. The source has no poster of its own,
           * so this is its first clip's thumbnail, signed on the server for this
           * request. `CoverImage` falls back to the tinted field when the link
           * 404s — which it will once R2's ten-day lifecycle has swept the object.
           */}
          <span
            className="relative mb-4 block aspect-video overflow-hidden rounded-lg border border-ink-150"
            style={{ background: `linear-gradient(148deg, ${source.tint} 0%, var(--ink-900) 78%)` }}
          >
            <CoverImage
              src={cover}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              fallback={
                <>
                  <span aria-hidden className="hatch absolute inset-0 opacity-25" />
                  <span aria-hidden className="grain absolute inset-0" />
                  <span className="absolute inset-0 grid place-items-center text-white/45">
                    <Icon name="film" size={22} />
                  </span>
                </>
              }
            />
          </span>

          <dl>
            <KV
              k={t('studio.kv.status')}
              v={
                <StatusPill
                  tone={source.status === 'done' ? 'ok' : source.status === 'error' ? 'bad' : 'info'}
                >
                  {L.status(source.status)}
                </StatusPill>
              }
            />
            <KV k={t('studio.kv.duration')} v={duration(source.durationSec)} mono />
            <KV
              k={t('studio.kv.sourceFrame')}
              v={quality.known ? `${quality.sourceWidth}×${quality.sourceHeight}` : t('studio.unknownFrame')}
              mono
            />
            <KV k={t('studio.kv.cropWidth')} v={quality.known ? `${quality.cropWidth}px` : '—'} mono />
            <KV
              k={t('studio.kv.upscale')}
              v={
                quality.known ? (
                  <span className={cn(quality.soft && 'text-warning-ink')}>×{quality.upscale.toFixed(2)}</span>
                ) : (
                  '—'
                )
              }
              mono
            />
            <KV k={t('studio.kv.platformId')} v={source.platformVideoId || '—'} mono />
            <KV k={t('studio.kv.clips')} v={t('studio.kv.clipsOf3', { n: clips.length })} mono />
          </dl>

          {/* the honest note about what CRF 17 can and cannot do */}
          {quality.known && quality.soft ? (
            <p className="mt-3 flex items-start gap-2 rounded-in border border-warning-line bg-warning-wash/60 px-3 py-2 text-xs leading-relaxed text-warning-ink">
              <Icon name="info" size={13} className="mt-[2px] shrink-0" />
              <span>{t('studio.softNote', { w: quality.cropWidth, x: quality.upscale.toFixed(2) })}</span>
            </p>
          ) : null}

          {short ? (
            <p className="mt-3 flex items-start gap-2 rounded-in border border-ink-200 bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
              <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
              <span>{t('studio.shortNote', { n: clips.length })}</span>
            </p>
          ) : null}
        </Card>
      </div>

      <RevealGroup className="grid gap-4 lg:grid-cols-2">
        {clips.map((clip) => {
          const m = media[clip.id];
          return (
            <RevealItem key={clip.id}>
              <div
                onMouseEnter={() => setHovered(clip.id)}
                onMouseLeave={() => setHovered(null)}
                className={cn(
                  'rounded-card transition-shadow duration-240 ease-brand',
                  hovered === clip.id && 'shadow-card ring-1 ring-brand-300',
                )}
              >
                <ClipCard clip={clip} source={source} />

                {/**
                 * The signed media, kept reachable.
                 *
                 * `ClipCard`'s 9:16 preview is a drawn placeholder — the landed
                 * design system has no slot for a real poster or a playable file —
                 * so the presigned links this page fetches would otherwise be
                 * loaded and thrown away. These two are the real ones: the encode
                 * itself, and the published post where the platform exposes a URL.
                 */}
                <div className="flex flex-wrap items-center gap-4 px-3 pb-1 pt-2">
                  {m?.previewUrl ? (
                    <a
                      href={m.previewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-[5px] text-xs text-ink-500 underline-offset-2 transition-colors duration-150 ease-brand hover:text-ink-900 hover:underline"
                    >
                      <Icon name="play" size={12} />
                      Open clip file
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-[5px] text-xs text-ink-400">
                      <Icon name="minus" size={12} />
                      Preview is still being prepared on the server
                    </span>
                  )}

                  {m?.postUrl ? (
                    <a
                      href={m.postUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-[5px] text-xs text-ink-500 underline-offset-2 transition-colors duration-150 ease-brand hover:text-ink-900 hover:underline"
                    >
                      <Icon name="external" size={12} />
                      {m.postPlatform !== null
                        ? `${t('action.openOnPlatform')} — ${L.platform(m.postPlatform)}`
                        : t('action.openOnPlatform')}
                    </a>
                  ) : null}
                </div>
              </div>
            </RevealItem>
          );
        })}
      </RevealGroup>
    </>
  );
}

/* ── local bits ─────────────────────────────────────────────────────────────── */

/** a labelled key/value line, as the reference's detail pages had */
function KV({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }): React.ReactElement {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 truncate text-xs font-medium text-ink-900', mono && 'font-mono tabular-nums')}>
        {v}
      </dd>
    </div>
  );
}

/**
 * A button-shaped link that leaves the app.
 *
 * `ButtonLink` routes through next/link, which cannot carry `target`/`rel` — and
 * a source video must open in its own tab rather than replacing the review the
 * owner is in the middle of. Same tokens as `Button`'s outline variant, so it is
 * the vocabulary and not a new one.
 */
function ExternalAction({
  href,
  icon,
  label,
}: {
  href: string;
  icon: 'external';
  label: string;
}): React.ReactElement {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="relative inline-flex h-[38px] select-none items-center justify-center gap-2 whitespace-nowrap rounded-full border border-ink-200 bg-white/70 px-5 text-body font-medium text-ink-700 transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-brand hover:-translate-y-px hover:border-ink-300 hover:text-ink-900 hover:shadow-hair active:translate-y-0"
    >
      <Icon name={icon} size={15} />
      {label}
    </a>
  );
}
