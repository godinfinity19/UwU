import { ArrowLeft } from 'lucide-react'
import { RevealOnScroll } from '@/components/motion/primitives'
import { GlowBackdrop, GridMesh } from '@/components/decor'
import { GlassCta, LightCta } from './cta'

/**
 * Closing call-to-action panel. Carries the `#pricing` anchor: pricing is a
 * placeholder for now (free during the trial period), so the nav link lands here.
 */
export function FinalCta({ isAuthed }: { isAuthed: boolean }) {
  return (
    <section id="pricing" className="scroll-mt-24 pb-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <RevealOnScroll>
          <div className="gradient-brand relative overflow-hidden rounded-2xl px-6 py-14 text-center text-white shadow-glow sm:px-10 sm:py-16">
            <GlowBackdrop tone="light" />
            <GridMesh />
            <div className="relative z-10">
              <h2 className="mx-auto max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
                جاهز تشغّل مصنعك؟
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">
                مجاني بالكامل خلال الفترة التجريبية — الأسعار التفصيلية قريبًا. أنشئ حسابك
                وحوّل أول فيديو لريلز جاهزة في دقائق.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                {isAuthed ? (
                  <LightCta href="/overview" className="px-7 py-3 text-base">
                    دخول للوحة التحكم
                    <ArrowLeft className="h-4 w-4" />
                  </LightCta>
                ) : (
                  <>
                    <LightCta href="/login?mode=signup" className="px-7 py-3 text-base">
                      ابدأ مجانًا الآن
                      <ArrowLeft className="h-4 w-4" />
                    </LightCta>
                    <GlassCta href="/login" className="px-7 py-3 text-base">
                      تسجيل الدخول
                    </GlassCta>
                  </>
                )}
              </div>
            </div>
          </div>
        </RevealOnScroll>
      </div>
    </section>
  )
}
