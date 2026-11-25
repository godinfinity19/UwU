import 'server-only';

import type { PublishingPlatform } from '@/types/db';

import { facebookChannel } from './facebook';
import { instagramChannel } from './instagram';
import { pinterestChannel } from './pinterest';
import { snapchatChannel } from './snapchat';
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

export type { Clip, Covers, Delivery, PublishingChannel, PublishOutcome } from './types';
