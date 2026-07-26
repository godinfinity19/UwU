import { Link2, Scissors, Send, Sparkles, type LucideIcon } from 'lucide-react'
import { RevealOnScroll } from '@/components/motion/primitives'

interface Step {
  icon: LucideIcon
  title: string
  description: string
}

const STEPS: Step[] = [
  {
    icon: Link2,
    title: 'الصق رابط الفيديو',
    description: 'أضف رابط الفيديو الطويل من يوتيوب — ومن هنا يبدأ المصنع شغله.',
  },
  {
    icon: Sparkles,
    title: 'AI يختار اللحظات',
    description: 'الذكاء الاصطناعي يحلّل الفيديو كاملًا ويلتقط أقوى اللحظات وأكثرها جذبًا.',
  },
  {
    icon: Scissors,
    title: 'قص وتحسين 1080',
    description: 'قص عمودي 9:16 بجودة 1080 مع تحسين الصورة وتنقية الصوت تلقائيًا.',
  },
  {
    icon: Send,
    title: 'راجع وانشر',
    description: 'راجع المقاطع الجاهزة وانشرها على كل منصاتك بضغطة واحدة — أو تلقائيًا.',
  },
]

const STEP_REVEAL_GAP_S = 0.08

/**
 * Four-step "how it works" strip — the white tile in the landing rhythm. Step
 * marks are quiet Action Blue washes rather than filled chips: the accent
 * appears once, at low volume, and carries no shadow.
 */
export function HowItWorks() {
  return (
    <section id="how" className="tile-light scroll-mt-24 px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <RevealOnScroll className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">كيف يعمل المصنع؟</h2>
          <p className="mt-4 text-xl leading-relaxed text-muted-strong">
            أربع خطوات فقط بين الفيديو الطويل وريلز جاهزة على منصاتك.
          </p>
        </RevealOnScroll>

        <div className="mt-16 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {STEPS.map((step, index) => (
            <RevealOnScroll key={step.title} delay={index * STEP_REVEAL_GAP_S} className="relative">
              {/* Hairline connector toward the next step (desktop only). */}
              {index < STEPS.length - 1 && (
                <span
                  aria-hidden
                  className="absolute -end-6 start-16 top-6 hidden border-t border-border lg:block"
                />
              )}
              <div className="relative w-fit">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <step.icon className="h-5 w-5" />
                </span>
                <span className="absolute -end-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-fg text-2xs font-semibold text-bg ring-2 ring-surface">
                  {index + 1}
                </span>
              </div>
              <h3 className="mt-5 text-base font-semibold">{step.title}</h3>
              <p className="mt-2 text-base leading-relaxed text-muted">{step.description}</p>
            </RevealOnScroll>
          ))}
        </div>
      </div>
    </section>
  )
}
