'use client';

import { useState } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import type { SpringOption } from '@/components/ui/SpringSelect';

/**
 * ── A connected YouTube channel, drawn the way YouTube shows it ──────────────
 *
 * The channel's picture, its name and its handle, wherever the product names a connected channel: the Publishing
 * page's account row and the notice that it was just connected, the source channel of full automation and of StoryX,
 * and the channel's videos tab. YouTube's developer policies ask an app to make plain which channel a sign-in acts
 * for and to show YouTube's mark where YouTube's data is shown, linking to YouTube; so the face wears YouTube's logo
 * and, where a link may stand, the whole identity opens the channel's page on YouTube in a new tab. The picture comes
 * through this origin (`/api/publishing-accounts/{id}/picture`), never from YouTube's hosts; a channel without one, or
 * whose picture cannot be read, wears its initial, painted (a name is written beside it).
 */

/** What a channel is drawn from: its account's id, its name and handle, its picture on this origin, and its page. */
export type ChannelFace = {
  readonly id: string;
  readonly name: string;
  readonly handle: string | null;
  /** the address of its picture on this origin; null when it has none */
  readonly picture: string | null;
  /** the channel's own page on YouTube; null when its id is not a channel's */
  readonly link: string | null;
};

export type FaceSize = 'xs' | 'sm' | 'md';

/** A face's box, the picture's pixel size asked for, its initial's step, and YouTube's badge (none on the smallest). */
const FACES: Record<FaceSize, { readonly box: string; readonly px: number; readonly initial: string; readonly badge: string | null }> = {
  xs: { box: 'size-6', px: 24, initial: 'text-xs', badge: null },
  sm: { box: 'size-8', px: 32, initial: 'text-sm', badge: 'size-3.5' },
  md: { box: 'size-10', px: 40, initial: 'text-card', badge: 'size-4' },
};

/** The first letter of a name, whole even when it is two code units (an emoji, a letter outside the basic plane). */
const initialOf = (name: string): string => (Array.from(name.trim())[0] ?? '?').toLocaleUpperCase();

/** The channel's face: its picture, else its initial on a quiet disc, with YouTube's logo at its corner. */
export function ChannelAvatar({ channel, size = 'md' }: { channel: ChannelFace; size?: FaceSize }) {
  const [missing, setMissing] = useState(false);
  const face = FACES[size];
  return (
    <span aria-hidden className={cn('relative inline-grid shrink-0', face.box)}>
      {channel.picture && !missing ? (
        // eslint-disable-next-line @next/next/no-img-element -- reason: a picture served as it is by the account's picture route; `/_next/image` returns the original file on Workers
        <img
          src={channel.picture}
          alt=""
          width={face.px}
          height={face.px}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setMissing(true)}
          className={cn('rounded-full bg-ink-100 object-cover ring-1 ring-ink-150', face.box)}
        />
      ) : (
        <span
          data-initial={initialOf(channel.name)}
          className={cn('grid place-items-center rounded-full bg-ink-100 font-semibold text-ink-700 ring-1 ring-ink-150 before:content-[attr(data-initial)]', face.box, face.initial)}
        />
      )}
      {face.badge ? <PlatformLogo id="youtube" box={cn('absolute -bottom-0.5 -end-0.5 rounded-full ring-2 ring-white', face.badge)} /> : null}
    </span>
  );
}

/** Channels as a select offers them: each by its name and handle, its face before the words. */
export function channelOptions(channels: readonly ChannelFace[]): SpringOption<string>[] {
  return channels.map((channel) => ({
    value: channel.id,
    label: channel.handle ? `${isolate(channel.name)} (${isolate(channel.handle)})` : isolate(channel.name),
    leading: <ChannelAvatar channel={channel} size="xs" />,
  }));
}

/** The face alone as the link to the channel's page on YouTube, for a place whose own words already name the channel. */
export function ChannelFaceLink({ channel, size = 'md' }: { channel: ChannelFace; size?: FaceSize }) {
  const t = useT();
  if (!channel.link) return <ChannelAvatar channel={channel} size={size} />;
  return (
    <a
      href={channel.link}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-grid shrink-0 rounded-full outline-none transition-transform duration-150 ease-brand active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
    >
      <ChannelAvatar channel={channel} size={size} />
      <span className="sr-only">
        <bdi>{channel.name}</bdi>
        {' — '}
        {t('channel.openOnYouTube')} {t('clips.clip.newTab')}
      </span>
    </a>
  );
}

/**
 * The channel as its owner knows it: face, name and handle. `linked` makes the whole of it one link to the channel's
 * page on YouTube (never inside another control: a button that holds it passes `linked={false}`). `ink="inherit"`
 * lets a notice's own ink carry the words.
 */
export function ChannelIdentity({
  channel,
  size = 'md',
  linked = true,
  ink = 'page',
  className,
}: {
  channel: ChannelFace;
  size?: FaceSize;
  linked?: boolean;
  ink?: 'page' | 'inherit';
  className?: string;
}) {
  const t = useT();
  const words = (
    <>
      <ChannelAvatar channel={channel} size={size} />
      <span className="min-w-0 flex-1">
        <bdi dir="auto" className={cn('block truncate align-page text-body font-semibold', ink === 'page' ? 'text-ink-900' : 'text-current', linked && 'underline-offset-2 group-hover:underline')}>
          {channel.name}
        </bdi>
        {channel.handle ? (
          <bdi dir="auto" className={cn('block truncate align-page', size === 'md' ? 'text-sm' : 'text-xs', ink === 'page' ? 'text-ink-600' : 'text-current')}>
            {channel.handle}
          </bdi>
        ) : null}
      </span>
    </>
  );
  const shape = cn('flex min-w-0 items-center', size === 'md' ? 'gap-3' : 'gap-2.5', className);
  if (!linked || !channel.link) return <span className={shape}>{words}</span>;
  return (
    <a
      href={channel.link}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('group rounded-in outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2', shape)}
    >
      {words}
      <span className="sr-only">
        {' — '}
        {t('channel.openOnYouTube')} {t('clips.clip.newTab')}
      </span>
    </a>
  );
}
