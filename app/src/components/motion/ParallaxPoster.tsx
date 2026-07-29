'use client';

import { motion, useMotionValue, useScroll, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useReduce } from '@/components/motion/reduce';

/**
 * Scroll-linked poster layer.
 *
 * The image moves at ~0.82× scroll speed and desaturates slightly as the panel
 * leaves — enough to read as depth, not enough to notice as an effect. The
 * *content* above it never moves, because parallaxing text is how a page starts
 * feeling seasick.
 *
 * Amplitude is intentionally small (28px over a full panel height). Big parallax
 * is the single most common tell of a template.
 *
 * Implementation note: this drives off raw `scrollY` and measures its own box in
 * an effect, rather than handing `useScroll` a `target` ref. A ref owned by a
 * parent component makes framer-motion warn that it is not hydrated yet, and
 * `target` against a statically-positioned scroll container makes it warn again
 * about offset accuracy. Measuring locally silences both and stays
 * element-relative, so the panel can sit anywhere on the page.
 */
export function ParallaxPoster({
  accent,
  className,
  scrimClass = 'scrim-hero',
  children,
  amplitude = 28,
}: {
  /** poster tint — stands in for the video thumbnail */
  accent: string;
  className?: string;
  scrimClass?: string;
  children?: ReactNode;
  amplitude?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const reduce = useReduce();
  const { scrollY } = useScroll();

  /** [just entering the viewport, fully left it] in document coordinates */
  const [range, setRange] = useState<[number, number]>([0, 1]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      const enter = top - window.innerHeight;
      const leave = top + rect.height;
      /* never let the range collapse — useTransform would divide by zero */
      setRange([enter, Math.max(enter + 1, leave)]);
    };

    measure();
    window.addEventListener('resize', measure);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);

    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  /* a frozen driver for reduced motion — same hook order, no movement */
  const still = useMotionValue(0);
  const progress = useTransform(scrollY, range, [0, 1], { clamp: true });
  const driver = reduce ? still : progress;

  const y = useTransform(driver, [0, 1], [-amplitude, amplitude]);
  const scale = useTransform(driver, [0, 0.5, 1], [1.06, 1.02, 1.06]);
  const saturation = useTransform(driver, [0, 0.45, 1], [0.9, 1.08, 0.86]);
  const filter = useTransform(saturation, (s) => `saturate(${s})`);

  return (
    <div ref={box} className={cn('absolute inset-0 -z-10 overflow-hidden', className)}>
      <motion.div
        aria-hidden
        className="absolute inset-x-0 -inset-y-8 grain"
        style={
          reduce
            ? { background: posterBackground(accent) }
            : { y, scale, filter, background: posterBackground(accent) }
        }
      />
      <div aria-hidden className={cn('absolute inset-0', scrimClass)} />
      {children}
    </div>
  );
}

/**
 * The stand-in for a real thumbnail: a two-stop wash from the video's accent
 * plus a soft off-centre highlight. Reads as a photograph's tonal range without
 * pretending to be a photograph.
 */
export function posterBackground(accent: string): string {
  return [
    `radial-gradient(120% 90% at 18% 8%, ${accent}66 0%, transparent 58%)`,
    `radial-gradient(90% 80% at 88% 96%, ${accent}33 0%, transparent 62%)`,
    `linear-gradient(152deg, #23222A 0%, #17171B 46%, #101014 100%)`,
  ].join(', ');
}
