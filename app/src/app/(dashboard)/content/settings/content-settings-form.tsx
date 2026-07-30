'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { useState } from 'react';

import { cn } from '@/lib/cn';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock } from '@/components/motion/Reveal';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Toggle } from '@/components/ui/Form';
import { PageHeader } from '@/components/shell/PageHeader';
import { saveContentSettings, type ContentSettingsState } from './actions';

/**
 * إعداد المحتوى — the review policy, on its own page beside the clips it governs.
 *
 * There is exactly one switch here on purpose. It answers a question that used to
 * be answered twice and differently: the UI guard refused every draft while the
 * publish action let one through, so whether a clip could go out without review
 * depended on which door you came in by. Now both read this row.
 *
 * The consequence of each position is written out rather than implied, because the
 * permissive one removes the product's declared first rule ("مفيش نشر بدون موافقة
 * إنسان") and the reader deserves to see that before they flip it, not after.
 */
export function ContentSettingsForm() {
  const [state, formAction] = useFormState<ContentSettingsState, FormData>(saveContentSettings, null);
  const { view } = useStudio();

  /**
   * Seeded from the snapshot the layout already loaded — the same row the guard
   * reads, so this page cannot show one answer while publishing enforces another.
   * Local state after that is the switch's visual position only; what gets
   * reported is whatever the server says came back.
   */
  const [on, setOn] = useState(view.data.settings.allowPublishWithoutReview);

  const waiting = view.clips.counts.draft;

  return (
    <>
      <PageHeader
        title="إعداد المحتوى"
        lede="مين اللي بيقرّر إن المقطع يتنشر — إنت ولا الأتمتة."
        back={{ href: '/content', label: 'المحتوى' }}
      />

      <RevealBlock>
        <form action={formAction}>
          <Card>
            <CardHead
              title="مراجعة قبل النشر"
              sub={on ? 'مقفولة — النشر بيعدّي على طول' : 'شغّالة — لازم تعتمد بنفسك'}
            >
              <StatusPill tone={on ? 'warn' : 'ok'} icon={on ? 'alert' : 'shield'}>
                {on ? 'بدون مراجعة' : 'محمي'}
              </StatusPill>
            </CardHead>

            {/* The switch is a real checkbox so the form submits without JS; the
                Toggle is its visual half and drives the same name. */}
            <input
              type="checkbox"
              name="allowPublishWithoutReview"
              className="sr-only"
              checked={on}
              onChange={(e) => setOn(e.target.checked)}
            />

            <div className="flex items-start gap-4">
              <Toggle checked={on} onChange={setOn} label="اسمح بالنشر من غير مراجعة" />
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium text-ink-900">اسمح بالنشر من غير مراجعة</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-500">
                  لما تكون شغّالة، أي مقطع جديد يقدر يتنشر من حالة «مسوّدة» على طول من غير ما حد
                  يبصّ عليه. لما تكون مقفولة، لازم تفتح صفحة المحتوى، تراجع المقطع، وتضغط «اعتماد»
                  الأول.
                </p>
              </div>
            </div>

            {/* Both outcomes stated plainly. The permissive one removes a safety
                rule, so it does not get to hide behind a neutral label. */}
            <ul className="mt-5 flex flex-col">
              <Consequence
                on={!on}
                icon="shield"
                tone="ok"
                title="المراجعة شغّالة (الوضع الافتراضي)"
                body="مفيش مقطع بيوصل لمنصة قبل ما تشوفه وتوافق. المقاطع الجديدة بتستنّى في صفحة المحتوى بعلامة «يحتاج مراجعة»."
              />
              <Consequence
                on={on}
                icon="alert"
                tone="warn"
                title="المراجعة مقفولة"
                body="المقاطع تقدر تتنشر من غير ما تشوفها. الكابشن والهاشتاجات بيتولدوا بالذكاء الاصطناعي، فأي غلطة فيهم هتوصل للجمهور من غير ما حد يوقفها."
              />
            </ul>

            {waiting > 0 ? (
              <p className="mt-4 flex items-center gap-2 rounded-in border border-ink-150 bg-ink-50 px-3 py-2 text-xs text-ink-600">
                <Icon name="layers" size={13} className="shrink-0" />
                فيه {waiting} مقطع مستنّي مراجعة دلوقتي.
                <ButtonLink href="/content" variant="ghost" size="sm" className="ms-auto shrink-0">
                  راجعهم
                </ButtonLink>
              </p>
            ) : null}

            <div className="mt-6 flex items-center gap-3">
              <SaveButton />
              {state ? (
                <p
                  role="status"
                  className={cn('text-xs', state.ok ? 'text-success-ink' : 'text-critical-ink')}
                >
                  {state.message}
                </p>
              ) : null}
            </div>
          </Card>
        </form>
      </RevealBlock>
    </>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="solid" icon="save" disabled={pending}>
      {pending ? 'بنحفظ…' : 'احفظ'}
    </Button>
  );
}

function Consequence({
  on,
  icon,
  tone,
  title,
  body,
}: {
  on: boolean;
  icon: 'shield' | 'alert';
  tone: 'ok' | 'warn';
  title: string;
  body: string;
}) {
  return (
    <li className={cn('rule-dotted flex items-start gap-3 py-3', !on && 'opacity-45')}>
      <Icon
        name={icon}
        size={15}
        className={cn('mt-[2px] shrink-0', tone === 'ok' ? 'text-success-ink' : 'text-warning-ink')}
      />
      <div className="min-w-0">
        <p className="text-body font-medium text-ink-900">{title}</p>
        <p className="mt-[2px] text-xs leading-relaxed text-ink-500">{body}</p>
      </div>
      {on ? (
        <StatusPill tone={tone} className="ms-auto shrink-0">
          الحالي
        </StatusPill>
      ) : null}
    </li>
  );
}
