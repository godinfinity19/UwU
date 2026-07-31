'use client';

import type { ReactElement } from 'react';

import { capability } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Capable, NotBuilt } from '@/components/ui/Capability';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * The assistant.
 *
 * There is no model behind this — `agent_chats` and `agent_actions` exist in the
 * schema and are empty, and nothing in the app writes to them. The page says so at
 * the top, and it does NOT ship a composer that accepts a message and drops it:
 * the shape is rendered inside `<Capable>`, which makes the whole block inert
 * (keyboard included) and prints the registry's reason underneath. A text box that
 * silently swallows what you typed is the worst version of this screen.
 *
 * What it *does* commit to is the part that has to be designed before any model is
 * connected: **which tools it may call, and what happens when a tool writes.**
 * Every writing tool goes through the same publish guard the buttons go through. An
 * assistant that can publish by a route the UI cannot is not a feature, it is a
 * second, unaudited publish path — and the product is built around there being
 * exactly one (`publishClipToTargets`).
 */

type Tool = {
  name: string;
  icon: IconName;
  kind: 'read' | 'write';
  what: string;
  guard: string | null;
};

const TOOLS: Tool[] = [
  { name: 'list_clips', icon: 'scissors', kind: 'read', what: 'يقرأ المقاطع وحالاتها.', guard: null },
  { name: 'get_analytics', icon: 'gauge', kind: 'read', what: 'يقرأ الأرقام المتاحة فعلًا لكل منصة.', guard: null },
  { name: 'best_time', icon: 'clock', kind: 'read', what: 'يعيد أفضل ٥ مواعيد محسوبة.', guard: null },
  {
    name: 'approve_clip',
    icon: 'check-circle',
    kind: 'write',
    what: 'يحوّل مسوّدة إلى معتمد.',
    guard: 'مراجعة بشرية — يُسجَّل باسم المالك في سجل الأفعال.',
  },
  {
    name: 'schedule_post',
    icon: 'calendar',
    kind: 'write',
    what: 'يجدول منشورًا على منصة.',
    guard: 'البوابة المحروسة نفسها التي تمر عليها نافذة النشر.',
  },
  {
    name: 'publish_now',
    icon: 'upload',
    kind: 'write',
    what: 'ينشر فورًا.',
    guard: 'evaluatePublishGuard على الخادم: الاتصال + الحد اليومي + تأكيد بشري. أي نداء غير بشري يُرفض.',
  },
  {
    name: 'update_settings',
    icon: 'sliders',
    kind: 'write',
    what: 'يغيّر إعدادًا.',
    guard: 'ممنوع على البنود المعلنة «غير منفّذة» — سجل القدرات نفسه.',
  },
];

/** examples of the intent, not buttons — there is nothing to send them to */
const EXAMPLES = [
  'ما أعلى ٣ مقاطع تنتظر المراجعة؟',
  'جدوِل المعتمد كله على أفضل وقت في الأسبوع المقبل',
  'لماذا لا توجد أرقام لإنستجرام؟',
  'كم أنفقنا هذا الشهر؟',
];

