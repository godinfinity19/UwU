'use client';

import { engineNameParams } from '@/lib/engines/names';
import { useLocale, useT } from '@/lib/prefs';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

const QUESTIONS = [1, 2, 3, 4, 5] as const;

export function HelpView() {
  const t = useT();
  const names = engineNameParams(useLocale());
  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader title={t('help.title')} lede={t('help.lede')} />
      </RevealItem>
      <RevealItem>
        <Card>
          <dl className="flex flex-col">
            {QUESTIONS.map((n) => (
              <div key={n} className="rule-dotted py-4">
                <dt className="text-card font-semibold text-ink-900">{t(`help.q${n}`)}</dt>
                <dd className="mt-1.5 max-w-prose text-body leading-relaxed text-ink-600">{t(`help.a${n}`, names)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </RevealItem>
      <RevealItem>
        <ButtonLink href="/contact" otherHost iconAfter="arrow-right">
          {t('action.contactSales')}
        </ButtonLink>
      </RevealItem>
    </RevealGroup>
  );
}
