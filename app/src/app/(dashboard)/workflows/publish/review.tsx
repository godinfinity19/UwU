'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';

import type { MessageKey } from '@/lib/messages';
import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import type { FacebookOptions, InstagramOptions } from '@/lib/publishing/options/types';
import { Icon } from '@/components/ui/Icon';

import type { CoverPick } from './cover';
import { facebookFits, instagramFits, type DraftAccount, type WhenDraft } from './draft';
import { Rise } from './motion';
import { WhenSection } from './when';

/**
 * ── The last step: when, and what goes where (ADR-117) ───────────────────────
 *
 * The time first, then one line per account switched on: the words it goes with, its hashtags, its cover and what
 * else it was set to. An account whose details are past what its platform takes says so here, with the way back
 * to them, so nothing is found out after the press.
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
  covers: { readonly facebook: CoverPick; readonly instagram: CoverPick };
  when: WhenDraft;
  onWhen: (next: WhenDraft) => void;
  nowMs: number;
  /** back to an account's details, to mend them */
  onFix: (accountId: string) => void;
};

export function ReviewStep({ accounts, chosen, facebook, instagram, covers, when, onWhen, nowMs, onFix }: ReviewProps) {
  const t = useT();
  const going = accounts.filter((account) => chosen.includes(account.id) && !account.blocked);
  return (
    <div className="flex flex-col gap-6">
      <Rise index={0}>
        <WhenSection value={when} onChange={onWhen} nowMs={nowMs} />
      </Rise>
      <Rise index={1}>
        <section className="flex flex-col gap-2.5">
          <h3 className="eyebrow">{t('pub.review.title')}</h3>
          {going.length === 0 ? <p className="text-body text-ink-600">{t('pub.window.none')}</p> : null}
          <ul className="flex flex-col gap-2">
            {going.map((account) => {
              const brand = PLATFORMS[account.platform];
              const isPage = account.platform === 'facebook';
              const words = isPage ? facebook.title || facebook.description : instagram.caption;
              const tags = isPage ? facebook.hashtags.length : instagram.hashtags.length;
              const fits = isPage ? facebookFits(facebook) : instagramFits(instagram);
              const cover = isPage ? covers.facebook : covers.instagram;
              return (
                <li key={account.id} className="flex items-start gap-3 rounded-lg border border-ink-150 bg-white px-3.5 py-3">
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full ring-1 ring-ink-150" style={{ background: brand.ground }}>
                    <Image src={brand.logo} alt="" width={brand.width} height={brand.height} unoptimized className="size-[18px] object-contain" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <bdi className="truncate text-body font-semibold text-ink-900">{account.name}</bdi>
                      <span className="text-xs text-ink-600">{brand.name}</span>
                    </p>
                    <p dir={words ? 'auto' : undefined} className="mt-0.5 truncate text-sm text-ink-700">
                      {words || t('pub.review.noWords')}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {tags > 0 ? <Fact>#{tags}</Fact> : null}
                      <Fact>
                        <Icon name="thumbnail" size={11} />
                        {t(COVER_WORDS[cover.mode], { platform: brand.name })}
                      </Fact>
                      {isPage && facebook.abTest ? <Fact>{t('pub.review.versions', { n: facebook.abTest.versions.length + 1 })}</Fact> : null}
                      {isPage && facebook.draft && !facebook.abTest ? <Fact>{t('pubstate.draft')}</Fact> : null}
                      {!isPage && instagram.trial !== 'off' ? <Fact>{t('pub.f.trial')}</Fact> : null}
                    </div>
                    {fits ? null : (
                      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs font-medium text-critical-ink">
                        {t('pub.window.overLimit', { platform: brand.name })}
                        <button type="button" onClick={() => onFix(account.id)} className="font-semibold underline underline-offset-2">
                          {t('pub.review.fix')}
                          <span className="sr-only"> {account.name}</span>
                        </button>
                      </p>
                    )}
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
