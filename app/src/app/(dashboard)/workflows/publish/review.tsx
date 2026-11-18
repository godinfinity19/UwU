'use client';

import type { ReactNode } from 'react';

import type { MessageKey } from '@/lib/messages';
import { brandOf } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms';
import type { FacebookOptions, InstagramOptions, PinterestOptions, SnapchatOptions, XOptions, YouTubeOptions } from '@/lib/publishing/options/types';
import type { PublishingPlatform } from '@/types/db';
import { Icon } from '@/components/ui/Icon';

import { hasPicture, type CoverPick } from './cover';
import {
  facebookFits,
  instagramFits,
  pinterestProblem,
  snapchatProblem,
  tiktokProblem,
  xProblem,
  youtubeProblem,
  type DraftAccount,
  type Problem,
  type TikTokDraft,
  type WhenDraft,
} from './draft';
import { Rise } from './motion';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { TikTokAgreement } from './tiktok-panel';
import { WhenSection } from './when';
import { YouTubeAgreement } from './youtube-panel';

/**
 * ── The last step: when, and what goes where (ADR-117…ADR-120) ──────────────
 *
 * The clip itself, the time, then one line per account switched on: the words it goes with, its hashtags, its cover
 * and what else it was set to. An account whose details cannot be sent as they are says why here, with the way back
 * to them, so nothing is found out after the press; a TikTok post and a YouTube video say what publishing agrees to,
 * before the press.
 */

const COVER_WORDS: Record<CoverPick['mode'], MessageKey> = { auto: 'pub.f.cover.auto', frame: 'pub.f.cover.frame', upload: 'pub.f.cover.upload' };

