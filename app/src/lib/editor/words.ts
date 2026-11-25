import type { PublishingPlatform } from '@/types/db';

import type { EditorProvider, EditorUsage } from './port';

/**
 * ── What the editor hands back for a clip (ADR-137) ──────────────────────────
 *
 * Plain types, client-safe: the publish window fills its fields from them, and the automation builds a
 * publication's options from them. One shape for every platform, read through each platform's own rules
 * (`platforms.ts`): a platform with no title has `title: null`, YouTube's `tags` are its search tags and everyone
 * else's are hashtags, written without their #.
 */

export type WrittenWords = {
  readonly title: string | null;
  readonly text: string;
  readonly tags: readonly string[];
  /** words a screen reader says for the post, where the platform takes them */
  readonly alt: string | null;
};

/** Why a platform's words were not handed back: each is a fact the room checked, never a guess. */
export const HOLDINGS = [
  /** longer than the platform takes, even after the editor was asked to shorten */
  'tooLong',
  /** a platform that needs a title or a body, and the editor wrote none */
  'empty',
  /** a word the product never publishes */
  'banned',
  /** a charged word (a betrayal, a harm) that nobody says in the clip */
  'unsaid',
  /** the second reader found a claim the clip does not support */
  'unfaithful',
  /** the second reader found words that could harm or break a platform's rules */
  'unsafe',
] as const;
export type Holding = (typeof HOLDINGS)[number];

/**
 * What a clip itself touches that a person should know before it is published by itself: named by the second
 * reader from a closed list, never in its own words. The automation holds such a clip for a person.
 */
export const SENSITIVE_TOPICS = ['hate', 'harassment', 'sexual', 'violence', 'health-claim', 'death', 'sorcery', 'crime-claim', 'money-promise', 'minors'] as const;
export type SensitiveTopic = (typeof SENSITIVE_TOPICS)[number];

export type ClipWords = { readonly [P in PublishingPlatform]?: WrittenWords };
export type HeldWords = { readonly [P in PublishingPlatform]?: Holding };

/** Who wrote: kept with the words, since what one provider writes may never train another's model (ADR-104). */
export type WrittenBy = {
  readonly provider: EditorProvider;
  /** the model that wrote, and the one that read after it */
  readonly writer: string;
  readonly reviewer: string;
  /** the version of the room's own instructions (`constitution.ts`) */
  readonly rules: string;
};

export type WriteOutcome = {
  /** the platforms whose words passed every check */
  readonly words: ClipWords;
  /** the platforms whose words did not, each with why */
  readonly held: HeldWords;
  /** the language the clip is spoken in, as the editor heard it (a BCP 47 tag such as `ar-EG`) */
  readonly language: string;
  readonly sensitive: readonly SensitiveTopic[];
  readonly by: WrittenBy;
  readonly usage: EditorUsage;
};
