'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

import { PLATFORM_MARKS, siteNum, type PlatformMark } from './content';
import { PlatformTile } from './PlatformMarks';
import { cn } from '@/lib/cn';
import { DUR, EASE } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * The three feature cards that used to describe themselves in a sentence, now
 * demonstrating themselves instead.
 *
 * ── the rule these all follow ───────────────────────────────────────────────
 * **The state advances whether or not motion is allowed; only the travel between
 * states is motion.** This is the same bug I shipped twice already in this codebase —
 * `if (reduce) return` on the interval — and it fails identically every time: the
 * widget freezes on its first state, every state after the first becomes unreachable,
 * and the visitor concludes the feature is broken rather than that their OS setting is
 * on. Which state a demo is showing is *information*. What the preference is about is
 * whether it slides to get there.
 *
 * ── one clock, not three ────────────────────────────────────────────────────
 * All three take their index from `useStep`, which is a single shared hook shape
 * rather than three hand-rolled intervals — and each is seeded with a different
 * phase, so three cards in one viewport do not tick in unison. Three widgets stepping
 * together reads as a page-wide refresh; the same three offset reads as three things
 * working.
 *
 * ── and they stop when they are not on screen ───────────────────────────────
 * `document.visibilityState` is checked at the tick, for the same reason the mechanics
 * section checks it: `setInterval` keeps firing in a background tab while
 * `requestAnimationFrame` does not, so a hidden tab would queue up state changes whose
 * motion never runs.
 */

