'use client';

import { useState } from 'react';

import { CoverImage } from '@/components/media/cover-image';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';

/** the per-request signed links for one clip's private objects */
export type ClipMedia = { previewUrl: string | null; thumbUrl: string | null };

/**
 * The clip's REAL media, beside the design system's card.
 *
 * Why it is a separate strip rather than the card's own poster: the shared
 * `VerticalPreview` paints a synthetic tint and takes no URL, and the studio
 * snapshot carries no media links either — a presigned R2 link lives one hour, so
 * it cannot be part of a snapshot that is cached and re-derived. The links are
 * minted per request by the page and land here. Reviewing a clip you cannot watch
 * is not reviewing, so this is the one thing the port could not drop.
 *
 * It also keeps the two honest media states the old card had: the object the
 * ten-day storage lifecycle already deleted (a signed URL for a gone key 404s),
 * and the clip whose encode has not landed yet.
 */
export function ClipPreview({ media, caption }: { media: ClipMedia | undefined; caption: string }) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);

  if (!media?.previewUrl) {
    return (
      <p className="flex items-center gap-2 rounded-in border border-dashed border-ink-200 bg-ink-50/60 px-3 py-2 text-xs text-ink-500">
        <Icon name="film" size={13} className="shrink-0" />
        Preview is still being prepared on the server.
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 rounded-in border border-ink-150 bg-ink-50/60 px-2 py-[6px] text-start transition-colors duration-150 ease-brand hover:border-ink-300 hover:bg-ink-100"
      >
        <span className="block h-[40px] w-[23px] shrink-0 overflow-hidden rounded-xs bg-ink-900">
          <CoverImage
            src={media.thumbUrl}
            alt=""
            className="h-full w-full object-cover"
            fallback={
              <span className="grid h-full w-full place-items-center text-white/40">
                <Icon name="film" size={11} />
              </span>
            }
          />
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-700">Watch clip before deciding</span>
        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border border-ink-200 bg-white text-ink-700">
          <Icon name="play" size={12} />
        </span>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Clip preview" sub={caption} width={420}>
        {gone ? (
          <p className="flex items-start gap-2 rounded-lg border border-warning-line bg-warning-wash/70 p-4 text-body leading-relaxed text-warning-ink">
            <Icon name="alert" size={15} className="mt-[3px] shrink-0" />
            Preview unavailable — temporary file was deleted from storage after 10 days. Re-process the source video if needed.
          </p>
        ) : (
          /* No <track>: Arabic captions are burnt into the encode itself, so there
             is no sidecar file to offer. */
          <video
            src={media.previewUrl}
            poster={media.thumbUrl ?? undefined}
            controls
            autoPlay
            playsInline
            onError={() => setGone(true)}
            className="mx-auto block max-h-[62vh] rounded-lg bg-ink-900"
            style={{ aspectRatio: '9 / 16' }}
          />
        )}
      </Modal>
    </>
  );
}
