'use client';

import { useRef, useState, type RefObject } from 'react';

import { useT } from '@/lib/prefs';
import { buildRequest, type Draft, type DraftAccount } from '@/lib/publishing/draft';
import { COVERS_PER_REQUEST_MAX } from '@/lib/publishing/options/limits';
import { useWorkspace } from '@/lib/workspace/provider';
import type { PublishingPlatform } from '@/types/db';

import { useClipsSource } from '../clips-source';

import type { PreviewHandle } from './clip-preview';
import { momentOf, pictureFor, resolveCover, type CoverPlatform, type Covers } from './cover-model';
import { carrySends } from './send-in-browser';
import { inSends, pressGate, type Send } from './send-model';
import type { Sending } from './send-progress';

/** The platforms a cover is sent to as a picture, each under its own name in the form beside its request. */
const PICTURE_FIELD = { facebook: 'cover', pinterest: 'cover-pinterest', instagram: 'cover-instagram', youtube: 'cover-youtube' } as const satisfies Partial<
  Record<CoverPlatform, string>
>;
type PicturePlatform = keyof typeof PICTURE_FIELD;
const PICTURE_PLATFORMS = Object.keys(PICTURE_FIELD) as PicturePlatform[];
const isPicturePlatform = (platform: PublishingPlatform): platform is PicturePlatform => Object.hasOwn(PICTURE_FIELD, platform);

/**
 * The window's sending (ADR-122): the covers are drawn, the request is built from what was typed and checked, and
 * each account is sent in turn. `sending` is null until a press, and again once the window is sent `dismiss`.
 */
export function useSendClip({
  runId,
  clip,
  draftId,
  draft,
  accounts,
  isOn,
  covers,
  versionCovers,
  hasPreview,
  preview,
  vimeoViews,
  pageVideo,
  onSent,
}: {
  runId: string;
  clip: number;
  /** the draft the window opened from, named by every request sent (ADR-143) */
  draftId: string | undefined;
  /** what was typed and chosen; the moment of each cover is added as it is sent */
  draft: Draft;
  accounts: readonly DraftAccount[];
  /** whether the clip goes to an account of this platform */
  isOn: (platform: DraftAccount['platform']) => boolean;
  covers: Covers;
  versionCovers: readonly (Blob | null)[];
  hasPreview: boolean;
  /** the window's one video, which draws a cover's frame */
  preview: RefObject<PreviewHandle | null>;
  vimeoViews: Parameters<typeof buildRequest>[1]['vimeoViews'];
  pageVideo: boolean;
  onSent: () => Promise<void>;
}): { sending: Sending | null; send: () => Promise<void>; dismiss: () => void } {
  const t = useT();
  const { toast } = useWorkspace();
  const { publishing } = useClipsSource();
  const gate = useRef(pressGate());
  const [sending, setSending] = useState<Sending | null>(null);

  /** Each picture a platform is sent: the one ready, or a frame drawn now from the window's one video. */
  const picturesToSend = async (): Promise<Record<PicturePlatform, Blob | null>> => {
    const pictures: Record<PicturePlatform, Blob | null> = { facebook: null, pinterest: null, instagram: null, youtube: null };
    for (const platform of PICTURE_PLATFORMS) {
      if (!isOn(platform)) continue;
      const picture = pictureFor(platform, covers, hasPreview);
      if (picture !== 'draw') {
        pictures[platform] = picture;
        continue;
      }
      const { pick } = resolveCover(platform, covers, hasPreview);
      pictures[platform] = pick.mode === 'frame' ? ((await preview.current?.frameAt(pick.atMs / 1000)) ?? null) : null;
    }
    return pictures;
  };

  const sendClip = async (): Promise<void> => {
    if (sending) return;
    const pictures = await picturesToSend();
    const timed: Draft = {
      ...draft,
      instagram: { ...draft.instagram, coverAtMs: momentOf('instagram', covers, hasPreview) },
      tiktok: { ...draft.tiktok, coverAtMs: momentOf('tiktok', covers, hasPreview) },
      vimeo: { ...draft.vimeo, coverAtMs: momentOf('vimeo', covers, hasPreview) },
    };
    const built = buildRequest(timed, {
      runId,
      clip,
      accounts,
      nowMs: Date.now(),
      hasCover: pictures.facebook !== null,
      hasPinterestCover: pictures.pinterest !== null,
      vimeoViews,
      pageVideo,
    });
    if (!built.ok) {
      toast('bad', t(built.key, built.params));
      return;
    }
    // a Reel's test versions' covers go with a request that holds a Page
    const versionPictures = (built.request.facebook?.abTest?.versions ?? []).filter((_, index) => versionCovers[index]).length;
    /** How many covers a request for these platforms carries: each picture platform's own, and a Reel's versions'. */
    const coversFor = (platforms: ReadonlySet<PublishingPlatform>): number =>
      [...platforms].filter((platform) => isPicturePlatform(platform) && pictures[platform] !== null).length + (platforms.has('facebook') ? versionPictures : 0);
    /** The pictures that go beside one request: each of its platforms' cover, and a Reel's test versions' covers. */
    const formOf = (send: Send): FormData | undefined => {
      const form = new FormData();
      for (const platform of new Set(send.accounts.map((account) => account.platform))) {
        const picture = isPicturePlatform(platform) ? pictures[platform] : null;
        if (picture && isPicturePlatform(platform)) form.set(PICTURE_FIELD[platform], picture, `${PICTURE_FIELD[platform]}.jpg`);
      }
      send.request.facebook?.abTest?.versions.forEach((_, index) => {
        const image = versionCovers[index];
        if (image) form.set(`cover-${index + 1}`, image, `cover-${index + 1}.jpg`);
      });
      return [...form.keys()].length > 0 ? form : undefined;
    };

    const sends = inSends(built.request, accounts, { fits: (platforms) => coversFor(platforms) <= COVERS_PER_REQUEST_MAX });
    setSending({
      rows: sends.flatMap((send) => send.accounts.map((account) => ({ account, sent: null }))),
      at: 0,
      scheduled: built.request.when.mode === 'schedule',
    });
    await carrySends(
      sends.map((send) => {
        const form = formOf(send);
        return { accounts: send.accounts, form, post: () => publishing.publish(send.request, form, draftId) };
      }),
      (change) => setSending((state) => (state ? change(state) : state)),
      onSent,
    );
  };
  // a second press while the first is still drawing the cover or sending is ignored: the clip goes once
  const send = (): Promise<void> => gate.current.run(sendClip);

  return { sending, send, dismiss: () => setSending(null) };
}
