'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';

import { capability } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { NotBuilt } from '@/components/ui/Capability';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { prefetchUwuState, Uwu, type UwuState } from '@/components/uwu/Uwu';

type Tool = {
  name: string;
  icon: IconName;
  kind: 'read' | 'write';
  whatAr: string;
  whatEn: string;
  guardAr: string | null;
  guardEn: string | null;
};

const TOOLS: Tool[] = [
  {
    name: 'list_clips',
    icon: 'scissors',
    kind: 'read',
    whatAr: 'يقرأ المقاطع وحالاتها.',
    whatEn: 'Reads clips and their current pipeline statuses.',
    guardAr: null,
    guardEn: null,
  },
  {
    name: 'get_analytics',
    icon: 'gauge',
    kind: 'read',
    whatAr: 'يقرأ الأرقام المتاحة فعلًا لكل منصة.',
    whatEn: 'Reads live metrics across connected platforms.',
    guardAr: null,
    guardEn: null,
  },
  {
    name: 'best_time',
    icon: 'clock',
    kind: 'read',
    whatAr: 'يعيد أفضل ٥ مواعيد محسوبة.',
    whatEn: 'Returns the top 5 computed posting windows.',
    guardAr: null,
    guardEn: null,
  },
  {
    name: 'approve_clip',
    icon: 'check-circle',
    kind: 'write',
    whatAr: 'يحوّل مسوّدة إلى معتمد.',
    whatEn: 'Promotes a draft clip to approved.',
    guardAr: 'مراجعة بشرية — يُسجَّل باسم المالك في سجل الأفعال.',
    guardEn: 'Human review required — logged under the owner in agent_actions.',
  },
  {
    name: 'schedule_post',
    icon: 'calendar',
    kind: 'write',
    whatAr: 'يجدول منشورًا على منصة.',
    whatEn: 'Schedules a clip for publishing on a platform.',
    guardAr: 'البوابة المحروسة نفسها التي تمر عليها نافذة النشر.',
    guardEn: 'Passes through the exact same guarded gate as the publish modal.',
  },
  {
    name: 'publish_now',
    icon: 'upload',
    kind: 'write',
    whatAr: 'ينشر فورًا.',
    whatEn: 'Publishes immediately.',
    guardAr: 'evaluatePublishGuard على الخادم: الاتصال + الحد اليومي + تأكيد بشري. أي نداء غير بشري يُرفض.',
    guardEn: 'Server evaluatePublishGuard: connection + daily cap + human confirmation required.',
  },
  {
    name: 'update_settings',
    icon: 'sliders',
    kind: 'write',
    whatAr: 'يغيّر إعدادًا.',
    whatEn: 'Updates workspace settings.',
    guardAr: 'ممنوع على البنود المعلنة «غير منفّذة» — سجل القدرات نفسه.',
    guardEn: 'Blocked on unimplemented capabilities via the shared capability registry.',
  },
];

const EXAMPLES = {
  ar: [
    'ما أعلى ٣ مقاطع تنتظر المراجعة؟',
    'جدوِل المعتمد كله على أفضل وقت في الأسبوع المقبل',
    'لماذا لا توجد أرقام لإنستجرام؟',
    'كم أنفقنا هذا الشهر؟',
  ],
  en: [
    'What are the top 3 clips waiting for review?',
    'Schedule all approved clips at next week’s best slots',
    'Why are Instagram metrics missing?',
    'How much did we spend on tools this month?',
  ],
} as const;

