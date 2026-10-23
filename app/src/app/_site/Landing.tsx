'use client';

import { motion } from 'framer-motion';
import { useState } from 'react';

import { getSiteContent } from './content';
import { Environments } from './Environments';
import { Features } from './Features';
import { Mechanics } from './Mechanics';
import { SiteFooter } from './SiteFooter';
import { SiteHero } from './SiteHero';
import { SiteNav } from './SiteNav';
import { Steps } from './Steps';
import { cn } from '@/lib/cn';
import { EASE, revealWord, revealWordFlat } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { CountUp } from '@/components/motion/CountUp';
import { useReduce } from '@/components/motion/reduce';
import { RevealBlock, RevealGroup, RevealItem, useReveal } from '@/components/motion/Reveal';
import { Spotlight } from '@/components/motion/Spotlight';
import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Tag } from '@/components/ui/Pill';
import { emitMascotEvent } from '@/components/uwu/useMascot';
import './legacy-site.css';

/**
 * The public site, built out of the product's own components.
 *
 * This file imports `Card`, `Button`, `Icon`, `Reveal`, `CountUp`,
 * `ParallaxPoster` and `Pill` from `components/` and reads its colours from the
 * same Tailwind tokens the dashboard does. Nothing is re-implemented and no value
 * is written by hand — which is the only way "the site looks like the app" stays
 * true after the next change to either. If the dashboard's card radius moves, this
 * page moves with it.
 *
 * A client component because it passes formatter functions to `CountUp`, which a
 * server component cannot do. `app/page.tsx` stays a server component so it can
 * still export metadata.
 *
 * Section order is an argument, not a menu:
 *   promise → mechanism → what is true → what it does → how you use it →
 *   what it costs → what you are still worried about → the ask
 *
 * The mascot appears on the three **ink** sections only. On paper she would be a
 * pink character on cream competing with a persimmon accent; on ink she is lit,
 * and the dark panels are where the product already puts its own hero. Three
 * appearances, three different poses, and never on a white card.
 */

/* ── section scaffolding ───────────────────────────────────────────────────
   `--sec` style rhythm without a token: the product's spacing scale stops at
   56px because a dashboard never needs more. A marketing page does, so the
   section padding is the one place this file uses a bracket value — and it uses
   exactly one, reused everywhere, rather than a different number per section. */

/**
 * The thread — the page's connective tissue, and the reason it is *this* and not a
 * pattern is that §1 already spends its entire composition on ropes running into a
 * junction. The page's own ornament should be something the page already says, one
 * scale up: a single hairline down the inline-start gutter, with a node where each
 * section is tied to it.
 *
 * It lives inside `Section` rather than in one page-level overlay, and that is a
 * correctness decision, not tidiness. A single absolute rail spanning `<main>` would
 * need the document's height, which means measuring — and then re-measuring on every
 * font load, image load, breakpoint change and accordion open. Per-section segments
 * are laid out by the document itself and are always exactly as long as the thing
 * they run beside.
 *
 * The **static hairline is always painted**. Only the accent that draws down it is
 * motion, so under `prefers-reduced-motion` the thread is fully present and simply
 * does not animate — which matters, because a page-wide ornament that only exists
 * for people who allow animation is a page-wide ornament half the audience never
 * sees.
 *
 * `lg` only. Below that the gutter is 16px of padding and a rail in it would be
 * touching the text.
 */
