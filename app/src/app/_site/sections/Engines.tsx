'use client';

import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Spotlight } from '@/components/motion/Spotlight';
import { EngineMark } from '@/components/ui/EngineMark';
import { Icon } from '@/components/ui/Icon';
import { BuildChip, SoonBadge } from '@/components/ui/SoonBadge';

import { Section, SectionHead } from '../Section';
import { SITE_ENGINES, SITE_SURFACES, registryItemName, siteCopy } from '../content';

/**
 * One pane per engine, in registry order, each wearing the state the registry
 * gives it (ADR-058) and the description the dashboard uses (`eng.<id>.desc`).
 * Under them, the control plane's own surfaces as chips — same registry, so a surface that
 * ships flips here without anyone touching this file.
 */
export function Engines() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale);

  return (
    <Section id="engines">
      <SectionHead eyebrow={copy.engines.eyebrow} title={copy.engines.title} lede={copy.engines.lede} />

      <RevealGroup className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SITE_ENGINES.map((engine) => {
          const built = engine.state === 'built';
          return (
            <RevealItem key={engine.id} className="flex">
              <Spotlight className="card flex w-full flex-col gap-6 p-5">
                <div className="flex items-start justify-between gap-3">
                  <EngineMark id={engine.id} muted={!built} size={44} />
                  {built ? (
                    <span className="inline-flex items-center gap-[5px] rounded-sm border border-success-line bg-success-wash px-2 py-[3px] font-mono text-mono-sm uppercase tracking-wide text-success-ink">
                      <Icon name="check" size={10} strokeWidth={2.5} />
                      {copy.built}
                    </span>
                  ) : (
                    <SoonBadge id={engine.id} />
                  )}
                </div>
                {/* Names and lines start at the same height in a row of four; the "Soon" note sits at the foot. */}
                <div className="flex flex-1 flex-col">
                  <h3 className={cn('text-tile font-semibold', built ? 'text-ink-900' : 'text-ink-700')}>
                    <bdi>{engine.name}</bdi>
                  </h3>
                  <p className="mt-2 text-body leading-relaxed text-ink-600">{t(`eng.${engine.id}.desc`)}</p>
                  {built ? null : <p className="mt-auto pt-2 text-xs leading-relaxed text-ink-500">{t('eng.soonNote')}</p>}
                </div>
              </Spotlight>
            </RevealItem>
          );
        })}
      </RevealGroup>

      <RevealBlock className="glass-tile mt-4 flex flex-col gap-3 rounded-card px-5 py-4 sm:flex-row sm:items-center">
        <p className="eyebrow shrink-0 sm:me-2">{copy.engines.surfaces}</p>
        <ul className="flex flex-wrap gap-2">
          {SITE_SURFACES.map((s) => (
            <li key={s.id}>
              <BuildChip id={s.id} name={registryItemName(s.id, locale)} />
            </li>
          ))}
        </ul>
      </RevealBlock>
    </Section>
  );
}