const AI_STATE_META = {
  ar: {
    ai_idle: {
      label: 'في وضع الاستعداد (ai_idle)',
      desc: 'المساعد جاهز لاستقبال استفساراتك حول المقاطع، الجدولة، وحالة المحركات.',
      tone: 'neutral' as const,
    },
    ai_listening: {
      label: 'يستمع لما تكتبه الآن… (ai_listening)',
      desc: 'يتابع كتابتك لحظيًا ويعود لوضع الاستعداد بعد ١.٥ ثانية من التوقف.',
      tone: 'ok' as const,
    },
    ai_thinking: {
      label: 'يحلّل الطلب ويفحص الصلاحيات… (ai_thinking)',
      desc: 'يراجع عقود الأدوات وحارس النشر (evaluatePublishGuard) قبل توليد الإجابة.',
      tone: 'warn' as const,
    },
    ai_speaking: {
      label: 'يجيب ويعرض خطة التنفيذ (ai_speaking)',
      desc: 'يبثّ الرد المقترح مع بطاقات الأدوات المسموحة.',
      tone: 'ok' as const,
    },
    ai_error: {
      label: 'تنبيه حارس الصلاحيات (ai_error)',
      desc: 'تم إيقاف أداة كتابة غير مصرّح بها أو تعذّر الاتصال بالنموذج.',
      tone: 'bad' as const,
    },
  },
  en: {
    ai_idle: {
      label: 'Standing By (ai_idle)',
      desc: 'Assistant is ready for your questions about clips, scheduling, and engine health.',
      tone: 'neutral' as const,
    },
    ai_listening: {
      label: 'Listening as you type… (ai_listening)',
      desc: 'Tracks your input in real time and returns to idle 1.5s after you pause.',
      tone: 'ok' as const,
    },
    ai_thinking: {
      label: 'Analyzing intent & checking guardrails… (ai_thinking)',
      desc: 'Verifies tool contracts and evaluatePublishGuard before generating a response.',
      tone: 'warn' as const,
    },
    ai_speaking: {
      label: 'Streaming response & action plan (ai_speaking)',
      desc: 'Streams the proposed answer alongside permitted tool cards.',
      tone: 'ok' as const,
    },
    ai_error: {
      label: 'Guardrail / Permission Alert (ai_error)',
      desc: 'Blocked an unauthorized write action or encountered a model connection error.',
      tone: 'bad' as const,
    },
  },
} as const;

