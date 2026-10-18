'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import { useEffect, useState } from 'react';

import { getSiteContent, type Rotator as RotatorItem } from './content';
import { FramePreview } from './FramePreview';
import { GlassSlider } from './GlassSlider';
import { HeroCluster } from './PlatformMarks';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

export function SiteHero() {
  return (
    <section id="top" className="relative isolate overflow-hidden">
      <Backdrop />

      <div className="relative mx-auto max-w-shell px-4 lg:px-6">
        <CropMarks />
        <RevealBlock className="pt-[clamp(14px,2.5vw,32px)] text-center">
          <HeroCluster>
            <HeroWordmark />
          </HeroCluster>

          <Promise />
          <Capsule />
        </RevealBlock>

        <RevealBlock delay={0.1} className="mt-[clamp(18px,2.2vw,28px)] text-center">
          <div className="mx-auto w-full max-w-[1060px]">
            <GlassSlider />
          </div>
        </RevealBlock>

        <RevealBlock delay={0.18} className="mt-[clamp(18px,2.2vw,28px)] pb-[clamp(24px,3vw,44px)]">
          <div className="mx-auto w-full max-w-[1080px]">
            <FramePreview />
          </div>
        </RevealBlock>
      </div>
    </section>
  );
}

/**
 * The centerpiece inside `HeroCluster`: the official UwUMat9 Master Logo
 * levitating at the center of the orbital field surrounded by the 5 free-floating
 * animated-gradient brand icons.
 */
function HeroWordmark() {
  const reduce = useReduce();

  return (
    <div className="relative flex items-center justify-center p-2">
      {/* Subtle counter-rotating geometric ring around the central logo */}
      <motion.span
        aria-hidden
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: 36, repeat: Infinity, ease: 'linear' }}
        className="pointer-events-none absolute h-[172px] w-[172px] rounded-full border border-dashed border-brand-500/25"
      />

      {/* Floating 4-point starlight accent */}
      <motion.svg
        viewBox="0 0 24 24"
        width={18}
        height={18}
        aria-hidden
        animate={
          reduce
            ? undefined
            : {
                y: [0, -6, 0],
                scale: [0.85, 1.2, 0.85],
                opacity: [0.55, 1, 0.55],
              }
        }
        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute -end-2 top-2 text-brand-500"
      >
        <path
          fill="currentColor"
          d="M12 1.5C13.1 7.6 16.4 10.9 22.5 12C16.4 13.1 13.1 16.4 12 22.5C10.9 16.4 7.6 13.1 1.5 12C7.6 10.9 10.9 7.6 12 1.5Z"
        />
      </motion.svg>

      <motion.div
        animate={
          reduce
            ? undefined
            : {
                y: [0, -8, 0],
                rotateZ: [0, 1.5, -1.5, 0],
                scale: [1, 1.03, 1],
              }
        }
        transition={{
          y: { duration: 5.4, repeat: Infinity, ease: 'easeInOut' },
          rotateZ: { duration: 7.2, repeat: Infinity, ease: 'easeInOut' },
          scale: { duration: 5.4, repeat: Infinity, ease: 'easeInOut' },
        }}
        className="relative flex items-center justify-center"
      >
        <Image
          src="/brand/logo.png"
          alt="UwUMat9"
          width={136}
          height={136}
          priority
          draggable={false}
          className="select-none object-contain"
          style={{
            filter:
              'drop-shadow(0 16px 28px rgba(224, 79, 38, 0.26)) drop-shadow(0 4px 10px rgba(18, 17, 21, 0.12))',
          }}
        />
      </motion.div>
    </div>
  );
}

function Promise() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const { HERO, HEADLINE_ROTATE } = getSiteContent(locale);

  return (
    <div className="mx-auto mt-1 max-w-[60ch]">
      <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white/90 px-3 py-1 shadow-hair backdrop-blur-md">
        <span className="h-1.5 w-1.5 rounded-full bg-brand-500 animate-pulse" />
        <span className="eyebrow-latin font-mono text-mono-xs font-semibold text-ink-700">
          {isAr
            ? 'محرك سمسار للأتمتة المستقلة · الإصدار 2.4'
            : 'SAMSAR AUTONOMOUS BROKER · v2.4 ARCHITECTURE'}
        </span>
      </div>

      <h1 className="flex flex-col items-center justify-center gap-1.5 text-balance text-site-title font-bold text-ink-900">
        <span className="bidi-isolate">{HERO.title}</span>
        <Rotator />
        <span className="sr-only">{HEADLINE_ROTATE.map((r) => r.label).join(', ')}</span>
      </h1>

      <p className="mx-auto mt-3.5 max-w-[54ch] text-balance text-site-lede leading-relaxed text-ink-600">
        {HERO.description}
      </p>
    </div>
  );
}

function resolveGradient(item: RotatorItem): string {
  if ('gradient' in item) return item.gradient;
  if ('color' in item) return `linear-gradient(90deg, ${item.color} 0%, #D9542B 100%)`;
  return 'linear-gradient(90deg, #D9542B 0%, #FF8A5C 50%, #833AB4 100%)';
}

