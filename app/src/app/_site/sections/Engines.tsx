'use client';

import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import { Glint } from '@/components/motion/Glint';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Spotlight } from '@/components/motion/Spotlight';
import { EngineMark } from '@/components/ui/EngineMark';
import { Icon } from '@/components/ui/Icon';
import { BuildChip, SoonBadge } from '@/components/ui/SoonBadge';

import { MoreLink } from '../MoreLink';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { SITE_ENGINES, SITE_SURFACES, registryItemName, siteCopy } from '../content';

/**
 * One pane per engine, in registry order, each wearing the state the registry
 * gives it (ADR-058) and the description the dashboard uses (`eng.<id>.desc`).
 * An asymmetric split (ADR-084): the argument on one side with its way onward,
 * the engines on the other, the built ones first and lit, each saying what the
 * panel does with it today. On the Product page the control plane's own
 * surfaces follow as chips (same registry, so a surface that ships flips
 * there by itself); the landing keeps to what works (ADR-087).
 *
 * `onward` is the landing's: on the Product page the section is already there.
 */
export function Engines({ onward = true, block = false }: { onward?: boolean; block?: boolean }) {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale);

  return (
    <Section id="engines" block={block ? 'engines' : undefined}>
      <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]')}>
        <div className={SPACE.column}>
          <SectionHead eyebrow={copy.engines.eyebrow} title={copy.engines.title} lede={copy.engines.lede} />
          {block ? null : (
            <RevealBlock className="flex flex-col gap-3">
              <p className="eyebrow">{copy.engines.surfaces}</p>
              <ul className="flex flex-wrap gap-2">
                {SITE_SURFACES.map((s) => (
                  <li key={s.id}>
                    <BuildChip id={s.id} name={registryItemName(s.id, locale)} />
                  </li>
                ))}
              </ul>
            </RevealBlock>
          )}
          {onward ? (
            <RevealBlock>
              <MoreLink href="/features">{copy.engines.more}</MoreLink>
            </RevealBlock>
          ) : null}
        </div>

        <RevealGroup className={cn('grid sm:grid-cols-2', SPACE.cards)}>
          {SITE_ENGINES.map((engine) => {
            const built = engine.state === 'built';
            return (
              <RevealItem key={engine.id} className="flex">
                <Spotlight
                  className={cn(
                    'card group flex w-full flex-col gap-4 transition-[transform,box-shadow] duration-240 ease-brand hover:-translate-y-0.5 hover:shadow-card',
                    CARD_PAD,
                    !built && 'border-dashed',
                  )}
                >
                  {built ? <Glint /> : null}
                  <div className="flex items-start justify-between gap-3">
                    <span className="transition-transform duration-240 ease-brand group-hover:scale-105">
                      <EngineMark id={engine.id} muted={!built} size={46} />
                    </span>
                    {built ? (
                      <span className="inline-flex items-center gap-[5px] rounded-full border border-success-line bg-success-wash px-2.5 py-[3px] font-mono text-mono-sm uppercase text-success-ink ltr:tracking-wide">
                        <Icon name="check" size={10} strokeWidth={2.5} />
                        {copy.built}
                      </span>
                    ) : (
                      <SoonBadge id={engine.id} />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col">
                    <h3 className={cn('text-tile font-semibold', built ? 'text-ink-900' : 'text-ink-700')}>
                      <bdi>{engine.name}</bdi>
                    </h3>
                    <p className="mt-2 text-body leading-relaxed text-ink-600">{t(`eng.${engine.id}.desc`)}</p>
                    {built ? (
                      <div className="mt-auto pt-4">
                        <p className="eyebrow">{copy.engines.today.title}</p>
                        <ul className="mt-2.5 flex flex-col gap-2">
                          {copy.engines.today.items.map((item) => (
                            <li key={item} className="flex items-start gap-2 text-sm leading-snug text-ink-700">
                              <Icon name="check" size={13} strokeWidth={2.5} className="mt-[2px] shrink-0 text-success-ink" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <p className="mt-auto pt-3 text-xs leading-relaxed text-ink-600">{t('eng.soonNote')}</p>
                    )}
                  </div>
                </Spotlight>
              </RevealItem>
            );
          })}
        </RevealGroup>
      </div>
    </Section>
  );
}
