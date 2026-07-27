import type { Metadata } from 'next'
import { isSupabaseConfigured } from '@/lib/env'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import {
  Features,
  FinalCta,
  Footer,
  Hero,
  HowItWorks,
  MarketingNav,
  StatsBand,
} from '@/components/marketing'
import { GradientBackdrop } from '@/components/appearance/gradient-backdrop'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'مصنع الريلز — حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر',
  description:
    'الذكاء الاصطناعي يختار أفضل اللحظات، يقصّها 9:16 بجودة 1080، وينشرها على يوتيوب وفيسبوك وإنستجرام — تلقائيًا.',
}

/**
 * Public landing page. Signed-in visitors are NOT redirected away — they get a
 * "دخول للوحة التحكم" affordance instead, so the marketing page stays browsable.
 *
 * «Vision UI» (ADR-035): one continuous navy "space" canvas — the fixed cover
 * gradient painted by the body — with every section floating on it. Sections no
 * longer own a background band; separation comes from rhythm, from the gradient
 * `.card` surfaces inside them, and from the blurred accent blooms in the hero
 * and the closing panel. The nav is a frosted `.surface-chrome` bar over it all.
 */
export default async function HomePage() {
  const isAuthed = await getIsAuthenticated()

  return (
    <div className="relative overflow-x-clip">
      <GradientBackdrop />
      <MarketingNav isAuthed={isAuthed} />
      <main>
        <Hero isAuthed={isAuthed} />
        <HowItWorks />
        <Features />
        <StatsBand />
        <FinalCta isAuthed={isAuthed} />
      </main>
      <Footer />
    </div>
  )
}

/** Best-effort auth probe — a flaky Supabase call must never break the public page. */
async function getIsAuthenticated(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false
  try {
    const supabase = createSupabaseServerClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    return Boolean(user)
  } catch {
    return false
  }
}
