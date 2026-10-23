'use client';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { usePrefs, useT } from '@/lib/prefs';
import type { TemplateEntry } from '@/lib/templates/catalog';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Tag } from '@/components/ui/Pill';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';

import { Section, SectionHead } from '../Section';
import { SITE_TEMPLATES, SITE_URLS, siteCopy } from '../content';

/**
 * The catalogue as the dashboard shows it — same entries, same names, same lock —
 * walked from `lib/templates/catalog`. The ink card at the end is the honest path
 * while every entry is locked: ask, and we build it with you.
 */
export function Templates() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).templates;

  return (
    <Section id="workflows" className="scroll-mt-24">
      <SectionHead eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} />

      <RevealGroup className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {SITE_TEMPLATES.map((entry) => (
          <RevealItem key={entry.id} className="flex">
            <TemplateCard entry={entry} />
          </RevealItem>
        ))}

        <RevealItem className="flex md:col-span-2 lg:col-span-1 lg:col-start-4 lg:row-span-2 lg:row-start-1">
          <article className="on-ink flex w-full flex-col rounded-card p-6">
            <h3 className="text-tile font-semibold text-white">{t('wf.custom.title')}</h3>
            <p className="mt-3 text-body leading-relaxed text-white/75">{t('wf.custom.body')}</p>
            <ol className="mt-6 flex flex-col gap-2">
              {copy.custom.map((step, i) => (
                <li key={step} className="flex items-center gap-3 rounded-in bg-white/[0.06] px-3 py-2.5 text-body text-white/85">
                  <span className="ltr-num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/15 font-mono text-mono-lg font-semibold">{i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
            <ButtonLink href={SITE_URLS.contact} variant="onInkSolid" iconAfter="arrow-right" className="mt-6 self-start lg:mt-auto rtl:[&>svg]:-scale-x-100">
              {t('action.contactSales')}
            </ButtonLink>
          </article>
        </RevealItem>
      </RevealGroup>
    </Section>
  );
}

function TemplateCard({ entry }: { entry: TemplateEntry }) {
  const t = useT();
  const soon = entry.state === 'soon';
  return (
    <article
      aria-label={`${t(`tpl.${entry.id}.name`)}${soon ? ` — ${t('cap.soon')}` : ''}`}
      className="card flex w-full flex-col gap-3 p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <Tag>{t(`wf.cat.${entry.category}`)}</Tag>
        <TemplateSoonBadge id={entry.id} />
      </div>
      <h3 className="mt-1 text-sub font-semibold text-ink-900">{t(`tpl.${entry.id}.name`)}</h3>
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