function SectionThread({ on }: { on: boolean }) {
  const reduce = useReduce();
  const { ref, shown } = useReveal<HTMLSpanElement>();

  return (
    <span
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-y-0 start-[10px] hidden w-px lg:block"
    >
      {/* the rail: always there, faded at both ends so it reads as continuous rather
          than as a border announcing where the section stops */}
      <span className="thread-rail absolute inset-0 block" />

      {/* the accent drawing down it. `origin-top`, and `scaleY` rather than `height`,
          so it is a compositor transform instead of a layout animation. */}
      <motion.span
        className="absolute inset-x-0 top-0 block h-full origin-top"
        style={{
          background:
            'linear-gradient(to bottom, transparent 0%, rgba(217,84,43,0.32) 18%, rgba(217,84,43,0.10) 72%, transparent 100%)',
        }}
        initial={{ scaleY: 0, opacity: 0 }}
        animate={
          shown
            ? { scaleY: 1, opacity: 1 }
            : { scaleY: reduce ? 1 : 0, opacity: reduce ? 1 : 0 }
        }
        transition={{ duration: reduce ? 0 : 1.15, ease: EASE }}
      />

      {/* the node, level with the eyebrow rather than with the section's top edge —
          the eyebrow is where the section actually begins to the eye. `on` marks the
          two sections that carry a live demonstration. */}
      <span
        className={cn(
          'absolute -start-[3px] block h-[7px] w-[7px] rounded-full',
          on ? 'thread-node-on' : 'thread-node',
        )}
        style={{ top: 'clamp(24px,3vw,44px)' }}
      />
    </span>
  );
}

function Section({
  id,
  children,
  className,
  tone = 'paper',
  tight = false,
  live = false,
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
  tone?: 'paper' | 'canvas';
  /** halves the *top* padding — for a section that follows an already-tall one */
  tight?: boolean;
  /** lights this section's node on the thread: it carries a live demonstration */
  live?: boolean;
}) {
  return (
    <section
      id={id}
      className={cn(
        'relative',
        /*
          `tight` swaps the class rather than layering `pt-*` over `py-*`, and that is
          not fussiness. Tailwind emits a utility group **alphabetically**: `.pt-[…]`
          lands before `.py-[…]`, same specificity, so the `py` would win and the
          override would silently do nothing. Two exclusive strings cannot lose that
          race.
        */
        tight
          ? 'pb-[clamp(32px,4.2vw,56px)] pt-[clamp(16px,2vw,28px)]'
          : 'py-[clamp(32px,4.2vw,56px)]',
        tone === 'canvas' && 'bg-canvas',
        className,
      )}
    >
      {tone === 'canvas' ? (
        <span aria-hidden className="sec-grain pointer-events-none absolute inset-0" />
      ) : null}

      <div className="relative mx-auto max-w-shell px-4 lg:px-6">
        <SectionThread on={live} />
        {children}
      </div>
    </section>
  );
}

function SectionHead({
  eyebrow,
  title,
  lede,
  center = false,
}: {
  eyebrow: string;
  title: string;
  lede?: string;
  center?: boolean;
}) {
  const reduce = useReduce();
  const words = title.split(' ');

  return (
    <RevealGroup stagger={0.042} className={cn('max-w-[78ch]', center && 'mx-auto text-center')}>
      <RevealItem>
        <p className="eyebrow">{eyebrow}</p>
      </RevealItem>

      <h2 className="mt-2 text-site-title font-bold leading-[1.12] tracking-tight">
        {words.map((word, n) => (
          <motion.span
            key={word + n}
            data-reveal
            variants={reduce ? revealWordFlat : revealWord}
            className="me-[0.25em] inline-block last:me-0"
          >
            {word}
          </motion.span>
        ))}
      </h2>

      {lede ? (
        <RevealItem>
          <p className="mx-auto mt-2.5 max-w-[60ch] text-sub leading-relaxed text-ink-500">{lede}</p>
        </RevealItem>
      ) : null}
    </RevealGroup>
  );
}