export default function AssistantPage(): ReactElement {
  const t = useT();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const cap = capability('assistant.chat');

  const [aiState, setAiState] = useState<
    'ai_idle' | 'ai_listening' | 'ai_thinking' | 'ai_speaking' | 'ai_error'
  >('ai_idle');
  const [draft, setDraft] = useState('');
  const [previewReply, setPreviewReply] = useState<string | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const seqTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (seqTimerRef.current) window.clearTimeout(seqTimerRef.current);
    };
  }, []);

  const handleInputFocus = () => {
    prefetchUwuState('ai_thinking', 256);
    prefetchUwuState('ai_speaking', 256);
  };

  const handleInputChange = (val: string) => {
    setDraft(val);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (val.trim().length > 0) {
      setAiState('ai_listening');
      idleTimerRef.current = window.setTimeout(() => {
        setAiState((prev) => (prev === 'ai_listening' ? 'ai_idle' : prev));
      }, 1500);
    } else {
      setAiState('ai_idle');
    }
  };

  const triggerPreviewPrompt = (promptText: string) => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (seqTimerRef.current) window.clearTimeout(seqTimerRef.current);
    setDraft(promptText);
    setPreviewReply(null);
    setAiState('ai_thinking');

    seqTimerRef.current = window.setTimeout(() => {
      setAiState('ai_speaking');
      setPreviewReply(
        isAr
          ? `معاينة استجابة السمسار لـ «${promptText}»: سيقوم المساعد باستدعاء أداة القراءة المناسبة (list_clips / get_analytics) وعرض النتيجة هنا فور ربط مفتاح النموذج في الخادم.`
          : `Broker Assistant preview for "${promptText}": The assistant will invoke the matching read tool (list_clips / get_analytics) and stream the result here once the server LLM key is enabled.`,
      );
      seqTimerRef.current = window.setTimeout(() => {
        setAiState('ai_idle');
      }, 3200);
    }, 1400);
  };

  const triggerErrorPreview = () => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (seqTimerRef.current) window.clearTimeout(seqTimerRef.current);
    setAiState('ai_error');
    setPreviewReply(
      isAr
        ? 'رفض الحارس (evaluatePublishGuard): لا يمكن تنفيذ publish_now تلقائيًا دون تأكيد بشري صريح من المالك.'
        : 'Guardrail rejected (evaluatePublishGuard): publish_now cannot execute autonomously without explicit human confirmation from the workspace owner.',
    );
    seqTimerRef.current = window.setTimeout(() => {
      setAiState('ai_idle');
    }, 4000);
  };

  const meta = AI_STATE_META[locale][aiState];

  return (
    <>
      <PageHeader
        title={t('nav.assistant')}
        lede={
          isAr
            ? 'مساعد السمسار الذكي بأدوات محروسة — يتفاعل معك لحظيًا ويخضع لنفس بوابة الأمان.'
            : 'Intelligent Broker Assistant with guarded tools — interacts in real time under the same security gate.'
        }
        actions={
          <StatusPill tone="muted">{isAr ? 'معاينة تفاعلية' : 'Interactive Preview'}</StatusPill>
        }
      />

      <RevealBlock>
        <NotBuilt
          id="assistant.chat"
          headline={
            isAr
              ? 'ربط نموذج المحادثة الخلفي قيد التفعيل'
              : 'Backend LLM Streaming Endpoint Ready for Activation'
          }
        >
          <p className="max-w-prose text-xs leading-relaxed text-ink-500">
            {isAr ? (
              <>
                الجدولان <span className="ltr font-mono">agent_chats</span> و{' '}
                <span className="ltr font-mono">agent_actions</span> جاهزان في قاعدة البيانات. يمكنك أدناه تجربة
                واجهة المساعد التفاعلية وحالات الماسكوت الخمس (<span className="ltr font-mono">ai_idle</span> ·{' '}
                <span className="ltr font-mono">ai_listening</span> ·{' '}
                <span className="ltr font-mono">ai_thinking</span> ·{' '}
                <span className="ltr font-mono">ai_speaking</span> ·{' '}
                <span className="ltr font-mono">ai_error</span>).
              </>
            ) : (
              <>
                Database tables <span className="ltr font-mono">agent_chats</span> and{' '}
                <span className="ltr font-mono">agent_actions</span> are provisioned. Try the interactive
                assistant stage and all 5 live mascot states below (<span className="ltr font-mono">ai_idle</span>{' '}
                · <span className="ltr font-mono">ai_listening</span> ·{' '}
                <span className="ltr font-mono">ai_thinking</span> ·{' '}
                <span className="ltr font-mono">ai_speaking</span> ·{' '}
                <span className="ltr font-mono">ai_error</span>).
              </>
            )}
          </p>
          <ButtonLink href="/help" size="sm" variant="outline" icon="help">
            {isAr ? 'اعرف ما يعمل وما لا يعمل' : 'See capability status'}
          </ButtonLink>
        </NotBuilt>
      </RevealBlock>

      <RevealBlock>
        <Card>
          <CardHead
            title={isAr ? 'مساعد UwUMat9 الذكي' : 'UwUMat9 AI Broker Assistant'}
            sub={
              isAr
                ? 'معاينة التفاعل اللحظي وحالات الذكاء الاصطناعي'
                : 'Real-time interaction & AI mascot state preview'
            }
          />

          <div className="flex flex-col gap-5">
            {/* Mascot Floating on Air (على الهواء بدون حاوية) in the Assistant Stage */}
            <div className="flex flex-col items-center justify-between gap-4 rounded-card border border-ink-150 bg-paper p-5 sm:flex-row">
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="shrink-0">
                  <Uwu state={aiState} size={132} label={meta.label} />
                </div>
                <div className="text-center sm:text-start">
                  <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                  <p className="mt-2 max-w-[46ch] text-body leading-relaxed text-ink-700">
                    {meta.desc}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {(
                  [
                    { id: 'ai_idle', label: isAr ? 'استعداد' : 'Idle' },
                    { id: 'ai_listening', label: isAr ? 'استماع' : 'Listening' },
                    { id: 'ai_thinking', label: isAr ? 'تفكير' : 'Thinking' },
                    { id: 'ai_speaking', label: isAr ? 'تحدّث' : 'Speaking' },
                    { id: 'ai_error', label: isAr ? 'خطأ/رفض' : 'Error/Guard' },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() =>
                      btn.id === 'ai_error' ? triggerErrorPreview() : setAiState(btn.id)
                    }
                    className={cn(
                      'rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                      aiState === btn.id
                        ? 'border-ink-900 bg-ink-900 text-white'
                        : 'border-ink-200 bg-white text-ink-600 hover:text-ink-900',
                    )}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>

            {previewReply ? (
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  'rounded-in border p-4 text-body leading-relaxed',
                  aiState === 'ai_error'
                    ? 'border-critical-line bg-critical-wash text-critical-ink'
                    : 'border-ink-200 bg-white text-ink-800',
                )}
              >
                {previewReply}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {EXAMPLES[locale].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => triggerPreviewPrompt(s)}
                  className="rounded-full border border-ink-200 bg-white px-3 py-[6px] text-xs font-medium text-ink-700 transition-colors hover:border-brand-500 hover:text-brand-600"
                >
                  {s}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                triggerPreviewPrompt(draft.trim());
              }}
              className="flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={draft}
                onFocus={handleInputFocus}
                onChange={(e) => handleInputChange(e.target.value)}
                aria-label={isAr ? 'اكتب سؤالك للمساعد' : 'Ask the assistant'}
                placeholder={
                  isAr
                    ? 'اكتب هنا لتجربة استماع المساعد (ai_listening) ثم اضغط معاينة…'
                    : 'Type here to test live listening (ai_listening), then press Preview…'
                }
                className="min-h-[46px] w-full resize-none rounded-in border border-ink-200 bg-white px-3 py-2 text-body leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none"
              />
              <Button type="submit" variant="solid" icon="send" disabled={!draft.trim()}>
                {isAr ? 'معاينة' : 'Preview'}
              </Button>
            </form>
          </div>
        </Card>
      </RevealBlock>

      <RevealBlock>
        <Card>
          <CardHead
            title={isAr ? 'الأدوات المسموحة' : 'Permitted Agent Tools'}
            sub={isAr ? `${TOOLS.length} أداة مخطّطة` : `${TOOLS.length} guarded tools`}
          />
          <p className="mb-4 max-w-prose text-body leading-relaxed text-ink-600">
            {isAr ? (
              <>
                هذه هي العقود البرمجية التي يتصل النموذج عبرها. أدوات القراءة مفتوحة، وأدوات الكتابة تمر على{' '}
                <strong className="font-semibold text-ink-900">الحارس نفسه</strong> الذي تمر عليه الأزرار، حتى لا يكون
                هناك مسار نشر ثانٍ غير محسوب.
              </>
            ) : (
              <>
                These are the strict tool contracts exposed to the model. Read tools are open, while write
                tools pass through the <strong className="font-semibold text-ink-900">exact same server guard</strong>{' '}
                as UI buttons — ensuring no unguarded publishing path exists.
              </>
            )}
          </p>

          <ul className="flex flex-col gap-2">
            {TOOLS.map((tool) => {
              const what = isAr ? tool.whatAr : tool.whatEn;
              const guard = isAr ? tool.guardAr : tool.guardEn;
              return (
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
                    <span className="block text-xs text-ink-700">{what}</span>
                    {guard ? (
                      <span className="mt-1 flex items-start gap-[6px] text-xs text-warning-ink">
                        <Icon name="shield" size={11} className="mt-[2px] shrink-0" />
                        {guard}
                      </span>
                    ) : null}
                  </span>

                  <StatusPill
                    tone={tool.kind === 'write' ? 'warn' : 'neutral'}
                    icon={tool.kind === 'write' ? 'lock' : 'eye'}
                  >
                    {tool.kind === 'write'
                      ? isAr
                        ? 'تكتب'
                        : 'Write'
                      : isAr
                        ? 'تقرأ'
                        : 'Read'}
                  </StatusPill>
                </li>
              );
            })}
          </ul>

          <p className="mt-4 flex items-start gap-2 rounded-in border border-info-line bg-info-wash/60 px-3 py-2 text-xs leading-relaxed text-info-ink">
            <Icon name="logs" size={13} className="mt-[2px] shrink-0" />
            <span>
              {isAr ? (
                <>
                  كل نداء كتابة يجب أن يُسجَّل في <span className="ltr font-mono">agent_actions</span> بالمُدخل والنتيجة. من دون
                  هذا السجل، يصبح المساعد الذي ينشر بالنيابة عنك شيئًا يستحيل أن تراجعه.
                </>
              ) : (
                <>
                  Every write call is logged in <span className="ltr font-mono">agent_actions</span> with its
                  input payload and outcome so every automated action remains auditable.
                </>
              )}
            </span>
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-500">{cap.note}</p>
        </Card>
      </RevealBlock>
    </>
  );
}

