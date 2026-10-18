'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

import { getSiteContent, type PlatformMark } from './content';
import { FloatingBrandIcon } from './PlatformMarks';
import { cn } from '@/lib/cn';
import { DUR, EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

function useStep(length: number, ms: number, phase = 0) {
  const [i, setI] = useState(0);

  useEffect(() => {
    let interval = 0;
    const start = window.setTimeout(() => {
      interval = window.setInterval(() => {
        if (document.visibilityState === 'hidden') return;
        setI((n) => (n + 1) % length);
      }, ms);
    }, phase);

    return () => {
      window.clearTimeout(start);
      window.clearInterval(interval);
    };
  }, [length, ms, phase]);

  return i;
}

const CLIPS_EN = [
  { at: 4, w: 17, len: '0:48' },
  { at: 27, w: 24, len: '1:12' },
  { at: 56, w: 13, len: '0:36' },
  { at: 74, w: 21, len: '1:04' },
];

const CLIPS_AR = [
  { at: 4, w: 17, len: '0:48' },
  { at: 27, w: 24, len: '1:12' },
  { at: 56, w: 13, len: '0:36' },
  { at: 74, w: 21, len: '1:04' },
];

export function ClipStrip() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const { siteNum } = getSiteContent(locale);
  const isAr = locale === 'ar';
  const clips = isAr ? CLIPS_AR : CLIPS_EN;
  const i = useStep(clips.length, 2600, 0);
  const clip = clips[i] ?? clips[0];
  if (!clip) return null;

  return (
    <div className="w-full">
      <div className="relative h-[44px] w-full overflow-hidden rounded-in border border-white/15 bg-ink-850">
        <span
          aria-hidden
          className="absolute inset-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,255,255,0.16) 0 1px, transparent 1px 7px)',
          }}
        />

        <motion.span
          aria-hidden
          className="absolute inset-y-0 rounded-[7px] border border-brand-lift bg-brand-lift/20"
          initial={false}
          animate={{ left: `${clip.at}%`, width: `${clip.w}%` }}
          transition={{ duration: reduce ? 0 : 0.62, ease: EASE }}
        />

        {(['at', 'end'] as const).map((edge) => (
          <motion.span
            key={edge}
            aria-hidden
            className="absolute inset-y-0 w-px bg-white"
            initial={false}
            animate={{ left: `${edge === 'at' ? clip.at : clip.at + clip.w}%`, opacity: 0.85 }}
            transition={{ duration: reduce ? 0 : 0.62, ease: EASE }}
          />
        ))}
      </div>

      <p className="mt-2 flex items-center justify-between font-mono text-mono-xs text-white/75">
        <span className="tabular-nums">
          {isAr
            ? `مقطع ${siteNum.format(i + 1)} من ${siteNum.format(clips.length)}`
            : `Segment ${siteNum.format(i + 1)} of ${siteNum.format(clips.length)}`}
        </span>
        <span className="flex items-center gap-1.5 tabular-nums text-brand-lift">
          <Icon name="clock" size={12} />
          {clip.len}
        </span>
      </p>
    </div>
  );
}

const CAPTIONS_EN: Record<PlatformMark['key'], { text: string; tags: string[] }> = {
  youtube: { text: 'How to turn a 1-hour session into 5 native cuts', tags: [] },
  facebook: { text: 'The part nobody talks about in the first 5 minutes.', tags: ['#Reels'] },
  instagram: { text: 'Five minutes that change the entire workflow.', tags: ['#Creators', '#Reels'] },
  tiktok: { text: 'Wait for the payoff in the final 10 seconds', tags: ['#fyp', '#creator', '#tips'] },
  snapchat: { text: 'Watch until the end.', tags: [] },
};

const CAPTIONS_AR: Record<PlatformMark['key'], { text: string; tags: string[] }> = {
  youtube: { text: 'كيف تقصّ ساعة إلى خمسة مقاطع', tags: [] },
  facebook: { text: 'الجزء الذي لا يتحدّث عنه أحد في البداية.', tags: ['#ريلز'] },
  instagram: { text: 'خمس دقائق تُحدث الفارق.', tags: ['#محتوى', '#ريلز'] },
  tiktok: { text: 'الحقيقة في العشر ثوانٍ الأخيرة', tags: ['#لك', '#محتوى', '#نصائح'] },
  snapchat: { text: 'انظر إلى النهاية.', tags: [] },
};