export function Landing() {
  const { locale } = usePrefs();
  const { CLOSING, ENV_SECTION, FAQ, MECHANICS, siteNum, TIERS } = getSiteContent(locale);
  const isAr = locale === 'ar';

  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [selectedTier, setSelectedTier] = useState<number>(1);
  const [activeClosingTile, setActiveClosingTile] = useState<number>(0);

  return (
    <>
      <SiteNav />

      <main id="main">
        <SiteHero />

        <Section id="how" tight live>
          <SectionHead eyebrow={MECHANICS.eyebrow} title={MECHANICS.title} lede={MECHANICS.lede} center />
          <Mechanics />
        </Section>

        {/* ── 2 · broker & cloud environment ───────────────────────────── */}
        <Section id="broker" tone="canvas">
          <SectionHead eyebrow={ENV_SECTION.eyebrow} title={ENV_SECTION.title} lede={ENV_SECTION.lede} center />
          <Environments />
        </Section>

        {/* ── 3 · features ─────────────────────────────────────────────── */}
        <Section id="what" live>
          <SectionHead
            eyebrow={isAr ? 'القدرات والمحاور' : 'Capabilities'}
            title={
              isAr
                ? 'هندسة ذكية للقيادة الذاتية.'
                : 'Engineered for Autonomous Command.'
            }
            lede={
              isAr
                ? 'أربعة محاور هندسية توحّد وكلاء الذكاء الاصطناعي ومحركات الأتمتة وخطوط الإنتاج الرقمي في نظام واحد.'
                : 'Four architectural pillars uniting autonomous AI agents, workflow engines, and media pipelines into one operating system.'
            }
            center
          />
          <Features />
        </Section>

        {/* ── 4 · steps ────────────────────────────────────────────────── */}
        <Section tone="canvas">
          <SectionHead
            eyebrow={isAr ? 'مسار التشغيل' : 'Execution Flow'}
            title={
              isAr
                ? 'من الفكرة الخام إلى الإطلاق الحي.'
                : 'From Raw Intent to Live Dispatch.'
            }
            center
          />
          <RevealBlock className="mx-auto w-full max-w-[1080px]">
            <Steps />
          </RevealBlock>
        </Section>

        {/* ── 5 · pricing ──────────────────────────────────────────────── */}
        <Section id="price" tone="canvas" tight>
          <SectionHead
            eyebrow={isAr ? 'الباقات' : 'Plans & Pricing'}
            title={
              isAr
                ? 'توسّع مرن بشفافية مطلقة.'
                : 'Transparent Scale. Zero Friction.'
            }
            lede={
              isAr
                ? 'الحدّ المعروض هنا هو الحدّ نفسه الذي يطبّقه الخادم — لا أكثر ولا أقل.'
                : 'Every quota shown here is the exact quota enforced by the broker — transparent and predictable.'
            }
            center
          />

          {/* Interactive Billing Cycle Switcher */}
          <div className="mt-5 flex justify-center">
            <div className="inline-flex items-center gap-1 rounded-full border border-ink-200 bg-white p-1 shadow-hair">
              <button
                type="button"
                onClick={() => setBilling('monthly')}
                className={cn(
                  'cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors',
                  billing === 'monthly'
                    ? 'bg-ink-900 text-white'
                    : 'text-ink-600 hover:text-ink-900',
                )}
              >
                {isAr ? 'دفع شهري' : 'Monthly Billing'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBilling('annual');
                  emitMascotEvent({
                    state: 'subscription',
                    title: isAr ? 'تم تفعيل خصم الاشتراك السنوي 20%' : 'Annual 20% Discount Applied',
                    message: isAr
                      ? 'تم تحديث أسعار جميع الباقات مع توفير 20% سنويًا'
                      : 'All plan quotas updated with 20% annual billing savings',
                    durationMs: 3400,
                  });
                }}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors',
                  billing === 'annual'
                    ? 'bg-ink-900 text-white'
                    : 'text-ink-600 hover:text-ink-900',
                )}
              >
                <span>{isAr ? 'سنوي' : 'Annual'}</span>
                <span className="rounded-full bg-brand-500/20 px-2 py-0.5 font-mono text-mono-xs font-bold text-brand-600">
                  -20%
                </span>
              </button>
            </div>
          </div>

          <RevealGroup className="mx-auto mt-6 grid max-w-[1080px] items-start gap-4 lg:grid-cols-3">
            {TIERS.map((t, idx) => {
              const isSelected = selectedTier === idx;
              const displayAmount =
                billing === 'annual' && t.amount > 0
                  ? Math.round(t.amount * 0.8)
                  : t.amount;

              return (
                <RevealItem key={t.name}>
                  <Spotlight className="h-full rounded-card">
                    <div
                      onClick={() => setSelectedTier(idx)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTier(idx);
                        }
                      }}
                      className="h-full cursor-pointer text-start"
                    >
                      <Card
                        className={cn(
                          'transition-all duration-200',
                          t.featured
                            ? 'border-brand-200 bg-brand-50'
                            : isSelected
                              ? 'border-ink-900 bg-white shadow-lift'
                              : undefined,
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sub font-semibold tracking-tight">{t.name}</h3>
                            {t.featured ? <Tag>{isAr ? 'الأكثر مناسبة' : 'Most Popular'}</Tag> : null}
                          </div>
                          {isSelected ? (
                            <span className="font-mono text-mono-xs font-bold text-brand-600">
                              {isAr ? '● مُحدد' : '● SELECTED'}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-ink-500">{t.note}</p>

                        <p className="mt-4 flex items-baseline gap-2">
                          {displayAmount > 0 ? (
                            <>
                              <CountUp
                                value={displayAmount}
                                format={(n) => siteNum.format(Math.round(n))}
                                className="text-tile font-bold tabular-nums"
                              />
                              <span className="text-xs text-ink-500">{t.per}</span>
                            </>
                          ) : (
                            <span className="text-lead font-semibold tracking-tight">{t.per}</span>
                          )}
                        </p>

                        <ButtonLink
                          href={t.href}
                          variant={t.featured || isSelected ? 'solid' : 'outline'}
                          className="mt-4 w-full"
                        >
                          {t.cta}
                        </ButtonLink>

                        <ul className="mt-4 flex flex-col gap-2.5">
                          {t.rows.map((row) => (
                            <li
                              key={row}
                              className="flex items-start gap-2.5 text-body leading-relaxed text-ink-600"
                            >
                              <Icon name="check" size={15} className="mt-[3px] shrink-0 text-brand-600" />
                              {row}
                            </li>
                          ))}
                        </ul>
                      </Card>
                    </div>
                  </Spotlight>
                </RevealItem>
              );
            })}
          </RevealGroup>
        </Section>

        {/* ── 6 · objections ────────────────────────────────────────────── */}
        <Section id="faq">
          <SectionHead
            eyebrow={isAr ? 'أسئلة' : 'FAQ'}
            title={isAr ? 'إجابات مباشرة قبل الانطلاق.' : 'Direct Answers Before You Deploy.'}
            center
          />

          <RevealBlock className="mx-auto mt-6 flex max-w-[680px] flex-col gap-2.5">
            {FAQ.map((item) => (
              <details key={item.q} className="group/qa">
                <summary className="flex cursor-pointer list-none items-center gap-4 rounded-card border border-ink-200 bg-white px-4 py-3.5 text-card font-semibold transition-[border-color,box-shadow] duration-240 ease-brand hover:border-ink-300 group-open/qa:border-ink-900 [&::-webkit-details-marker]:hidden">
                  {item.q}
                  {/* Flat Containerless Chevron Icon */}
                  <span className="ms-auto inline-flex shrink-0 items-center justify-center text-ink-500 transition-transform duration-240 ease-brand group-open/qa:rotate-180 group-open/qa:text-brand-600">
                    <Icon name="chevron-down" size={16} strokeWidth={2.2} />
                  </span>
                </summary>
                <div className="mt-1.5 rounded-card border border-ink-150 bg-canvas px-4 py-3.5">
                  <p className="max-w-[62ch] text-body leading-relaxed text-ink-600">{item.a}</p>
                </div>
              </details>
            ))}
          </RevealBlock>
        </Section>

        {/* ── the ask · ink ───────────────────────────────────────────── */}
        <div id="contact" className="mx-auto max-w-shell scroll-mt-24 px-4 pb-12 lg:px-6 lg:pb-16">
          <RevealBlock>
            <Card tone="ink" flush className="overflow-hidden">
              <div className="grid items-center gap-6 p-6 lg:grid-cols-12 lg:p-8">
                <div className="flex flex-col justify-between gap-5 lg:col-span-7">
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        emitMascotEvent({
                          state: 'offers',
                          title: isAr
                            ? 'باقة البداية المجانية جاهزة للتفعيل'
                            : 'Instant Free Starter Tier Unlocked',
                          message: isAr
                            ? 'أطلق أول مسار أتمتة مستقل عبر سمسار خلال ثوانٍ'
                            : 'Deploy your first autonomous Samsar pipeline in seconds',
                          durationMs: 4500,
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-2 rounded-pill border border-white/15 bg-ink-850 px-3 py-1 text-xs font-medium text-brand-lift transition-colors hover:border-brand-500/50 hover:bg-ink-800"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-brand-lift animate-pulse" />
                      <span>
                        {isAr
                          ? 'باقة مجانية فورية · اضغط لمعاينة العرض'
                          : 'Instant Free Starter Tier · Click to preview offer'}
                      </span>
                    </button>
                    <h2 className="mt-3 text-hero font-bold leading-tight tracking-tight text-white">
                      {CLOSING.title}
                    </h2>
                    <p className="mt-2.5 max-w-[44ch] text-body leading-relaxed text-white/75">
                      {CLOSING.lede}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <ButtonLink
                      href="https://dashboard.uwumat9.com/signup"
                      variant="onInkSolid"
                      icon="spark"
                    >
                      {CLOSING.primary}
                    </ButtonLink>
                    <ButtonLink href="/contact" variant="onInk" icon="chat">
                      {CLOSING.secondary}
                    </ButtonLink>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:col-span-5">
                  {(
                    [
                      {
                        label: isAr ? 'محرك سمسار المستقل' : 'Samsar Broker Core',
                        metric: '99.98% SLA',
                        sub: isAr ? 'توجيه ذكي متعدد المسارات' : 'Multi-engine DAG routing',
                        accent: '#FF8454',
                        mascot: 'working' as const,
                      },
                      {
                        label: isAr ? 'التعافي الذاتي التلقائي' : 'Self-Healing Guard',
                        metric: '0.18ms',
                        sub: isAr ? 'مراقبة لحظية ومنع التوقف' : 'Zero-drop failover recovery',
                        accent: '#3ECF8E',
                        mascot: 'success' as const,
                      },
                      {
                        label: isAr ? 'الربط السحابي الشامل' : 'Cloud & OAuth Mesh',
                        metric: 'AES-256',
                        sub: isAr ? 'تشفير كامل للمفاتيح' : 'Zero-trust token vault',
                        accent: '#38BDF8',
                        mascot: 'connect_accounts' as const,
                      },
                      {
                        label: isAr ? 'الإطلاق المتزامن' : 'Omni-Channel Dispatch',
                        metric: '5 Networks',
                        sub: isAr ? 'يوتيوب · تيك توك · ميتا · سناب' : 'YT · TikTok · Meta · Snap',
                        accent: '#A855F7',
                        mascot: 'project_success' as const,
                      },
                    ]
                  ).map((item, idx) => {
                    const on = activeClosingTile === idx;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setActiveClosingTile(idx);
                          emitMascotEvent({
                            state: item.mascot,
                            title: `${item.label} · ${item.metric}`,
                            message: item.sub,
                            durationMs: 3400,
                          });
                        }}
                        style={{
                          borderColor: on ? item.accent : 'rgba(255,255,255,0.12)',
                        }}
                        className="flex cursor-pointer flex-col justify-between rounded-card border bg-ink-850/90 p-3.5 text-start transition-transform duration-150 hover:-translate-y-0.5"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: item.accent, boxShadow: `0 0 8px ${item.accent}` }}
                          />
                          <span className="ltr-num font-mono text-mono-xs font-semibold text-white/90">
                            {item.metric}
                          </span>
                        </div>
                        <div className="mt-3">
                          <p className="text-xs font-semibold text-white">{item.label}</p>
                          <p className="mt-0.5 text-mono-xs text-white/60">{item.sub}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>
          </RevealBlock>
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
