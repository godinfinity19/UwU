'use client';

import { AnimatePresence, motion, useAnimationFrame, useInView, useMotionValue } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { getSiteContent, type Slide } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { emitMascotEvent } from '@/components/uwu/useMascot';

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
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [pingState, setPingState] = useState<'idle' | 'running' | 'done'>('idle');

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

  const selectedSlide = SLIDES[selectedIndex % SLIDES.length] ?? SLIDES[0]!;

  const handleSelectSlide = (idx: number) => {
    const cleanIdx = ((idx % n) + n) % n;
    setSelectedIndex(cleanIdx);
    setPingState('running');
    window.setTimeout(() => setPingState('done'), 550);
  };

  return (
    <div
      ref={shell}
      className="relative"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      <div className="relative">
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
                  active={i === selectedIndex || copy * n + i === focus}
                  selected={i === selectedIndex}
                  echo={copy === 1}
                  onSelect={() => handleSelectSlide(i)}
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
            handleSelectSlide(selectedIndex - 1);
          }}
        />
        <Arrow
          side="end"
          name={fwd}
          label={isAr ? 'التالي' : 'Next'}
          onClick={() => {
            pending.current += STEP;
            handleSelectSlide(selectedIndex + 1);
          }}
        />
      </div>

      {/* Interactive Scenario HUD Bar Synced with Selected Slide */}
      <div className="mx-auto mt-2.5 flex max-w-[960px] flex-wrap items-center justify-between gap-3 rounded-card border border-ink-200 bg-white/95 px-4 py-2.5 text-start shadow-hair backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          {/* Interactive Slide Selector Dots */}
          <div className="flex items-center gap-1.5">
            {SLIDES.map((s, idx) => {
              const on = idx === selectedIndex;
              return (
                <button
                  key={s.scene}
                  type="button"
                  onClick={() => handleSelectSlide(idx)}
                  aria-label={s.title}
                  className="grid h-5 place-items-center px-0.5"
                >
                  <span
                    className="block h-2 rounded-full transition-all duration-200"
                    style={{
                      width: on ? 18 : 6,
                      backgroundColor: on ? s.accent : '#DCDAD5',
                    }}
                  />
                </button>
              );
            })}
          </div>

          <span className="h-3.5 w-px bg-ink-200" />

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={selectedSlide.scene}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE }}
              className="flex min-w-0 flex-wrap items-center gap-2"
            >
              <span
                className="rounded-full px-2 py-0.5 font-mono text-mono-xs font-semibold text-white"
                style={{ backgroundColor: selectedSlide.accent }}
              >
                {selectedSlide.badge}
              </span>
              <span className="truncate text-xs font-bold text-ink-900">
                {selectedSlide.title}
              </span>
              <span className="hidden truncate text-xs text-ink-500 md:inline">
                — {selectedSlide.subtitle}
              </span>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPingState('running');
              window.setTimeout(() => setPingState('done'), 450);
              emitMascotEvent({
                state: 'project_success',
                title: selectedSlide.title,
                message: isAr
                  ? `${selectedSlide.subtitle} · (${selectedSlide.metric})`
                  : `${selectedSlide.subtitle} · (${selectedSlide.metric})`,
                durationMs: 3600,
              });
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-ink-200 bg-ink-50 px-3 py-1 font-mono text-mono-xs font-semibold text-ink-800 transition-colors hover:border-ink-900 hover:bg-ink-900 hover:text-white"
          >
            <Icon name="bolt" size={11} className="text-brand-600" />
            <span>
              {pingState === 'running'
                ? isAr
                  ? 'جاري الاختبار...'
                  : 'Testing Node...'
                : pingState === 'done'
                  ? isAr
                    ? `نشط · ${selectedSlide.metric}`
                    : `Verified · ${selectedSlide.metric}`
                  : isAr
                    ? 'اختبار المحور'
                    : 'Test Module'}
            </span>
          </button>

          <Link
            href={selectedSlide.href}
            className="inline-flex items-center gap-1 rounded-full bg-ink-900 px-3 py-1 font-mono text-mono-xs font-semibold text-white transition-colors hover:bg-brand-600"
          >
            <span>{isAr ? 'استعراض' : 'Inspect'}</span>
            <Icon name="chevron-left" size={11} className="ltr:rotate-180" />
          </Link>
        </div>
      </div>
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
  selected,
  echo = false,
  onSelect,
}: {
  slide: Slide;
  active: boolean;
  selected: boolean;
  echo?: boolean;
  onSelect: () => void;
}) {
  const hide = echo ? { 'aria-hidden': true } : {};

  return (
    <button
      type="button"
      onClick={onSelect}
      tabIndex={echo ? -1 : undefined}
      {...hide}
      style={{
        width: CARD_W,
        height: CARD_H,
        backgroundColor: '#0E0D10',
        borderColor: selected ? slide.accent : undefined,
      }}
      className={cn(
        'group/slide on-ink relative flex shrink-0 cursor-pointer flex-col justify-between overflow-hidden rounded-card border border-white/[0.12] p-3.5 text-start shadow-card transition-[transform,box-shadow,border-color] duration-420 ease-brand hover:z-10 hover:-translate-y-1 hover:scale-[1.035] hover:border-white/30 hover:shadow-lift',
        active && 'z-10 scale-[1.02] border-white/25 shadow-lift',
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
      <div className="relative z-10 flex w-full items-center justify-between gap-2">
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
      <div className="relative z-10 mt-auto flex w-full items-end justify-between gap-2.5 pt-4">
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
          <Icon name="bolt" size={11} />
        </span>
      </div>
    </button>
  );
}