export function CaptionSwap() {
  const { locale } = usePrefs();
  const { PLATFORM_MARKS: marks } = getSiteContent(locale);
  const isAr = locale === 'ar';
  const captions = isAr ? CAPTIONS_AR : CAPTIONS_EN;
  const i = useStep(marks.length, 2400, 800);
  const mark = marks[i % marks.length];
  const cap = mark ? captions[mark.key] : undefined;
  const reduce = useReduce();
  if (!mark || !cap) return null;

  return (
    <div className="w-full">
      <div className="flex items-center gap-2.5">
        {/* Flat containerless brand icon with live animated gradient */}
        <FloatingBrandIcon mark={mark} size={22} />
        <span className="text-xs font-bold tracking-tight text-ink-900">{mark.label}</span>
        <span aria-hidden className="ms-auto flex items-center gap-[4px]">
          {marks.map((m, n) => (
            <motion.span
              key={m.key}
              className="block h-[3px] rounded-full"
              initial={false}
              animate={{
                width: n === i ? 14 : 4,
                backgroundColor: n === i ? '#18171A' : 'rgba(24,23,26,0.22)',
              }}
              transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
            />
          ))}
        </span>
      </div>

      <div className="mt-2 min-h-[60px] rounded-in border border-ink-150 bg-ink-50/70 p-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mark.key}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -5 }}
            transition={{ duration: DUR.swap, ease: EASE }}
          >
            <p className="truncate text-xs font-semibold text-ink-900">{cap.text}</p>
            {cap.tags.length ? (
              <p className="mt-1.5 flex flex-wrap gap-1.5">
                {cap.tags.map((tag) => (
                  <span
                    key={tag}
                    className="font-mono text-mono-xs font-semibold text-brand-600"
                  >
                    {tag}
                  </span>
                ))}
              </p>
            ) : (
              <p className="mt-1.5 font-mono text-mono-xs text-ink-400">
                {isAr ? 'لا وسوم — نقاء أعلى للنقرات' : 'No hashtags — cleaner shelf CTR'}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const CALLS_EN = [
  { lane: 'read', label: 'Read analytics', gated: false },
  { lane: 'write', label: 'Publish to TikTok', gated: true },
  { lane: 'read', label: 'Fetch clips', gated: false },
  { lane: 'write', label: 'Schedule post', gated: true },
] as const;

const CALLS_AR = [
  { lane: 'read', label: 'قراءة التحليلات', gated: false },
  { lane: 'write', label: 'نشر على تيك توك', gated: true },
  { lane: 'read', label: 'جلب المقاطع', gated: false },
  { lane: 'write', label: 'جدولة المنشور', gated: true },
] as const;

export function AssistantGate() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const calls = isAr ? CALLS_AR : CALLS_EN;
  const i = useStep(calls.length, 2800, 1600);
  const [phase, setPhase] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setPhase(0);
    const at = (ms: number, p: number) => timers.current.push(window.setTimeout(() => setPhase(p), ms));
    if (calls[i]?.gated) {
      at(520, 1);
      at(1340, 2);
    } else {
      at(560, 2);
    }
    return () => {
      timers.current.forEach(window.clearTimeout);
      timers.current = [];
    };
  }, [i, calls]);

  const call = calls[i] ?? calls[0];
  if (!call) return null;

  const held = phase === 1;
  const through = phase === 2;

  return (
    <div className="w-full">
      <div className="relative h-[56px] w-full overflow-hidden rounded-in border border-ink-150 bg-ink-50/70">
        <span aria-hidden className="pat-grid absolute inset-0 opacity-60" />

        {(['read', 'write'] as const).map((lane, n) => (
          <span
            key={lane}
            aria-hidden
            className="absolute inset-x-3 h-px bg-ink-200"
            style={{ top: n === 0 ? 18 : 38 }}
          />
        ))}

        <motion.span
          aria-hidden
          className="absolute w-[2px] rounded-full"
          style={{ top: 26, height: 22, insetInlineEnd: '38%' }}
          initial={false}
          animate={{
            backgroundColor: held ? '#D9542B' : 'rgba(24,23,26,0.22)',
            scaleY: held && !reduce ? 1.18 : 1,
          }}
          transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
        />

        <motion.span
          aria-hidden
          className="absolute block h-[8px] w-[8px] rounded-full"
          style={{ top: call.gated ? 34 : 14 }}
          initial={false}
          animate={{
            insetInlineEnd: through ? '84%' : call.gated && held ? '40%' : '4%',
            backgroundColor: call.gated ? '#D9542B' : '#1F5FA8',
          }}
          transition={{ duration: reduce ? 0 : 0.58, ease: EASE }}
        />

        <p className="absolute bottom-[4px] start-3 font-mono text-mono-xs text-ink-400">
          {isAr ? 'قراءة' : 'READ'}
        </p>
        <p className="absolute end-3 top-[4px] font-mono text-mono-xs text-ink-400">
          {isAr ? 'كتابة' : 'WRITE'}
        </p>
      </div>

      {/* Containerless Flat Icon Row */}
      <p className="mt-2 flex items-center gap-2 text-xs">
        <Icon
          name={call.gated ? 'shield' : 'eye'}
          size={15}
          className={cn(
            'shrink-0',
            call.gated ? 'text-brand-600' : 'text-info-ink',
          )}
        />
        <span className="min-w-0 truncate font-semibold text-ink-900">{call.label}</span>
        <span
          className={cn(
            'ms-auto shrink-0 font-mono text-mono-xs font-semibold',
            call.gated ? 'text-brand-600' : 'text-ink-400',
          )}
        >
          {call.gated
            ? isAr
              ? 'موافقة الحارس'
              : 'Guard approved'
            : isAr
              ? 'قراءة مفتوحة'
              : 'Read — open'}
        </span>
      </p>
    </div>
  );
}