export default function AssistantPage(): ReactElement {
  const t = useT();
  const cap = capability('assistant.chat');

  return (
    <>
      <PageHeader
        title={t('nav.assistant')}
        lede="محادثة عربية بأدوات محروسة، غير موصولة بنموذج بعد."
        /* «المرحلة ٤» used to sit here. It was OUR internal build-phase number,
           rendered to the customer with no referent — nobody outside this repo
           can know what phase four is, or how many phases there are, so it read
           as a rank the reader had been assigned. What the customer actually
           needs to know is whether the feature works, and that is what the pill
           says now. */
        actions={<StatusPill tone="muted">قيد التطوير</StatusPill>}
      />

      <RevealBlock>
        <NotBuilt id="assistant.chat" headline="المحادثة لا تعمل بعد">
          <p className="max-w-prose text-xs leading-relaxed text-ink-500">
            الجدولان <span className="ltr font-mono">agent_chats</span> و{' '}
            <span className="ltr font-mono">agent_actions</span> موجودان في السكيما وفارغان. الناقص هو الربط بالنموذج —
            والواجهة أدناه جاهزة لاستقباله.
          </p>
          <ButtonLink href="/help" size="sm" variant="outline" icon="help">
            اعرف ما يعمل وما لا يعمل
          </ButtonLink>
        </NotBuilt>
      </RevealBlock>

      {/* The composer, shaped but genuinely inert — so the layout is decided before
          the model arrives, without pretending it already did. */}
      <RevealBlock>
        <Card>
          <CardHead title="المحادثة" sub="معاينة الشكل" />
          <Capable id="assistant.chat">
            <div className="flex flex-col gap-4">
              <div className="flex min-h-[180px] flex-col justify-center gap-3 rounded-lg border border-dashed border-ink-200 bg-ink-50/50 p-5 text-center">
                <span className="mx-auto grid h-10 w-10 place-items-center rounded-full border border-ink-200 bg-white text-ink-500">
                  <Icon name="bot" size={18} />
                </span>
                <p className="text-body text-ink-500">هنا ستظهر الرسائل — وكل نداء أداة بطاقة منفصلة تحت الرد.</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((s) => (
                  <span
                    key={s}
                    className="rounded-full border border-ink-200 bg-white px-3 py-[6px] text-xs text-ink-600"
                  >
                    {s}
                  </span>
                ))}
              </div>

              <div className="flex items-end gap-2">
                {/* readOnly on purpose: there is no endpoint, so accepting text
                    would be accepting it into nothing. */}
                <textarea
                  rows={2}
                  readOnly
                  value=""
                  aria-label="اكتب سؤالك"
                  placeholder="اكتب سؤالك…"
                  className="min-h-[46px] w-full resize-none rounded-in border border-ink-200 bg-ink-50 px-3 py-2 text-body leading-relaxed text-ink-500 placeholder:text-ink-400"
                />
                <Button variant="solid" icon="send" disabled>
                  إرسال
                </Button>
              </div>
            </div>
          </Capable>
        </Card>
      </RevealBlock>

      <RevealBlock>
        <Card>
          <CardHead title="الأدوات المسموحة" sub={`${TOOLS.length} أداة مخطّطة`} />
          <p className="mb-4 max-w-prose text-body leading-relaxed text-ink-600">
            لا توجد أي منها الآن — هذه هي العقود التي سيتصل النموذج عبرها. أدوات القراءة مفتوحة، وأدوات الكتابة تمر على{' '}
            <strong className="font-semibold text-ink-900">الحارس نفسه</strong> الذي تمر عليه الأزرار، حتى لا يكون
            هناك مسار نشر ثانٍ غير محسوب.
          </p>

          <ul className="flex flex-col gap-2">
            {TOOLS.map((tool) => (
              <li
                key={tool.name}
                className={cn(
                  'flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-start',
                  tool.kind === 'write' ? 'border-ink-200 bg-white' : 'border-ink-150 bg-ink-50/50',
                )}
              >
                <span className="flex shrink-0 items-center gap-2 sm:w-[190px]">
                  <Icon name={tool.icon} size={14} className="shrink-0 text-ink-500" />
                  <code className="ltr font-mono text-mono-lg text-ink-900">{tool.name}</code>
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-ink-700">{tool.what}</span>
                  {tool.guard ? (
                    <span className="mt-1 flex items-start gap-[6px] text-xs text-warning-ink">
                      <Icon name="shield" size={11} className="mt-[2px] shrink-0" />
                      {tool.guard}
                    </span>
                  ) : null}
                </span>

                <StatusPill
                  tone={tool.kind === 'write' ? 'warn' : 'neutral'}
                  icon={tool.kind === 'write' ? 'lock' : 'eye'}
                >
                  {tool.kind === 'write' ? 'تكتب' : 'تقرأ'}
                </StatusPill>
              </li>
            ))}
          </ul>

          <p className="mt-4 flex items-start gap-2 rounded-in border border-info-line bg-info-wash/60 px-3 py-2 text-xs leading-relaxed text-info-ink">
            <Icon name="logs" size={13} className="mt-[2px] shrink-0" />
            كل نداء كتابة يجب أن يُسجَّل في <span className="ltr font-mono">agent_actions</span> بالمُدخل والنتيجة. من دون
            هذا السجل، يصبح المساعد الذي ينشر بالنيابة عنك شيئًا يستحيل أن تراجعه.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-500">{cap.note}</p>
        </Card>
      </RevealBlock>
    </>
  );
}
