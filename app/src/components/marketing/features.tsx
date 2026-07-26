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
 * Six store-utility cards on the parchment tile — white fill, one hairline,
 * radius 18, no shadow. The parchment band is what makes the white cards read;
 * emphasis comes from the surface change, never from chrome.
 */
export function Features() {
  return (
    <section id="features" className="tile-parchment scroll-mt-24 px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <RevealOnScroll className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">
            كل ما يحتاجه مصنع محتوى يعمل وحده
          </h2>
          <p className="mt-4 text-xl leading-relaxed text-muted-strong">
            من اختيار اللحظة إلى النشر والتحليل — خط إنتاج كامل للريلز في منتج واحد.
          </p>
        </RevealOnScroll>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <RevealOnScroll key={feature.title} delay={index * CARD_REVEAL_GAP_S}>
              <div className="card h-full p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <feature.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-5 text-base font-semibold">{feature.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted">{feature.description}</p>
              </div>
            </RevealOnScroll>
          ))}
        </div>
      </div>
    </section>
  )
}
