import { ArrowLeft } from 'lucide-react'
import { RevealOnScroll } from '@/components/motion/primitives'
import { GhostCta, GradientCta } from './cta'

/**
 * Closing «Vision UI» section — the centered stack lives inside one wide `.card`
 * (gradient, blur, glowing hairline) with an info-blue bloom behind it, so the
 * page ends on the system's signature surface rather than a bare band. Carries
 * the `#pricing` anchor: pricing is a placeholder for now (free during the trial
 * period), so the nav link lands here.
 */
export function FinalCta({ isAuthed }: { isAuthed: boolean }) {
  return (
    <section id="pricing" className="scroll-mt-24 px-4 py-20 sm:px-6">
      <RevealOnScroll className="relative mx-auto max-w-4xl">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-1/4 -top-10 h-40 rounded-full bg-brand/20 blur-[120px]"
        />
        <div className="card relative px-6 py-14 text-center sm:px-12">
          <h2 className="font-display text-3xl font-semibold leading-tight text-fg sm:text-4xl">
            جاهز تشغّل مصنعك؟
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-muted">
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
        </div>
      </RevealOnScroll>
    </section>
  )
}
