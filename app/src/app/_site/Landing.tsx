'use client';

import { motion } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';

import { CLOSING, ENV_SECTION, FAQ, MECHANICS, siteNum, TIERS } from './content';
import { Environments } from './Environments';
import { Features } from './Features';
import { Mechanics } from './Mechanics';
import { SiteFooter } from './SiteFooter';
import { SiteHero } from './SiteHero';
import { SiteNav } from './SiteNav';
import { Steps } from './Steps';
import { cn } from '@/lib/cn';
import { EASE, revealWord, revealWordFlat } from '@/lib/motion';
import { CountUp } from '@/components/motion/CountUp';
import { useReduce } from '@/components/motion/reduce';
import { RevealBlock, RevealGroup, RevealItem, useReveal } from '@/components/motion/Reveal';
import { Spotlight } from '@/components/motion/Spotlight';
import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Tag } from '@/components/ui/Pill';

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
          ? 'pb-[clamp(56px,7vw,104px)] pt-[clamp(24px,3vw,44px)]'
          : 'py-[clamp(56px,7vw,104px)]',
        tone === 'canvas' && 'bg-canvas',
        className,
      )}
    >
      {/* the grain, on canvas only. `overflow-hidden` is not needed — the span is
          inset to the section — but `-z-0` is: without a stacking position the
          content's own backgrounds would still paint over it, which is fine, while
          the section's `bg-canvas` would paint *after* it, which is not. */}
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

/**
 * Every section's head, and it now arrives rather than appearing.
 *
 * `RevealBlock` moved the whole block as one 12px rectangle — correct, cheap, and it
 * reads as a page loading rather than as a page introducing itself. So the three parts
 * are staggered instead: the eyebrow first, then the **title one word at a time** at
 * 45ms apart, then the lede. Six sections share this, so the rhythm is one decision.
 *
 * Words, not characters, and no `overflow-hidden` mask: Arabic descenders (ي ج ع) sit
 * well below the baseline and a per-word clip crops them. Opacity plus 14px of travel
 * gets the same effect with nothing to lose.
 *
 * Under `prefers-reduced-motion` the words still arrive, one at a time, on the same
 * stagger — they just do not travel. That is the fix for the entrance being reported
 * as missing: `RevealGroup` and `RevealItem` used to return a plain `<div>` on the
 * reduced branch, which meant the head simply appeared, fully formed, with no
 * animation of any kind for anyone with the OS toggle on. A fade is the accepted
 * substitute for a movement; nothing at all is not.
 *
 * And the entrance still fires on the scroll observer plus two fallbacks, so it can
 * never be the reason a section is invisible.
 */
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
    /* 42ms rather than the 50ms default. A title is one sentence assembling, not three
       separate arrivals, and at the default step a long head keeps the lede waiting
       almost half a second past the last word. */
    <RevealGroup stagger={0.042} className={cn('max-w-[46ch]', center && 'mx-auto text-center')}>
      <RevealItem>
        <p className="eyebrow">{eyebrow}</p>
      </RevealItem>

      <h2 className="mt-3 text-display font-bold leading-[1.08] tracking-tight">
        {words.map((word, n) => (
          /* `inline-block` on the mover and a real space between words, so the line
             still wraps and still reads as a sentence to a screen reader. */
          <motion.span
            key={word + n}
            data-reveal
            variants={reduce ? revealWordFlat : revealWord}
            className="inline-block"
          >
            {word}
            {n < words.length - 1 ? ' ' : ''}
          </motion.span>
        ))}
      </h2>

      {lede ? (
        <RevealItem>
          <p className="mt-4 text-lead leading-relaxed text-ink-500">{lede}</p>
        </RevealItem>
      ) : null}
    </RevealGroup>
  );
}

/** the mascot, only ever on ink — see the file header */
function Mascot({
  src,
  alt,
  className,
  sizes,
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  sizes: string;
  priority?: boolean;
}) {
  return (
    <div className={cn('pointer-events-none relative select-none', className)} aria-hidden>
      <Image src={src} alt={alt} width={1536} height={1024} sizes={sizes} priority={priority} draggable={false} />
    </div>
  );
}

