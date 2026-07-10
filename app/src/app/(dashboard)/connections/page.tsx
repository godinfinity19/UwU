import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, PageHeader, SectionTitle } from '@/components/ui'
import { FadeIn, Stagger, StaggerItem } from '@/components/motion/primitives'
import { PLATFORM_LABELS, PLATFORMS } from '@/lib/constants'
import { N8nConnectForm } from './n8n-connect-form'

export const dynamic = 'force-dynamic'

const PLATFORM_EMOJI: Record<string, string> = {
  youtube: '▶️',
  tiktok: '🎵',
  facebook: '📘',
}

export default async function ConnectionsPage() {
  const supabase = createSupabaseServerClient()
  const { data: n8n } = await supabase.from('n8n_connections').select('*').maybeSingle()

  return (
    <div>
      <FadeIn>
        <PageHeader
          title="الاتصال والحسابات"
          description="اربط سيرفر n8n الخاص بيك وحساباتك على المنصات."
        />
      </FadeIn>

      <div className="space-y-4">
        <FadeIn delay={0.05}>
          <N8nConnectForm connection={n8n} />
        </FadeIn>

        <FadeIn delay={0.12}>
          <Card>
            <CardBody className="space-y-3">
              <SectionTitle>حسابات المنصات</SectionTitle>
              <p className="text-sm text-muted">
                ربط الحسابات للنشر التلقائي بيتفعّل في المرحلة 3.
              </p>
              <Stagger className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {PLATFORMS.map((platform) => (
                  <StaggerItem key={platform}>
                    <div className="flex items-center justify-between rounded-lg border border-border p-4">
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{PLATFORM_EMOJI[platform]}</span>
                        <span className="text-sm font-semibold">{PLATFORM_LABELS[platform]}</span>
                      </div>
                      <button
                        type="button"
                        disabled
                        className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted opacity-70"
                      >
                        المرحلة 3
                      </button>
                    </div>
                  </StaggerItem>
                ))}
              </Stagger>
            </CardBody>
          </Card>
        </FadeIn>
      </div>
    </div>
  )
}
