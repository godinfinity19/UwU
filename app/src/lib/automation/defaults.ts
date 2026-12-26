import { DEFAULT_CLIPS_COUNT } from '@/lib/templates/content-repost/options';
import { DEFAULT_CLIPS_QUALITY } from '@/lib/templates/content-repost/quality';
import { DEFAULT_STORY_COUNT, DEFAULT_STORY_STYLE } from '@/lib/templates/content-repost/stories';

import type { ClipsSettings, StoriesSettings } from './settings';

/**
 * What a new automation starts from, and the version its settings are kept under. Apart from `settings.ts`, which
 * reads stored settings with a schema library a browser must not carry: a window imports this file.
 */

export const STORIES_SETTINGS_VERSION = 1;
export const CLIPS_SETTINGS_VERSION = 1;

/** A new automation of stories: the story window's own defaults, drafts until a timeline is set, and the hooks on. */
export function defaultStoriesSettings(): StoriesSettings {
  return {
    v: STORIES_SETTINGS_VERSION,
    style: DEFAULT_STORY_STYLE,
    count: DEFAULT_STORY_COUNT,
    quality: DEFAULT_CLIPS_QUALITY,
    hooks: true,
    destinations: [],
    stories: { facebook: { aiLabel: false }, instagram: { aiLabel: false } },
    publish: { mode: 'drafts' },
  };
}

/** A new automation of clips: the count and the picture "Customise" opens on, the hooks on, public on YouTube, drafts until a timeline is set. */
export function defaultClipsSettings(): ClipsSettings {
  return {
    v: CLIPS_SETTINGS_VERSION,
    count: DEFAULT_CLIPS_COUNT,
    quality: DEFAULT_CLIPS_QUALITY,
    hooks: true,
    destinations: [],
    youtubePrivacy: 'public',
    pinterestBoards: {},
    locale: 'ar',
    publish: { mode: 'drafts' },
  };
}
