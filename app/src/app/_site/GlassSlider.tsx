'use client';

import { motion, useAnimationFrame, useInView, useMotionValue } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { getSiteContent, type Slide } from './content';
import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

const CARD_W = 296;
const CARD_H = 162;
const GAP = 16;
const PORT_PAD = 12;
const ARROW = 38;
const SPEED = 24;
const STEP = CARD_W + GAP;

export function GlassSlider() {
  const { locale, dir } = usePrefs();
  const { SLIDES } = getSiteContent(locale);
  const isAr = locale === 'ar';
  const reduce = useReduce();

  const shell = useRef<HTMLDivElement>(null);
  const port = useRef<HTMLDivElement>(null);
  const inView = useInView(shell, { amount: 0.25 });
  const [held, setHeld] = useState(false);

  const n = SLIDES.length;
  const loop = n * STEP;

  const [portW, setPortW] = useState(0);
  useEffect(() => {
    const el = port.current;
    if (!el) return;
    setPortW(el.clientWidth);
    const ro = new ResizeObserver(() => setPortW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const offset = useRef(0);
  const pending = useRef(0);
  const x = useMotionValue(0);
  const sign = dir === 'rtl' ? 1 : -1;

  const focusRef = useRef(1);
  const [focus, setFocus] = useState(1);

  useAnimationFrame((_, delta) => {
    if (reduce) return;

    const dt = Math.min(delta, 48) / 1000;
    if (!held && inView) offset.current += SPEED * dt;

    const take = pending.current * 0.12;
    offset.current += take;
    pending.current -= take;

    offset.current = ((offset.current % loop) + loop) % loop;
    x.set(sign * offset.current);

    if (portW > 0) {
      const raw = Math.round((offset.current + portW / 2 - CARD_W / 2) / STEP);
      const next = ((raw % (n * 2)) + n * 2) % (n * 2);
      if (next !== focusRef.current) {
        focusRef.current = next;
        setFocus(next);
      }
    }
  });

  const back = dir === 'rtl' ? ('chevron-right' as const) : ('chevron-left' as const);
  const fwd = dir === 'rtl' ? ('chevron-left' as const) : ('chevron-right' as const);

  return (
    <div
      ref={shell}
      className="relative"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      <div
        ref={port}
        style={{ height: CARD_H + PORT_PAD * 2 }}
        className="mask-fade-x overflow-hidden"
      >
        <motion.div className="flex h-full w-max items-center gap-4" style={{ x }}>
          {[0, 1].map((copy) =>
            SLIDES.map((slide, i) => (
              <SlideCard
                key={`${copy}-${i}`}
                slide={slide}
                active={copy * n + i === focus}
                echo={copy === 1}
              />
            )),
          )}
        </motion.div>
      </div>

      <Arrow
        side="start"
        name={back}
        label={isAr ? 'السابق' : 'Previous'}
        onClick={() => {
          pending.current -= STEP;
        }}
      />
      <Arrow
        side="end"
        name={fwd}
        label={isAr ? 'التالي' : 'Next'}
        onClick={() => {
          pending.current += STEP;
        }}
      />
    </div>
  );
}

function Arrow({
  side,
  name,
  label,
  onClick,
}: {
  side: 'start' | 'end';
  name: 'chevron-left' | 'chevron-right';
  label: string;
  onClick: () => void;
}) {
  return (
    <span
      className={cn(
        'pointer-events-none absolute inset-y-0 z-20 flex items-center',
        side === 'start' ? 'start-0' : 'end-0',
      )}
    >
      <IconButton
        name={name}
        label={label}
        size={ARROW}
        onClick={onClick}
        className="pointer-events-auto !rounded-full border-ink-200 bg-white/95 shadow-card backdrop-blur-md transition-transform hover:scale-105"
      />
    </span>
  );
}

function SlideCard({
  slide,
  active,
  echo = false,
}: {
  slide: Slide;
  active: boolean;
  echo?: boolean;
}) {
  const hide = echo ? { 'aria-hidden': true } : {};

  return (
    <Link
      href={slide.href}
      tabIndex={echo ? -1 : undefined}
      {...hide}
      style={{
        width: CARD_W,
        height: CARD_H,
        backgroundColor: '#0E0D10',
      }}
      className={cn(
        'group/slide on-ink relative flex shrink-0 flex-col justify-between overflow-hidden rounded-card border border-white/[0.12] p-3.5 text-start shadow-card transition-[transform,box-shadow,border-color] duration-420 ease-brand hover:z-10 hover:-translate-y-1 hover:scale-[1.035] hover:border-white/25 hover:shadow-lift',
        active && 'z-10 scale-[1.02] border-white/20 shadow-lift',
      )}
    >
      {/* 1 · Full-Bleed Cinema-Grade 3D Render */}
      <Image
        src={slide.src}
        alt=""
        fill
        sizes="296px"
        draggable={false}
        aria-hidden
        className="select-none object-cover transition-transform duration-620 ease-brand group-hover/slide:scale-[1.08]"
      />

      {/* 2 · Pure Obsidian Scrim (no white fade) for crystal-clear typography contrast */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(14,13,16,0.42) 0%, rgba(14,13,16,0.12) 38%, rgba(14,13,16,0.84) 72%, rgba(14,13,16,0.97) 100%)',
        }}
      />

      {/* 3 · Top Colored Specular Rim Line */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-4 top-0 h-[2px]"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${slide.accent} 50%, transparent 100%)`,
        }}
      />

      {/* 4 · Top Row: Glassmorphic Category Badge + Telemetry Chip */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-ink-900/80 px-2.5 py-0.5 font-mono text-mono-xs font-semibold tracking-wider text-white backdrop-blur-md">
          <span
            aria-hidden
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: slide.accent,
              boxShadow: `0 0 8px ${slide.accent}`,
            }}
          />
          {slide.badge}
        </span>

        <span className="ltr-num rounded-full border border-white/15 bg-ink-900/75 px-2.5 py-0.5 font-mono text-mono-xs font-semibold text-white/90 backdrop-blur-md">
          {slide.metric}
        </span>
      </div>

      {/* 5 · Bottom Row: Editorial Title, Subtitle & Interactive Action Button */}
      <div className="relative z-10 mt-auto flex items-end justify-between gap-2.5 pt-4">
        <div className="min-w-0">
          <h3 className="truncate text-body font-bold tracking-tight text-white">
            {slide.title}
          </h3>
          <p className="mt-0.5 truncate text-xs text-white/75">{slide.subtitle}</p>
        </div>

        <span
          className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/20 bg-ink-900/85 text-white backdrop-blur-md transition-transform duration-240 ease-brand group-hover/slide:scale-110"
          style={{ color: slide.accent }}
        >
          <Icon name="chevron-left" size={12} className="ltr:rotate-180" />
        </span>
      </div>
    </Link>
  );
}


