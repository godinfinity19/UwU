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
 * Four-step "how it works" strip — «Vision UI» cards on the navy canvas. Each
 * step is a `.card` (gradient + blur + the glowing radial hairline) with the
 * info-gradient icon well the system uses for statistic tiles, and the step
 * number rides the violet gradient so the accent pair appears in one glance.
 */
export function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-24 px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <RevealOnScroll className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-semibold text-fg sm:text-4xl">
            كيف يعمل المصنع؟
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted">
            أربع خطوات فقط بين الفيديو الطويل وريلز جاهزة على منصاتك.
          </p>
        </RevealOnScroll>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <RevealOnScroll key={step.title} delay={index * STEP_REVEAL_GAP_S}>
              <div className="card hover-lift h-full p-6">
                <div className="relative w-fit">
                  <span className="bg-gradient-info flex h-12 w-12 items-center justify-center rounded-lg text-white">
                    <step.icon className="h-5 w-5" />
                  </span>
                  <span className="bg-gradient-brand absolute -end-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full text-2xs font-bold text-white ring-2 ring-white">
                    {index + 1}
                  </span>
                </div>
                <h3 className="mt-5 text-base font-semibold text-fg">{step.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted">{step.description}</p>
              </div>
            </RevealOnScroll>
          ))}
        </div>
      </div>
    </section>
  )
}
