import { withWords } from '@/lib/editor/apply';
import type { ClipWords, HeldWords, SensitiveTopic, WrittenWords } from '@/lib/editor/words';
import {
  defaultFacebook,
  defaultInstagram,
  defaultPinterest,
  defaultSnapchat,
  defaultVimeo,
  defaultX,
  defaultYouTube,
  TIKTOK_INBOX_DRAFT,
} from '@/lib/publishing/options/defaults';
import { FACEBOOK, PINTEREST, SNAPCHAT, VIMEO, YOUTUBE, type YouTubePrivacy } from '@/lib/publishing/options/limits';
import {
  facebookOptionsSchema,
  instagramOptionsSchema,
  pinterestOptionsSchema,
  snapchatOptionsSchema,
  tiktokOptionsSchema,
  vimeoOptionsSchema,
  xOptionsSchema,
  youtubeOptionsSchema,
} from '@/lib/publishing/options/schema';
import type { PublishRequest, PublishWhen } from '@/lib/publishing/options/types';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── A clip's publish request, composed by the pipeline (phase 2 of the owner's critique of 2026-11-29) ──
 *
 * What the publish window builds from what a person types, built here from what the writer wrote: each platform's
 * words laid into its own fields (`withWords`, the window's own), every other option as the window starts it
 * (`options/defaults.ts`), and the choices the pipeline was given (a YouTube video's visibility, each Pin's board,
 * the language a Spotlight's words are in). The server's own schema of each platform's options judges what is
 * composed, so the request kept as a draft or sent by the minute is one the server takes; a platform it would refuse
 * is left out with why, never the whole clip.
 *
 * The writer is never a condition (ADR-139 #4): a platform it held or wrote nothing for takes our plain words, the
 * video's own public title. But such a clip, and one whose words the second reader found sensitive, does not go out by
 * itself (`mayGoAlone`): the automation keeps it as a draft for a person, as the room asks (`lib/editor/words.ts`).
 * TikTok goes as a draft for the creator's inbox, its words and visibility chosen in TikTok (ADR-126): a post needs a
 * person to choose who can watch it, every time, under TikTok's guidelines. Pure: no I/O, so it is tested alone.
 */

export type ClipChoices = {
  readonly youtubePrivacy: YouTubePrivacy;
  /** the board each Pinterest account's Pin goes on, by account id; a Pin with none is left out */
  readonly pinterestBoards: Readonly<Record<string, string>>;
  /** the language a Spotlight's words are in */
  readonly locale: 'en' | 'ar';
};

/** What the writer handed back for the clip; null when it wrote nothing (no writer, or it could not answer). */
export type Written = { readonly words: ClipWords; readonly held: HeldWords; readonly sensitive: readonly SensitiveTopic[] };

export type ComposeInput = {
  readonly runId: string;
  readonly clip: number;
  readonly accounts: readonly { readonly id: string; readonly platform: PublishingPlatform }[];
  readonly written: Written | null;
  /** our plain words, where the writer gave none: the video's own public title */
  readonly plain: { readonly title: string };
  readonly choices: ClipChoices;
  readonly when: PublishWhen;
};

/** Why an account is left out of a clip's request: a Pin with no board, or words the server would refuse. */
export type SkipWhy = 'noBoard' | 'refused';

export type Composed = {
  readonly request: PublishRequest;
  readonly skipped: readonly { readonly accountId: string; readonly why: SkipWhy }[];
  /** whether every platform's words are the writer's, passed by its second reader (a TikTok draft carries none) */
  readonly written: boolean;
  /** written, on a clip the second reader found nothing sensitive in, going somewhere: it may go out by itself */
  readonly mayGoAlone: boolean;
};

/** The longest plain title each platform takes, and the longest plain body: X's weighed 280 is kept clear of. */
const PLAIN_TITLE: Readonly<Record<'facebook' | 'youtube' | 'pinterest' | 'vimeo', number>> = {
  facebook: FACEBOOK.titleMax,
  youtube: YOUTUBE.titleMax,
  pinterest: PINTEREST.titleMax,
  vimeo: VIMEO.nameMax,
};
const PLAIN_TEXT_MAX = 600;
const PLAIN_TEXT: Partial<Record<PublishingPlatform, number>> = { snapchat: SNAPCHAT.descriptionMax, x: 240 };

/** A title as plain words: no angle brackets (the server refuses them in a title), one space between words. */
function cleaned(text: string): string {
  return text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

/** Text cut to a length at the last space that keeps most of it, or at the length itself. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const space = text.lastIndexOf(' ', max);
  return (space >= max / 2 ? text.slice(0, space) : text.slice(0, max)).trim();
}

function plainWords(platform: PublishingPlatform, title: string): WrittenWords {
  const text = cleaned(title);
  const titleMax = platform in PLAIN_TITLE ? PLAIN_TITLE[platform as keyof typeof PLAIN_TITLE] : null;
  return { title: titleMax === null ? null : cut(text, titleMax), text: cut(text, PLAIN_TEXT[platform] ?? PLAIN_TEXT_MAX), tags: [], alt: null };
}

type Shaped = { readonly options: unknown; readonly accepted: boolean };

/** Each platform's options, built from its words and the choices, and whether its own schema takes them. */
const SHAPE: { readonly [P in PublishingPlatform]: (words: WrittenWords, choices: ClipChoices, boards: Readonly<Record<string, string>>) => Shaped } = {
  facebook: (words) => judged(facebookOptionsSchema, withWords('facebook', defaultFacebook(), words)),
  instagram: (words) => judged(instagramOptionsSchema, withWords('instagram', defaultInstagram(), words)),
  youtube: (words, choices) => judged(youtubeOptionsSchema, { ...withWords('youtube', defaultYouTube(), words), privacy: choices.youtubePrivacy }),
  tiktok: () => judged(tiktokOptionsSchema, TIKTOK_INBOX_DRAFT),
  snapchat: (words, choices) => judged(snapchatOptionsSchema, withWords('snapchat', defaultSnapchat(choices.locale), words)),
  x: (words) => judged(xOptionsSchema, withWords('x', defaultX(), words)),
  pinterest: (words, _choices, boards) => judged(pinterestOptionsSchema, { ...withWords('pinterest', defaultPinterest(), words), boards }),
  vimeo: (words) => judged(vimeoOptionsSchema, withWords('vimeo', defaultVimeo(), words)),
};

function judged(schema: { safeParse: (value: unknown) => { success: boolean } }, options: unknown): Shaped {
  return { options, accepted: schema.safeParse(options).success };
}

/** The words a platform takes: the writer's where it wrote and nothing held them, our plain words otherwise. */
function wordsFor(platform: PublishingPlatform, input: ComposeInput): { readonly words: WrittenWords; readonly writer: boolean } {
  const written = input.written?.words[platform];
  if (written && input.written?.held[platform] === undefined) return { words: written, writer: true };
  return { words: plainWords(platform, input.plain.title), writer: false };
}

export function composeClip(input: ComposeInput): Composed {
  const seen = new Set<string>();
  const accounts = input.accounts.filter((account) => (seen.has(account.id) ? false : (seen.add(account.id), true)));
  const skipped: { accountId: string; why: SkipWhy }[] = [];
  const options: Partial<Record<PublishingPlatform, unknown>> = {};
  const going: string[] = [];
  let allWritten = input.written !== null;

  for (const platform of new Set(accounts.map((account) => account.platform))) {
    const ofPlatform = accounts.filter((account) => account.platform === platform);
    const boards: Record<string, string> = {};
    const reachable = ofPlatform.filter((account) => {
      if (platform !== 'pinterest') return true;
      const board = input.choices.pinterestBoards[account.id];
      if (board) boards[account.id] = board;
      else skipped.push({ accountId: account.id, why: 'noBoard' });
      return Boolean(board);
    });
    if (reachable.length === 0) continue;
    const { words, writer } = wordsFor(platform, input);
    const shaped = SHAPE[platform](words, input.choices, boards);
    if (!shaped.accepted) {
      for (const account of reachable) skipped.push({ accountId: account.id, why: 'refused' });
      continue;
    }
    options[platform] = shaped.options;
    // a TikTok draft carries no words of ours: its words are chosen in TikTok, so it never holds a clip back
    if (platform !== 'tiktok' && !writer) allWritten = false;
    going.push(...reachable.map((account) => account.id));
  }

  const request = {
    runId: input.runId,
    clip: input.clip,
    accountIds: accounts.filter((account) => going.includes(account.id)).map((account) => account.id),
    when: input.when,
    facebook: options.facebook ?? null,
    instagram: options.instagram ?? null,
    youtube: options.youtube ?? null,
    tiktok: options.tiktok ?? null,
    snapchat: options.snapchat ?? null,
    x: options.x ?? null,
    pinterest: options.pinterest ?? null,
    vimeo: options.vimeo ?? null,
    stories: null,
  } as PublishRequest;
  const sensitive = (input.written?.sensitive.length ?? 0) > 0;
  return { request, skipped, written: allWritten, mayGoAlone: allWritten && !sensitive && going.length > 0 };
}
