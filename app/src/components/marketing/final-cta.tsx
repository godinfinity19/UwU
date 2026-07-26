import { ArrowLeft } from 'lucide-react'
import { RevealOnScroll } from '@/components/motion/primitives'
import { GhostCta, GradientCta } from './cta'

/**
 * Closing «Apple» tile — a white band with the standard centered stack
 * (headline → tagline → two pill CTAs) and nothing else: no panel, no gradient,
 * no rounded wrapper. Carries the `#pricing` anchor: pricing is a placeholder
 * for now (free during the trial period), so the nav link lands here.
 */
export function FinalCta({ isAuthed }: { isAuthed: boolean }) {
  return (
    <section id="pricing" className="tile-light scroll-mt-24 px-4 py-20 sm:px-6">
      <RevealOnScroll className="mx-auto max-w-2xl text-center">
        <h2 className="font-display text-3xl font-semibold leading-tight sm:text-4xl">
          جاهز تشغّل مصنعك؟
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-xl leading-relaxed text-muted-strong">
          مجاني بالكامل خلال الفترة التجريبية — الأسعار التفصيلية قريبًا. أنشئ حسابك
          وحوّل أول فيديو لريلز جاهزة في دقائق.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {isAuthed ? (
            <GradientCta href="/overview">
              دخول للوحة التحكم
              <ArrowLeft className="h-4 w-4" />
            </GradientCta>
          ) : (
            <>
              <GradientCta href="/login?mode=signup">
                ابدأ مجانًا الآن
                <ArrowLeft className="h-4 w-4" />
              </GradientCta>
              <GhostCta href="/login">تسجيل الدخول</GhostCta>
            </>
          )}
        </div>
      </RevealOnScroll>
    </section>
  )
}
