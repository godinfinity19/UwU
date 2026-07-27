import {
  Activity,
  BarChart3,
  Scissors,
  Share2,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { RevealOnScroll } from '@/components/motion/primitives'

interface Feature {
  icon: LucideIcon
  title: string
  description: string
}

const FEATURES: Feature[] = [
  {
    icon: Sparkles,
    title: 'اختيار اللحظات بالذكاء الاصطناعي',
    description: 'يحلّل الفيديو كاملًا ويلتقط اللحظات الأعلى جذبًا — بدون مشاهدة يدوية.',
  },
  {
    icon: Scissors,
    title: 'قص 9:16 بجودة 1080',
    description: 'قص عمودي جاهز للريلز مع تحسين الصورة وصوت نقي خالٍ من الضوضاء.',
  },
  {
    icon: Share2,
    title: 'نشر متعدد المنصات',
    description: 'يوتيوب شورتس وفيسبوك ريلز وإنستجرام — كلها من مكان واحد وبضغطة واحدة.',
  },
  {
    icon: Activity,
    title: 'تتبّع مباشر للتقدّم',
    description: 'تابع كل مقطع لحظة بلحظة: تنزيل، قص، تحسين، نشر — بدون مفاجآت.',
  },
  {
    icon: ShieldCheck,
    title: 'خزنة مفاتيح مشفّرة',
    description: 'مفاتيح منصاتك محفوظة مشفّرة بالكامل ولا تظهر أبدًا خارج خوادمك.',
  },
  {
    icon: BarChart3,
    title: 'أفضل وقت للنشر',
    description: 'تحليلات تحدّد أفضل توقيت لجمهورك على كل منصة لتحقيق أعلى وصول.',
  },
]

const CARD_REVEAL_GAP_S = 0.06

/**
 * Six «Vision UI» feature cards on the navy canvas — each is a `.card`, so it
 * brings the diagonal gradient, the backdrop blur and the radial hairline that
 * glows mid-edge. The icon sits in an info-gradient well, and hovering lifts the
 * card: motion is part of this system, not an exception to it.
 */
export function Features() {
  return (
    <section id="features" className="scroll-mt-24 px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <RevealOnScroll className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-semibold text-fg sm:text-4xl">
            كل ما يحتاجه مصنع محتوى يعمل وحده
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted">
            من اختيار اللحظة إلى النشر والتحليل — خط إنتاج كامل للريلز في منتج واحد.
          </p>
        </RevealOnScroll>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <RevealOnScroll key={feature.title} delay={index * CARD_REVEAL_GAP_S}>
              <div className="card hover-lift h-full p-6">
                <span className="bg-gradient-info flex h-11 w-11 items-center justify-center rounded-lg text-white">
                  <feature.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-5 text-base font-semibold text-fg">{feature.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted">{feature.description}</p>
              </div>
            </RevealOnScroll>
          ))}
        </div>
      </div>
    </section>
  )
}