export function Landing() {
  return (
    <>
      <SiteNav />

      <main id="main">
        {/* ── hero ──────────────────────────────────────────────────────
            The ring of five around the mark, the field, the slider row, the frame
            — the section drawing's five boxes and nothing else. `SiteHero` owns its
            background layers, so nothing here has to know about them. */}
        <SiteHero />

        {/* ── 1 · mechanics ──────────────────────────────────────────────
            `tight`: the hero already ends in up to 72px of its own padding, and a
            full 104 on top of that put ~180px of nothing between the product frame
            and this section's title. The bottom padding is untouched — the gap to §2
            was never the problem. */}
        {/* `live` lights this section's node on the thread. Two sections carry a
            running demonstration rather than a description — §1's provider and §3's
            feature cards — and the lit node is how the thread says which. Five
            identical nodes would be a decoration; two of five is information. */}
        <Section id="how" tight live>
          <SectionHead eyebrow={MECHANICS.eyebrow} title={MECHANICS.title} lede={MECHANICS.lede} center />
          <Mechanics />
        </Section>

        {/* ── 2 · environment ──────────────────────────────────────────── */}
        <Section tone="canvas">
          <SectionHead eyebrow={ENV_SECTION.eyebrow} title={ENV_SECTION.title} lede={ENV_SECTION.lede} center />
          <Environments />
        </Section>

        {/* ── 3 · features ─────────────────────────────────────────────── */}
        <Section id="what" live>
          <SectionHead
            eyebrow="المميزات"
            title="العمل الرتيب يجري وحده. والقرار يبقى عندك."
            lede="أربعة أمور فحسب، يحلّ كلٌّ منها مشكلة كانت تستهلك وقتك فعلًا."
            center
          />
          <Features />
        </Section>

        {/* The «الأرقام» strip that used to sit here is gone. The sketch has six
            sections and this was not one of them — it was a seventh I had added,
            and a page that says more than its own outline is a page nobody
            approved. `FACTS` is still in `content.ts` if you want it back. */}

        {/* ── 4 · steps ────────────────────────────────────────────────── */}
        <Section tone="canvas">
          <SectionHead eyebrow="بالترتيب" title="ثلاث خطوات، واحدة منها فقط تقع عليك" center />
          {/* `RevealBlock`, not `RevealGroup`: the steps are grid cells placed by
              explicit column, and a per-item wrapper would become the grid item */}
          <RevealBlock className="mx-auto w-full max-w-[1080px]">
            <Steps />
          </RevealBlock>
        </Section>

        {/* ── 5 · pricing ──────────────────────────────────────────────── */}
        <Section id="price" tone="canvas">
          <SectionHead
            eyebrow="الباقات"
            title="ابدأ مجانًا، وارتقِ حين يصير الإيقاع أسرع"
            lede="الحدّ المعروض هنا هو الحدّ نفسه الذي يطبّقه الخادم — لا أكثر ولا أقل."
            center
          />

          {/* 85% of the shell, three equal cards at ~28% each — the sketch's own
              proportions, and the featured tier is filled, never scaled */}
          <RevealGroup className="mx-auto mt-10 grid max-w-[1180px] items-start gap-4 lg:grid-cols-3">
            {TIERS.map((t) => (
              <RevealItem key={t.name}>
                {/* on canvas the neighbours are white and the featured tier is
                    cream — filled, not scaled. A card 6% bigger than the two beside
                    it breaks the grid's baseline and reads as a bug. */}
                <Spotlight className="h-full rounded-card">
                  <Card className={t.featured ? 'border-brand-200 bg-brand-50' : undefined}>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sub font-semibold tracking-tight">{t.name}</h3>
                      {t.featured ? <Tag>الأكتر مناسبة</Tag> : null}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-500">{t.note}</p>

                    <p className="mt-5 flex items-baseline gap-2">
                      {/*
                        A figure only when there IS one. `amount` is 0 on every tier
                        today because this codebase has no payment provider, and
                        counting up to ٠ beside «يُحدَّد عند التواصل» would be a price
                        tag on a product with no till — theatre where the reader is
                        looking for the single hardest fact on the page.

                        The branch, not the deletion, because the shape has to survive
                        a provider arriving: put the figure in `catalog.ts` and this
                        renders it. `CountUp` is the dashboard's own component and
                        `siteNum` is the page's numeral system — see the note on
                        `siteNum` in `content.ts` for why it is not `group()`.
                      */}
                      {t.amount > 0 ? (
                        <>
                          <CountUp
                            value={t.amount}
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
                      variant={t.featured ? 'solid' : 'outline'}
                      className="mt-5 w-full"
                    >
                      {t.cta}
                    </ButtonLink>

                    <ul className="mt-5 flex flex-col gap-3">
                      {t.rows.map((row) => (
                        <li
                          key={row}
                          className="flex items-start gap-3 text-body leading-relaxed text-ink-600"
                        >
                          <Icon name="check" size={14} className="mt-[3px] shrink-0 text-brand-600" />
                          {row}
                        </li>
                      ))}
                    </ul>
                  </Card>
                </Spotlight>
              </RevealItem>
            ))}
          </RevealGroup>
        </Section>

        {/* ── 6 · objections ──────────────────────────────────────────────
            Each question is its own bordered box and the answer opens as a second
            box underneath it, which is what the wireframe drew — and it is also the
            better mechanic: a row separated only by a hairline gives the reader no
            edge to aim at, and on a long list the open state stops being obvious.

            Still native `<details>`: keyboard-operable for free, and it opens with
            the bundle blocked. `group-open` does the chevron; no state, no script. */}
        <Section id="faq">
          <SectionHead eyebrow="أسئلة" title="ما يُسأل قبل التجربة" center />

          {/* 49% of the shell — the sketch's question column is markedly narrower
              than every other band on the page, and that is what keeps a long
              answer to a readable measure without a `max-w` on the paragraph */}
          <RevealBlock className="mx-auto mt-8 flex max-w-[680px] flex-col gap-3">
            {FAQ.map((item) => (
              <details key={item.q} className="group/qa">
                <summary className="flex cursor-pointer list-none items-center gap-4 rounded-canvas border border-ink-200 bg-white px-5 py-4 text-card font-semibold transition-[border-color,box-shadow] duration-240 ease-brand hover:border-ink-300 group-open/qa:border-ink-900 [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <span className="ms-auto grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border border-ink-200 text-ink-500 transition-transform duration-240 ease-brand group-open/qa:rotate-180 group-open/qa:border-ink-900 group-open/qa:text-ink-900">
                    <Icon name="chevron-down" size={13} strokeWidth={2} />
                  </span>
                </summary>
                <div className="mt-2 rounded-canvas border border-ink-150 bg-canvas px-5 py-4">
                  <p className="max-w-[62ch] text-body leading-relaxed text-ink-600">{item.a}</p>
                </div>
              </details>
            ))}
          </RevealBlock>
        </Section>

        {/* ── the ask · ink ─────────────────────────────────────────────
            The wireframe's last panel, and the mascot on it is the one asking the
            question: `empty.png` is the pose with the question marks. She is on ink,
            which is the only surface she is allowed on. */}
        {/* `id="contact"` because the two paid pricing cards link to it. There is
            no checkout in this product, so "buy" genuinely means "talk to us" —
            and a CTA whose anchor does not exist is a dead button that merely
            fails quietly instead of visibly. */}
        <div id="contact" className="mx-auto max-w-shell px-4 pb-16 lg:px-6 lg:pb-20 scroll-mt-24">
          <RevealBlock>
            {/* 3.8 : 1 in the sketch — wide and short, with the copy in a compact
                column at the start, the buttons under it, and the mascot small at
                the far end. She is 16% of the panel there, not the 42% the previous
                pass gave her: at that size she stops being a character in the corner
                and starts being the section. */}
            {/*
              3.8 : 1 in the sketch, which at 95% of the shell is ~348px — so the
              height is **declared**, not left to whatever the tallest child came
              to. Content-driven, this panel rendered at 5.2 : 1: markedly flatter
              than the drawing, and the reason the copy and the buttons had no gap
              between them.

              `items-stretch` + `justify-between` on the copy column is what puts
              the heading at the top and the buttons at the bottom, which is where
              the sketch has them — with the empty middle that makes the panel read
              as wide rather than as full.
            */}
            <Card tone="ink" flush className="overflow-hidden">
              <div className="grid items-stretch gap-6 p-6 lg:min-h-[348px] lg:grid-cols-12 lg:p-10">
                <div className="flex flex-col justify-between gap-6 lg:col-span-6">
                  <div>
                    <h2 className="text-hero font-bold leading-tight tracking-tight text-white">{CLOSING.title}</h2>
                    <p className="mt-3 max-w-[38ch] text-body leading-relaxed text-white/70">{CLOSING.lede}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <ButtonLink href="/signup" variant="onInkSolid" icon="spark">
                      {CLOSING.primary}
                    </ButtonLink>
                    <ButtonLink href="/help" variant="onInk" icon="chat">
                      {CLOSING.secondary}
                    </ButtonLink>
                  </div>
                </div>

                {/* ~16% of the panel. `lg:max-w-none` was throwing the 240px cap
                    away and letting her fill a 310px grid column — 22%, half again
                    the sketch, at which size she stops being a character in the
                    corner and becomes the section. */}
                <Mascot
                  src="/brand/empty.png"
                  alt=""
                  sizes="(max-width: 1024px) 44vw, 224px"
                  className="mx-auto w-[46%] max-w-[224px] self-end lg:col-span-3 lg:col-start-10 lg:mb-[-6%] lg:w-full"
                />
              </div>
            </Card>
          </RevealBlock>
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
