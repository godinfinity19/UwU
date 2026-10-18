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

const CLIPS_EN = [
  { at: 4, w: 17, len: '0:48', score: '96% Viral' },
  { at: 27, w: 24, len: '1:12', score: '92% Viral' },
  { at: 56, w: 13, len: '0:36', score: '98% Viral' },
  { at: 74, w: 21, len: '1:04', score: '94% Viral' },
];

const CLIPS_AR = [
  { at: 4, w: 17, len: '0:48', score: '96% انتشار' },
  { at: 27, w: 24, len: '1:12', score: '92% انتشار' },
  { at: 56, w: 13, len: '0:36', score: '98% انتشار' },
  { at: 74, w: 21, len: '1:04', score: '94% انتشار' },
];

export function ClipStrip() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const { siteNum } = getSiteContent(locale);
  const isAr = locale === 'ar';
  const clips = isAr ? CLIPS_AR : CLIPS_EN;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setI((n) => (n + 1) % clips.length);
    }, 2800);
    return () => window.clearInterval(interval);
  }, [clips.length, paused]);

  const clip = clips[i] ?? clips[0];
  if (!clip) return null;

  return (
    <div
      className="w-full"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Interactive Waveform Timeline — Clickable Segments */}
      <div className="relative h-[46px] w-full overflow-hidden rounded-in border border-white/15 bg-ink-850">
        <span
          aria-hidden
          className="absolute inset-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,255,255,0.16) 0 1px, transparent 1px 7px)',
          }}
        />

        {/* Clickable ghost zones for all 4 clips */}
        {clips.map((c, idx) => (
          <button
            key={c.at}
            type="button"
            onClick={() => setI(idx)}
            aria-label={`Select clip ${idx + 1}`}
            style={{ left: `${c.at}%`, width: `${c.w}%` }}
            className="absolute inset-y-1 z-10 cursor-pointer rounded-[6px] border border-white/10 bg-white/[0.04] transition-colors hover:border-brand-lift/60 hover:bg-brand-lift/10"
          />
        ))}

        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 rounded-[7px] border border-brand-lift bg-brand-lift/25"
          initial={false}
          animate={{ left: `${clip.at}%`, width: `${clip.w}%` }}
          transition={{ duration: reduce ? 0 : 0.48, ease: EASE }}
        />

        {(['at', 'end'] as const).map((edge) => (
          <motion.span
            key={edge}
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-px bg-white"
            initial={false}
            animate={{ left: `${edge === 'at' ? clip.at : clip.at + clip.w}%`, opacity: 0.9 }}
            transition={{ duration: reduce ? 0 : 0.48, ease: EASE }}
          />
        ))}
      </div>

      {/* Interactive Segment Selector Pills */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-mono-xs text-white/75">
        <div className="flex items-center gap-1">
          {clips.map((c, idx) => {
            const on = idx === i;
            return (
              <button
                key={c.len}
                type="button"
                onClick={() => setI(idx)}
                className={cn(
                  'cursor-pointer rounded-full px-2 py-0.5 tabular-nums transition-colors',
                  on
                    ? 'bg-brand-500 font-semibold text-white'
                    : 'bg-white/10 text-white/70 hover:bg-white/20',
                )}
              >
                0{siteNum.format(idx + 1)} · {c.len}
              </button>
            );
          })}
        </div>

        <span className="flex items-center gap-1.5 font-semibold tabular-nums text-brand-lift">
          <Icon name="sparkles" size={12} />
          {clip.score}
        </span>
      </div>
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
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReduce();

  useEffect(() => {
    if (paused) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setI((n) => (n + 1) % marks.length);
    }, 2600);
    return () => window.clearInterval(interval);
  }, [marks.length, paused]);

  const mark = marks[i % marks.length];
  const cap = mark ? captions[mark.key] : undefined;
  if (!mark || !cap) return null;

  return (
    <div
      className="w-full"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Interactive Platform Icon Switcher — 100% Flat Containerless Icons */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {marks.map((m, idx) => {
            const on = idx === i;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => setI(idx)}
                aria-label={m.label}
                aria-pressed={on}
                className={cn(
                  'cursor-pointer p-0.5 transition-transform duration-150',
                  on ? 'scale-110 opacity-100' : 'opacity-45 hover:scale-110 hover:opacity-85',
                )}
              >
                <FloatingBrandIcon mark={m} size={20} />
              </button>
            );
          })}
        </div>

        <span className="font-mono text-mono-xs font-bold text-ink-900">{mark.label}</span>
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
  const [i, setI] = useState(1);
  const [paused, setPaused] = useState(false);
  const [phase, setPhase] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (paused) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setI((n) => (n + 1) % calls.length);
    }, 3000);
    return () => window.clearInterval(interval);
  }, [calls.length, paused]);

  useEffect(() => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setPhase(0);
    const at = (ms: number, p: number) => timers.current.push(window.setTimeout(() => setPhase(p), ms));
    if (calls[i]?.gated) {
      at(420, 1);
      at(1250, 2);
    } else {
      at(460, 2);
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
    <div
      className="w-full"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Interactive Action Call Selector */}
      <div className="mb-2 flex flex-wrap items-center gap-1">
        {calls.map((c, idx) => {
          const on = idx === i;
          return (
            <button
              key={c.label}
              type="button"
              onClick={() => setI(idx)}
              className={cn(
                'cursor-pointer rounded-full border px-2 py-0.5 font-mono text-mono-xs transition-colors',
                on
                  ? 'border-ink-900 bg-ink-900 font-semibold text-white'
                  : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300',
              )}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="relative h-[52px] w-full overflow-hidden rounded-in border border-ink-150 bg-ink-50/70">
        <span aria-hidden className="pat-grid absolute inset-0 opacity-60" />

        {(['read', 'write'] as const).map((lane, n) => (
          <span
            key={lane}
            aria-hidden
            className="absolute inset-x-3 h-px bg-ink-200"
            style={{ top: n === 0 ? 17 : 36 }}
          />
        ))}

        <motion.span
          aria-hidden
          className="absolute w-[2px] rounded-full"
          style={{ top: 24, height: 22, insetInlineEnd: '38%' }}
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
          style={{ top: call.gated ? 32 : 13 }}
          initial={false}
          animate={{
            insetInlineEnd: through ? '84%' : call.gated && held ? '40%' : '4%',
            backgroundColor: call.gated ? '#D9542B' : '#1F5FA8',
          }}
          transition={{ duration: reduce ? 0 : 0.52, ease: EASE }}
        />

        <p className="absolute bottom-[3px] start-3 font-mono text-mono-xs text-ink-400">
          {isAr ? 'قراءة' : 'READ'}
        </p>
        <p className="absolute end-3 top-[3px] font-mono text-mono-xs text-ink-400">
          {isAr ? 'كتابة' : 'WRITE'}
        </p>
      </div>

      {/* Containerless Flat Icon Row + Interactive Gate Override */}
      <div className="mt-2 flex items-center gap-2 text-xs">
        <Icon
          name={call.gated ? 'shield' : 'eye'}
          size={15}
          className={cn(
            'shrink-0',
            call.gated ? 'text-brand-600' : 'text-info-ink',
          )}
        />
        <span className="min-w-0 truncate font-semibold text-ink-900">{call.label}</span>
        <button
          type="button"
          onClick={() => setPhase((p) => (p === 2 ? 1 : 2))}
          className={cn(
            'ms-auto shrink-0 cursor-pointer font-mono text-mono-xs font-semibold underline-offset-2 hover:underline',
            call.gated ? 'text-brand-600' : 'text-ink-500',
          )}
        >
          {call.gated
            ? held
              ? isAr
                ? 'اضغط للاعتماد ✓'
                : 'Click to Approve ✓'
              : isAr
                ? 'موافقة الحارس ✓'
                : 'Guard approved ✓'
            : isAr
              ? 'قراءة مفتوحة'
              : 'Read — open'}
        </button>
      </div>
    </div>
  );
}
