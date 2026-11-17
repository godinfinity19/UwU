import 'server-only';

import { z } from 'zod';

import { hashtagsIn, mentionsIn, normalizeHandle, normalizeHashtag, withHashtags } from './compose';
import { COUNTRY_CODES } from './countries';
import { AB_GOALS, FACEBOOK, INSTAGRAM, TRIAL_MODES } from './limits';
import type { FacebookOptions, InstagramOptions, PublishRequest } from './types';

/**
 * ── What the publish window sends, checked before anything reaches a platform ──
 *
 * A server action is a public endpoint: every field is read again here, with the window's own rules (`compose.ts`)
 * and the platforms' own limits (`limits.ts`). Hashtags and account names are cleaned the way the window cleans
 * them, so what is sent is what was shown.
 */

const hashtag = z
  .string()
  .max(110)
  .refine((raw) => normalizeHashtag(raw) !== null, 'not a hashtag')
  .transform((raw) => normalizeHashtag(raw) ?? '');

const handle = z
  .string()
  .max(40)
  .refine((raw) => normalizeHandle(raw) !== null, 'not an account name')
  .transform((raw) => normalizeHandle(raw) ?? '');

const MIN_AGES: readonly number[] = FACEBOOK.minAges;

const abVersion = z.object({ title: z.string().max(FACEBOOK.titleMax), description: z.string().max(FACEBOOK.descriptionMax) });

const facebookSchema = z
  .object({
    title: z.string().max(FACEBOOK.titleMax),
    description: z.string().max(FACEBOOK.descriptionMax),
    hashtags: z.array(hashtag).max(FACEBOOK.hashtagsMax),
    countries: z.array(z.enum(COUNTRY_CODES)).max(FACEBOOK.countriesMax),
    minAge: z
      .number()
      .int()
      .refine((age) => MIN_AGES.includes(age), 'an age Facebook does not keep a Reel from')
      .transform((age) => age as NonNullable<FacebookOptions['minAge']>)
      .nullable(),
    aiLabel: z.boolean(),
    draft: z.boolean(),
    cover: z.boolean(),
    abTest: z
      .object({
        goal: z.enum(AB_GOALS),
        minutes: z.number().int().min(FACEBOOK.abMinutesMin).max(FACEBOOK.abMinutesMax),
        // the Reel itself is the first version: one to three more make two to four
        versions: z.array(abVersion).min(1).max(FACEBOOK.abVersionsMax - 1),
      })
      .nullable(),
  })
  .refine((options) => withHashtags(options.description, options.hashtags).length <= FACEBOOK.descriptionMax, 'too long with its hashtags');

const instagramSchema = z
  .object({
    caption: z.string().max(INSTAGRAM.captionMax),
    hashtags: z.array(hashtag).max(INSTAGRAM.hashtagsMax),
    shareToFeed: z.boolean(),
    collaborators: z.array(handle).max(INSTAGRAM.collaboratorsMax),
    peopleTags: z.array(handle).max(INSTAGRAM.peopleTagsMax),
    coverAtMs: z.number().int().min(0).max(INSTAGRAM.coverAtMsMax).nullable(),
    audioName: z.string().max(INSTAGRAM.audioNameMax),
    trial: z.enum(TRIAL_MODES),
    aiLabel: z.boolean(),
  })
  .refine((options) => {
    const text = withHashtags(options.caption, options.hashtags);
    return text.length <= INSTAGRAM.captionMax && hashtagsIn(text) <= INSTAGRAM.hashtagsMax && mentionsIn(text) <= INSTAGRAM.mentionsMax;
  }, 'beyond Instagram\'s limits for a caption');

const whenSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('now') }),
  z.object({ mode: z.literal('schedule'), at: z.iso.datetime({ offset: true }) }),
]);

export const publishRequestSchema = z.object({
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  runId: z.guid(),
  clip: z.number().int().min(1).max(9),
  accountIds: z.array(z.guid()).min(1).max(10),
  when: whenSchema,
  facebook: facebookSchema.nullable(),
  instagram: instagramSchema.nullable(),
}) satisfies z.ZodType<PublishRequest, unknown>;

/** An Instagram Reel's options as kept with a scheduled publication, read again before the scheduler sends it. */
export const instagramOptionsSchema = instagramSchema satisfies z.ZodType<InstagramOptions, unknown>;
export const facebookOptionsSchema = facebookSchema satisfies z.ZodType<FacebookOptions, unknown>;

export type { FacebookOptions, InstagramOptions, PublishRequest };
