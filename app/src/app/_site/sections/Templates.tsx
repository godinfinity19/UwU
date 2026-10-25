'use client';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import type { TemplateEntry } from '@/lib/templates/catalog';
import { Glint } from '@/components/motion/Glint';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Tag } from '@/components/ui/Pill';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';

import { MoreLink } from '../MoreLink';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { SITE_TEMPLATES, SITE_URLS, siteCopy } from '../content';

/**
 * The catalogue as the dashboard shows it — same entries, same names, same lock —
 * walked from `lib/templates/catalog`. The ink card is the honest path while
 * every entry is locked: ask, and we build it with you.
 *
 * On the landing, two rows of three that end in the ask, with the way to the
 * Workflows page; on that page, the whole catalogue with the ask beside it
 * (`limit` unset, `onward` off).
 */
export function Templates({ limit, onward = true, block = false }: { limit?: number; onward?: boolean; block?: boolean }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).templates;
  const entries = limit === undefined ? SITE_TEMPLATES : SITE_TEMPLATES.slice(0, limit);
  const whole = limit === undefined;

  return (
    <Section id="workflows" block={block ? 'workflows' : undefined}>
      <SectionHead eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} aside={onward ? <MoreLink href="/catalogue">{copy.more}</MoreLink> : undefined} />

      <RevealGroup className={cn('grid md:grid-cols-2', SPACE.content, SPACE.cards, whole ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        {entries.map((entry) => (
          <RevealItem key={entry.id} className="flex">
            <TemplateCard entry={entry} />
          </RevealItem>
        ))}

        {/* the whole catalogue keeps the ask beside it; the landing's grid ends in it, one tile among the cards */}
        <RevealItem className={cn('flex', whole && 'md:col-span-2 lg:col-span-1 lg:col-start-4 lg:row-span-2 lg:row-start-1')}>
          {whole ? <CustomCard /> : <AskTile />}
        </RevealItem>
      </RevealGroup>
    </Section>
  );
}

/** The honest path while the catalogue is locked: ask, and we build it with you. A column beside the whole catalogue. */
function CustomCard() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).templates;
  return (
    <article className={cn('on-ink flex w-full flex-col rounded-card', CARD_PAD)}>
      <h3 className="text-tile font-semibold text-white">{t('wf.custom.title')}</h3>
      <p className="mt-2 text-body leading-relaxed text-white/80">{t('wf.custom.body')}</p>
      <ol className="mt-6 flex flex-col gap-2">
        {copy.custom.map((step, i) => (
          <li key={step} className="flex items-center gap-3 rounded-in bg-white/[0.06] px-3 py-2.5 text-body text-white/90">
            <span className="ltr-num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/15 font-mono text-mono-lg font-semibold">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <ButtonLink href={SITE_URLS.contact} variant="onInkSolid" iconAfter="arrow-right" className="mt-6 self-start rtl:[&>svg]:-scale-x-100 lg:mt-auto">
        {t('action.contactSales')}
      </ButtonLink>
    </article>
  );
}

/** The same ask as one tile of the landing's grid: the promise and the way to a person. */
function AskTile() {
  const t = useT();
  return (
    <article className={cn('on-ink relative isolate flex w-full flex-col rounded-card', CARD_PAD)}>
      <Glint tone="ink" />
      <h3 className="text-tile font-semibold text-white">{t('wf.custom.title')}</h3>
      <p className="mt-2 text-body leading-relaxed text-white/80">{t('wf.custom.body')}</p>
      <div className="mt-auto pt-6">
        <ButtonLink href={SITE_URLS.contact} variant="onInkSolid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
          {t('action.contactSales')}
        </ButtonLink>
      </div>
    </article>
  );
}

function TemplateCard({ entry }: { entry: TemplateEntry }) {
  const t = useT();
  const soon = entry.state === 'soon';
  return (
    <article
      aria-label={`${t(`tpl.${entry.id}.name`)}${soon ? `, ${t('cap.soon')}` : ''}`}
      className={cn('card flex w-full flex-col gap-2 transition-[transform,box-shadow] duration-240 ease-brand hover:-translate-y-0.5 hover:shadow-card', CARD_PAD)}
    >
      <div className="flex items-start justify-between gap-2">
        <Tag>{t(`wf.cat.${entry.category}`)}</Tag>
        <TemplateSoonBadge id={entry.id} />
      </div>
      <h3 className="mt-2 text-sub font-semibold text-ink-900">{t(`tpl.${entry.id}.name`)}</h3>
      <p className="text-body leading-relaxed text-ink-600">{t(`tpl.${entry.id}.desc`)}</p>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
        {entry.engines.map((e) => (
          <Tag key={e} caps={false}>
            <bdi>{ENGINE_REGISTRY[e].name}</bdi>
          </Tag>
        ))}
        {entry.needs.map((n) => (
          <span key={n} className="rounded-full border border-ink-150 bg-white/70 px-2 py-[2px] text-xs text-ink-600">
            {t(`needs.${n}`)}
          </span>
        ))}
      </div>
    </article>
  );
}
