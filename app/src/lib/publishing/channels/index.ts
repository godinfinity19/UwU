import 'server-only';

import type { PublishingPlatform } from '@/types/db';

import { facebookChannel } from './facebook';
import { instagramChannel } from './instagram';
import { pinterestChannel } from './pinterest';
import { snapchatChannel } from './snapchat';
import { facebookStoryChannel, instagramStoryChannel, STORY_KEPT } from './stories';
import { tiktokChannel } from './tiktok';
import type { PublishingChannel } from './types';
import { vimeoChannel } from './vimeo';
import { xChannel } from './x';
import { youtubeChannel } from './youtube';

/**
 * Every platform a clip can be published to, and its channel (ADR-118). Typed over every platform the database
 * keeps, so a platform added to `publishing_accounts` does not compile until it has a channel.
 */
export const CHANNELS: Readonly<Record<PublishingPlatform, PublishingChannel>> = {
  facebook: facebookChannel,
  instagram: instagramChannel,
  youtube: youtubeChannel,
  tiktok: tiktokChannel,
  snapchat: snapchatChannel,
  x: xChannel,
  pinterest: pinterestChannel,
  vimeo: vimeoChannel,
};

/** The platforms that publish a stories run's clips as stories, and their story channels (StoryX). */
export const STORY_CHANNELS: Readonly<Partial<Record<PublishingPlatform, PublishingChannel>>> = {
  facebook: facebookStoryChannel,
  instagram: instagramStoryChannel,
};

/** Whether a publication's kept options say it went out as a story. */
export function keptAsStory(kept: unknown): boolean {
  return typeof kept === 'object' && kept !== null && Object.hasOwn(kept, STORY_KEPT);
}

/** The channel a clip goes through: a story's for a story (null where its platform publishes none), else its platform's. */
export function channelFor(platform: PublishingPlatform, story: boolean): PublishingChannel | null {
  return story ? (STORY_CHANNELS[platform] ?? null) : CHANNELS[platform];
}

export type { Clip, Covers, Delivery, PublishingChannel, PublishOutcome } from './types';
