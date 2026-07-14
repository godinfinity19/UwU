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
import { LightPillarBackdrop } from '@/components/light-pillar/light-pillar-backdrop'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'مصنع الريلز — حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر',
  description:
    'الذكاء الاصطناعي يختار أفضل اللحظات، يقصّها 9:16 بجودة 1080، وينشرها على يوتيوب وفيسبوك وإنستجرام — تلقائيًا.',
}

/**
 * Public landing page. Signed-in visitors are NOT redirected away — they get a
 * "دخول للوحة التحكم" affordance instead, so the marketing page stays browsable.
 */
export default async function HomePage() {
  const isAuthed = await getIsAuthenticated()

  return (
    <div className="relative overflow-x-clip">
      <LightPillarBackdrop enabled />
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