function Rotator() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const { HEADLINE_ROTATE } = getSiteContent(locale);
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % HEADLINE_ROTATE.length), 2800);
    return () => window.clearInterval(id);
  }, [reduce, HEADLINE_ROTATE.length]);

  const item = HEADLINE_ROTATE[i % HEADLINE_ROTATE.length];
  if (!item) return null;

  const grad = resolveGradient(item);

  return (
    <span aria-hidden className="relative inline-grid place-items-center">
      {/* Invisible sizer so layout width/height stays rock-solid with zero CLS */}
      {HEADLINE_ROTATE.map((r) => (
        <span
          key={r.label}
          className="invisible col-start-1 row-start-1 whitespace-nowrap px-5 py-1"
        >
          {r.label}
        </span>
      ))}

      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={item.label}
          initial={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, y: 20, scale: 0.94, filter: 'blur(8px)' }
          }
          animate={
            reduce
              ? { opacity: 1 }
              : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }
          }
          exit={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, y: -18, scale: 0.95, filter: 'blur(8px)' }
          }
          transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
          className="relative col-start-1 row-start-1 inline-flex items-center gap-2.5 whitespace-nowrap rounded-full border border-ink-200/80 bg-white/85 px-5 py-1 shadow-card backdrop-blur-md"
        >
          {/* Soft ambient glow behind the kinetic concept */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 rounded-full opacity-25 blur-md"
            style={{ background: grad }}
          />

          {/* Animated 4-point spark indicator */}
          <motion.svg
            viewBox="0 0 24 24"
            width={18}
            height={18}
            aria-hidden
            animate={reduce ? undefined : { rotate: [0, 90, 180], scale: [0.9, 1.15, 0.9] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            className="shrink-0 text-brand-500"
          >
            <path
              fill="currentColor"
              d="M12 1.5C13.1 7.6 16.4 10.9 22.5 12C16.4 13.1 13.1 16.4 12 22.5C10.9 16.4 7.6 13.1 1.5 12C7.6 10.9 10.9 7.6 12 1.5Z"
            />
          </motion.svg>

          <span
            style={{
              backgroundImage: grad,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
            className="pb-[0.04em]"
          >
            {item.label}
          </span>
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <span className="site-dots mask-fade-b absolute inset-0" />

      <span className="site-aurora-cool absolute start-0 top-0 h-[66%] w-[72%]" />
      <span className="site-aurora-warm absolute bottom-0 end-0 h-[56%] w-[70%]" />

      <span className="hero-pool absolute inset-0" />
      <span className="hero-vignette absolute inset-0" />

      <span className="sec-grain absolute inset-0" />

      <span className="site-horizon absolute inset-x-0 bottom-0 h-[54%]" />
    </div>
  );
}

function CropMarks() {
  const CORNERS = [
    'top-0 start-0 border-l-2 border-t-2 rtl:border-l-0 rtl:border-r-2',
    'top-0 end-0 border-r-2 border-t-2 rtl:border-l-2 rtl:border-r-0',
    'bottom-0 start-0 border-b-2 border-l-2 rtl:border-l-0 rtl:border-r-2',
    'bottom-0 end-0 border-b-2 border-r-2 rtl:border-l-2 rtl:border-r-0',
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block">
      {CORNERS.map((where) => (
        <span key={where} className={cn('hero-mark absolute h-[14px] w-[14px]', where)} />
      ))}
    </div>
  );
}

function Capsule() {
  const [value, setValue] = useState('');
  const reduce = useReduce();
  const { locale, dir } = usePrefs();
  const { HERO } = getSiteContent(locale);
  const sweep = dir === 'rtl' ? ['110%', '-220%'] : ['-110%', '220%'];

  return (
    <form
      action="https://dashboard.uwumat9.com/signup"
      method="get"
      className="mx-auto mt-5 w-full max-w-[820px]"
    >
      <div className="relative flex h-[48px] items-center gap-3 overflow-hidden rounded-card border border-ink-200 bg-white pe-2 ps-4 shadow-card transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 sm:h-[52px] sm:ps-5">
        {reduce ? null : (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-0 w-1/2"
            style={{
              background:
                'linear-gradient(100deg, transparent 0%, rgba(224,79,38,0.09) 46%, rgba(255,132,84,0.07) 58%, transparent 100%)',
            }}
            animate={{ x: sweep }}
            transition={{ duration: 5.2, ease: EASE, repeat: Infinity, repeatDelay: 2.4 }}
          />
        )}

        <Icon name="sparkles" size={16} className="relative shrink-0 text-brand-500" />

        <input
          name="intent"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={HERO.placeholder}
          aria-label={HERO.placeholder}
          className="relative min-w-0 flex-1 border-0 bg-transparent text-start text-body text-ink-900 outline-none placeholder:text-ink-500 sm:text-sub"
        />

        <Button
          type="submit"
          variant="solid"
          className="relative shrink-0 !h-[36px] !rounded-in px-5 sm:!h-[38px]"
        >
          {HERO.cta}
        </Button>
      </div>
    </form>
  );
}