/** the shared clock: one interval, phase-shifted, paused when the tab is hidden */
function useStep(length: number, ms: number, phase = 0) {
  const [i, setI] = useState(0);

  useEffect(() => {
    /* the phase is a one-shot offset before the repeating timer starts, so the three
       cards are permanently out of step rather than merely starting apart */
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

/* ══ 1 · القص — the clip strip ════════════════════════════════════════════ */

/**
 * The card claims two things: that a clip ends on a complete sentence, and that you
 * can see where in the original it came from. So the demo is the original — a bar of
 * the whole session — with a window that steps to the next clip.
 *
 * The segment widths are uneven **on purpose**, and that is the entire argument the
 * card is making in prose. Four equal windows would say "it cuts every 90 seconds",
 * which is the thing the product is claiming *not* to do. Uneven windows say the
 * boundary came from the content.
 *
 * `x`/`width` are percentages of the strip, so nothing here needs a measurement.
 */
const CLIPS = [
  { at: 4, w: 17, len: '٠:٤٨' },
  { at: 27, w: 24, len: '١:١٢' },
  { at: 56, w: 13, len: '٠:٣٦' },
  { at: 74, w: 21, len: '١:٠٤' },
];

export function ClipStrip() {
  const reduce = useReduce();
  const i = useStep(CLIPS.length, 2600, 0);
  const clip = CLIPS[i] ?? CLIPS[0];
  if (!clip) return null;

  return (
    <div className="w-full">
      {/* the strip: the whole session. The ticks are a waveform stand-in — evenly
          spaced, because the *source* is uniform and only the cuts are not. */}
      <div className="relative h-[46px] w-full overflow-hidden rounded-in border border-white/15 bg-white/[0.06]">
        <span
          aria-hidden
          className="absolute inset-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,255,255,0.16) 0 1px, transparent 1px 7px)',
          }}
        />

        {/* the window. `left`/`width` in percent rather than `x`/`scaleX`: a scaled
            box would scale its 1px border and its label with it. */}
        <motion.span
          aria-hidden
          className="absolute inset-y-0 rounded-[7px] border border-brand-lift bg-brand-lift/20"
          initial={false}
          animate={{ left: `${clip.at}%`, width: `${clip.w}%` }}
          transition={{ duration: reduce ? 0 : 0.62, ease: EASE }}
        />

        {/* the two cut marks, which is where the claim actually lives — they land on
            the window's edges and are brighter than the waveform behind them */}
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

      <p className="mt-2 flex items-center justify-between font-mono text-mono-lg text-white/70">
        {/* `siteNum`, because the durations beside it are Arabic-Indic and `{i + 1}`
            would have rendered a Latin digit — my own demo, internally inconsistent.
            `tabular-nums` on both: the numbers change and a proportional font would
            shuffle the whole row sideways every 2.6s. */}
        <span className="tabular-nums">
          مقطع {siteNum.format(i + 1)} من {siteNum.format(CLIPS.length)}
        </span>
        <span className="flex items-center gap-[5px] tabular-nums">
          <Icon name="clock" size={12} />
          {clip.len}
        </span>
      </p>
    </div>
  );
}

/* ══ 2 · الكابشن — the same clip, five captions ═══════════════════════════ */

/**
 * The card claims a caption per platform, built from what was said rather than from a
 * template. A paragraph cannot show that. Five captions for the same clip can — so the
 * demo cycles the platform and swaps the caption with it, and the *shape* of each
 * caption is the point: YouTube gets a short title, TikTok gets hashtags inline,
 * Snapchat gets almost nothing.
 *
 * ⚠️ These strings are illustrative of the **format** each platform needs, in the same
 * way `SOURCE_COPY` is. They are not sampled from the studio's output. Check them
 * against what it emits before publishing.
 */
const CAPTIONS: Record<PlatformMark['key'], { text: string; tags: string[] }> = {
  youtube: { text: 'كيف تقصّ ساعة إلى خمسة مقاطع', tags: [] },
  facebook: { text: 'الجزء الذي لا يتحدّث عنه أحد في البداية.', tags: ['#ريلز'] },
  instagram: { text: 'خمس دقائق تُحدث الفارق.', tags: ['#محتوى', '#ريلز'] },
  tiktok: { text: 'الحقيقة في العشر ثوانٍ الأخيرة', tags: ['#لك', '#محتوى', '#نصائح'] },
  snapchat: { text: 'انظر إلى النهاية.', tags: [] },
};

export function CaptionSwap() {
  const i = useStep(PLATFORM_MARKS.length, 2400, 800);
  const mark = PLATFORM_MARKS[i % PLATFORM_MARKS.length];
  const cap = mark ? CAPTIONS[mark.key] : undefined;
  const reduce = useReduce();
  if (!mark || !cap) return null;

  return (
    <div className="w-full">
      <div className="flex items-center gap-2">
        <PlatformTile mark={mark} size={20} />
        <span className="text-xs font-medium text-ink-900">{mark.label}</span>
        {/* the dots are the same affordance as §1's, minus the buttons: this card has
            no controls, so they are decoration and are marked as such */}
        <span aria-hidden className="ms-auto flex items-center gap-[4px]">
          {PLATFORM_MARKS.map((m, n) => (
            <motion.span
              key={m.key}
              className="block h-[3px] rounded-full"
              initial={false}
              animate={{
                width: n === i ? 13 : 4,
                backgroundColor: n === i ? '#18171A' : 'rgba(24,23,26,0.22)',
              }}
              transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
            />
          ))}
        </span>
      </div>

      {/*
        The height is **reserved**, and for the reason §1's copy block is: these
        captions are 10 to 30 characters and the tag row is 0 to 3 chips, so the block
        would grow and shrink by a line every 2.4 seconds and take the card's whole
        bottom half with it. The card sits in a grid row with a neighbour, so that
        twitch would move the neighbour too.
      */}
      <div className="mt-2 min-h-[64px] rounded-in border border-ink-150 bg-white p-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mark.key}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -5 }}
            transition={{ duration: DUR.swap, ease: EASE }}
          >
            <p className="text-body leading-relaxed text-ink-900">{cap.text}</p>
            {cap.tags.length ? (
              <p className="mt-2 flex flex-wrap gap-[5px]">
                {cap.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-brand-50 px-2 py-[1px] font-mono text-mono text-brand-600"
                  >
                    {tag}
                  </span>
                ))}
              </p>
            ) : (
              /* an empty tag row is a claim too — YouTube and Snapchat genuinely do
                 not want hashtags, and showing the absence is showing the feature */
              <p className="mt-2 font-mono text-mono text-ink-400">لا وسوم — ليس موضعها</p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ══ 3 · المساعد — the gate ══════════════════════════════════════════════ */

/**
 * The hardest of the three to show, because the claim is about *architecture*: read
 * tools are open, write tools pass the same guard the buttons pass. So the demo is two
 * lanes and one gate — a request walks the lane, and only the write lane stops.
 *
 * The stop is the whole point, so it is not subtle: the write request holds at the
 * gate, the gate resolves, and only then does it continue. A demo where both lanes
 * flow identically would illustrate the opposite of the sentence above it.
 */
const CALLS = [
  { lane: 'read', label: 'اقرا التحليلات', gated: false },
  { lane: 'write', label: 'انشر على تيك توك', gated: true },
  { lane: 'read', label: 'هات المقاطع', gated: false },
  { lane: 'write', label: 'اجدول بوست', gated: true },
] as const;

export function AssistantGate() {
  const reduce = useReduce();
  const i = useStep(CALLS.length, 2800, 1600);
  /* the phase within one call: 0 approaching, 1 at the gate, 2 through. A gated call
     visits all three; an ungated one skips the hold, which is the difference the card
     is describing. */
  const [phase, setPhase] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setPhase(0);
    const at = (ms: number, p: number) => timers.current.push(window.setTimeout(() => setPhase(p), ms));
    if (CALLS[i]?.gated) {
      at(520, 1);
      at(1340, 2);
    } else {
      at(560, 2);
    }
    return () => {
      timers.current.forEach(window.clearTimeout);
      timers.current = [];
    };
  }, [i]);

  /* the early return lives *after* every hook — a `return null` above `useEffect`
     changes the hook count between renders, which React treats as a different
     component and ESLint's rules-of-hooks rejects outright */
  const call = CALLS[i] ?? CALLS[0];
  if (!call) return null;

  const held = phase === 1;
  const through = phase === 2;

  return (
    <div className="w-full">
      <div className="relative h-[68px] w-full overflow-hidden rounded-in border border-ink-150 bg-white">
        <span aria-hidden className="pat-grid absolute inset-0 opacity-70" />

        {/* the two lanes, and the gate across the write one only */}
        {(['read', 'write'] as const).map((lane, n) => (
          <span
            key={lane}
            aria-hidden
            className="absolute inset-x-3 h-px bg-ink-150"
            style={{ top: n === 0 ? 22 : 46 }}
          />
        ))}

        {/* the gate: a hairline the write lane has to cross. It brightens while a
            request is held against it, which is the one moment the card exists to
            show. Colour only, so it survives reduced motion. */}
        <motion.span
          aria-hidden
          className="absolute w-[2px] rounded-full"
          style={{ top: 34, height: 26, insetInlineEnd: '38%' }}
          initial={false}
          animate={{
            backgroundColor: held ? '#D9542B' : 'rgba(24,23,26,0.22)',
            scaleY: held && !reduce ? 1.18 : 1,
          }}
          transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
        />

        {/* the request itself. `insetInlineEnd` in percent, so the travel mirrors with
            the reading direction without a sign anywhere — it starts at the inline
            start and ends at the inline end, in both languages. */}
        <motion.span
          aria-hidden
          className="absolute block h-[9px] w-[9px] rounded-full"
          style={{ top: call.gated ? 42 : 18 }}
          initial={false}
          animate={{
            insetInlineEnd: through ? '84%' : call.gated && held ? '40%' : '4%',
            backgroundColor: call.gated ? '#D9542B' : '#1F5FA8',
          }}
          transition={{ duration: reduce ? 0 : 0.58, ease: EASE }}
        />

        <p className="absolute bottom-[5px] start-3 font-mono text-mono text-ink-400">اقرا</p>
        <p className="absolute end-3 top-[5px] font-mono text-mono text-ink-400">اكتب</p>
      </div>

      <p className="mt-2 flex items-center gap-2 text-xs">
        <span
          className={cn(
            'grid h-[16px] w-[16px] shrink-0 place-items-center rounded-full',
            call.gated ? 'bg-brand-50 text-brand-600' : 'bg-info-wash text-info-ink',
          )}
        >
          <Icon name={call.gated ? 'shield' : 'eye'} size={10} />
        </span>
        <span className="min-w-0 truncate text-ink-900">{call.label}</span>
        <span
          className={cn(
            'ms-auto shrink-0 font-mono text-mono',
            call.gated ? 'text-brand-600' : 'text-ink-400',
          )}
        >
          {call.gated ? 'عدّى الحارس' : 'قراءة — مفتوح'}
        </span>
      </p>
    </div>
  );
}