function Fact({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-ink-50 px-2 py-0.5 text-xs font-medium text-ink-700 ring-1 ring-ink-150">{children}</span>;
}

export type ReviewProps = {
  accounts: readonly DraftAccount[];
  chosen: readonly string[];
  facebook: FacebookOptions;
  instagram: InstagramOptions;
  youtube: YouTubeOptions;
  tiktok: TikTokDraft;
  snapchat: SnapchatOptions;
  x: XOptions;
  pinterest: PinterestOptions;
  covers: { readonly facebook: CoverPick; readonly instagram: CoverPick; readonly tiktok: CoverPick; readonly pinterest: CoverPick };
  /** the clip's small copy, when its run kept one: what is posted, shown before it is */
  preview: string | null;
  when: WhenDraft;
  onWhen: (next: WhenDraft) => void;
  nowMs: number;
  /** back to an account's details, to mend them */
  onFix: (accountId: string) => void;
};

/** One account's line, as each platform says it: its words, its hashtags, its cover, what else was set, and what stops it. */
type Line = { readonly words: string; readonly tags: number; readonly cover: CoverPick | null; readonly facts: readonly string[]; readonly problem: Problem | null };

type Translate = ReturnType<typeof useT>;

const overLimit = (platform: string): Problem => ({ key: 'pub.window.overLimit', params: { platform } });

/** Each platform's line, typed over every platform an account can be kept for: a new one does not compile without its own. */
const LINES: Record<PublishingPlatform, (props: ReviewProps, t: Translate) => Line> = {
  facebook: ({ facebook, covers }, t) => ({
    words: facebook.title || facebook.description,
    tags: facebook.hashtags.length,
    cover: covers.facebook,
    facts: [
      ...(facebook.abTest ? [t('pub.review.versions', { n: facebook.abTest.versions.length + 1 })] : []),
      ...(facebook.draft && !facebook.abTest ? [t('pubstate.draft')] : []),
    ],
    problem: facebookFits(facebook) ? null : overLimit('Facebook'),
  }),
  instagram: ({ instagram, covers }, t) => ({
    words: instagram.caption,
    tags: instagram.hashtags.length,
    cover: covers.instagram,
    facts: instagram.trial !== 'off' ? [t('pub.f.trial')] : [],
    problem: instagramFits(instagram) ? null : overLimit('Instagram'),
  }),
  youtube: ({ youtube, when }, t) => ({
    words: youtube.title,
    tags: 0,
    // YouTube chooses the cover itself for now
    cover: null,
    facts: [
      when.mode === 'schedule' ? t('pub.f.youtubeScheduledShort') : t(`pub.youtube.privacy.${youtube.privacy}`),
      ...(youtube.tags.length > 0 ? [t('pub.review.tags', { n: youtube.tags.length })] : []),
      ...(youtube.madeForKids ? [t('pub.f.madeForKids')] : []),
    ],
    problem: youtubeProblem(youtube),
  }),
  tiktok: ({ tiktok, covers }, t) => ({
    words: tiktok.caption,
    tags: tiktok.hashtags.length,
    cover: covers.tiktok,
    facts: [
      ...(tiktok.privacy ? [t(`pub.tiktok.privacy.${tiktok.privacy}`)] : []),
      ...(tiktok.disclose && tiktok.brandContent ? [t('pub.tiktok.paidShort')] : tiktok.disclose && tiktok.brandOrganic ? [t('pub.tiktok.promotionalShort')] : []),
    ],
    problem: tiktokProblem(tiktok),
  }),
  snapchat: ({ snapchat }, t) => ({
    words: snapchat.kind === 'spotlight' ? snapchat.description : '',
    tags: snapchat.kind === 'spotlight' ? snapchat.hashtags.length : 0,
    // Snapchat's API takes no cover
    cover: null,
    facts: [
      t(`pub.snapchat.kind.${snapchat.kind}`),
      ...(snapchat.kind === 'story' ? [t('pub.snapchat.days', { n: snapchat.storyDays })] : [t(`pub.snapchat.locale.${snapchat.locale}`)]),
      ...(snapchat.link ? [t('pub.f.link')] : []),
    ],
    problem: snapchatProblem(snapchat),
  }),
  x: ({ x }, t) => ({
    words: x.text,
    tags: x.hashtags.length,
    // X's API takes no cover
    cover: null,
    facts: [
      ...(x.replySettings === 'everyone' ? [] : [t(`pub.x.replies.${x.replySettings}`)]),
      ...(x.partnership ? [t('pub.f.xPartnership')] : []),
      ...(x.aiLabel ? [t('pub.f.aiLabel')] : []),
    ],
    problem: xProblem(x),
  }),
  pinterest: ({ pinterest, covers, accounts, chosen, when }, t) => ({
    words: pinterest.title || pinterest.description,
    tags: pinterest.hashtags.length,
    cover: covers.pinterest,
    facts: [...(pinterest.link ? [t('pub.f.link')] : []), ...(pinterest.aiModified ? [t('pub.f.aiLabel')] : [])],
    problem: pinterestProblem(pinterest, {
      accountIds: accounts.filter((account) => account.platform === 'pinterest' && !account.blocked && chosen.includes(account.id)).map((account) => account.id),
      scheduled: when.mode === 'schedule',
      hasCover: hasPicture(covers.pinterest),
    }),
  }),
};

export function ReviewStep(props: ReviewProps) {
  const { accounts, chosen, tiktok, snapchat, preview, when, onWhen, nowMs, onFix } = props;
  const t = useT();
  const lineOf = (account: DraftAccount): Line => LINES[account.platform](props, t);
  const going = accounts.filter((account) => chosen.includes(account.id) && !account.blocked);
  return (
    <div className="flex flex-col gap-6">
      <Rise index={0}>
        <div className="flex items-start gap-4">
          {preview ? (
            <video
              src={preview}
              controls
              muted
              playsInline
              preload="metadata"
              aria-label={t('pub.review.preview')}
              className="aspect-[9/16] w-[84px] shrink-0 rounded-lg bg-ink-100 object-cover ring-1 ring-ink-150"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <WhenSection value={when} onChange={onWhen} nowMs={nowMs} />
          </div>
        </div>
      </Rise>
      <Rise index={1}>
        <section className="flex flex-col gap-2.5">
          <h3 className="eyebrow">{t('pub.review.title')}</h3>
          {going.length === 0 ? <p className="text-body text-ink-600">{t('pub.window.none')}</p> : null}
          <ul className="flex flex-col gap-2">
            {going.map((account) => {
              const brand = { name: brandOf(account.platform)?.name ?? PLATFORM_REGISTRY[account.platform].name };
              const line = lineOf(account);
              return (
                <li key={account.id} className="flex items-start gap-3 rounded-lg border border-ink-150 bg-white px-3.5 py-3">
                  <PlatformLogo id={account.platform} box="size-9 shrink-0 rounded-full ring-1 ring-ink-150" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <bdi className="truncate text-body font-semibold text-ink-900">{account.name}</bdi>
                      <span className="text-xs text-ink-600">{brand.name}</span>
                    </p>
                    <p dir={line.words ? 'auto' : undefined} className="mt-0.5 truncate text-sm text-ink-700">
                      {line.words || t('pub.review.noWords')}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {line.tags > 0 ? <Fact>#{line.tags}</Fact> : null}
                      <Fact>
                        <Icon name="thumbnail" size={11} />
                        {line.cover ? t(COVER_WORDS[line.cover.mode], { platform: brand.name }) : t('pub.f.cover.auto', { platform: brand.name })}
                      </Fact>
                      {line.facts.map((fact) => (
                        <Fact key={fact}>{fact}</Fact>
                      ))}
                    </div>
                    {line.problem ? (
                      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs font-medium text-critical-ink">
                        {t(line.problem.key, line.problem.params)}
                        <button type="button" onClick={() => onFix(account.id)} className="font-semibold underline underline-offset-2">
                          {t('pub.review.fix')}
                          <span className="sr-only"> {account.name}</span>
                        </button>
                      </p>
                    ) : null}
                    {account.platform === 'tiktok' ? (
                      <div className="mt-2 flex flex-col gap-1">
                        <TikTokAgreement branded={tiktok.disclose && tiktok.brandContent} />
                        <p className="text-xs text-ink-600">{t('pub.tiktok.processing')}</p>
                      </div>
                    ) : null}
                    {account.platform === 'youtube' ? (
                      <div className="mt-2">
                        <YouTubeAgreement />
                      </div>
                    ) : null}
                    {account.platform === 'snapchat' && snapchat.kind === 'spotlight' ? <p className="mt-2 text-xs text-ink-600">{t('pub.snapchat.review')}</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </Rise>
    </div>
  );
}
