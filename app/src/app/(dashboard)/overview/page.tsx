import Link from 'next/link'
import {
  CalendarClock,
  Clapperboard,
  Eye,
  Lightbulb,
  Wallet,
  Wrench,
} from 'lucide-react'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { KpiCard } from '@/components/kpi-card'
import { Money } from '@/components/currency-provider'
import { Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { CostBarChart } from '@/components/charts/cost-bar-chart'
import { FadeIn, Stagger, StaggerItem } from '@/components/motion/primitives'

export const dynamic = 'force-dynamic'

export default async function OverviewPage() {
  const supabase = createSupabaseServerClient()

  const [ideasRes, toolsRes, profileRes, scenariosRes] = await Promise.all([
    supabase.from('ideas').select('id', { count: 'exact', head: true }),
    supabase.from('tools').select('id', { count: 'exact', head: true }),
    supabase.from('content_profile').select('budget_monthly').maybeSingle(),
    supabase.from('cost_scenarios').select('name, low, high').order('low', { ascending: true }),
  ])

  const ideasCount = ideasRes.count ?? 0
  const toolsCount = toolsRes.count ?? 0
  const budget = profileRes.data?.budget_monthly ?? 0
  const scenarios = scenariosRes.data ?? []

  return (
    <div>
      <FadeIn>
        <PageHeader title="نظرة عامة" description="ملخص سريع للمصنع — كل رقم بيوصّلك لصفحته." />
      </FadeIn>

      <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StaggerItem>
          <KpiCard label="أفكار المحتوى" count={ideasCount} href="/ideas" icon={<Lightbulb className="h-5 w-5" />} tone="brand" />
        </StaggerItem>
        <StaggerItem>
          <KpiCard label="الأدوات المتاحة" count={toolsCount} href="/tools" icon={<Wrench className="h-5 w-5" />} tone="success" />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="الميزانية الشهرية"
            value={<Money amountUsd={budget} />}
            href="/profile"
            icon={<Wallet className="h-5 w-5" />}
            tone="warning"
          />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="مسودات في الانتظار"
            count={0}
            hint="يبدأ في المرحلة 2 — خط الإنتاج"
            href="/pipeline"
            icon={<Clapperboard className="h-5 w-5" />}
            tone="brand"
          />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="مجدول هذا الأسبوع"
            count={0}
            hint="يبدأ في المرحلة 3 — النشر"
            href="/calendar"
            icon={<CalendarClock className="h-5 w-5" />}
            tone="brand"
          />
        </StaggerItem>
        <StaggerItem>
          <KpiCard
            label="إجمالي المشاهدات"
            count={0}
            hint="يبدأ في المرحلة 3 — التحليلات"
            href="/analytics"
            icon={<Eye className="h-5 w-5" />}
            tone="success"
          />
        </StaggerItem>
      </Stagger>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <FadeIn delay={0.15} className="lg:col-span-2">
          <Card>
            <CardBody>
              <SectionTitle>مقارنة سيناريوهات التكلفة</SectionTitle>
              {scenarios.length > 0 ? (
                <CostBarChart data={scenarios} />
              ) : (
                <EmptyState title="لا توجد سيناريوهات بعد" description="طبّق ملف الـ seed لعرض التكاليف." />
              )}
            </CardBody>
          </Card>
        </FadeIn>

        <FadeIn delay={0.22}>
          <Card>
            <CardBody>
              <SectionTitle>ابدأ من هنا</SectionTitle>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link href="/profile" className="text-brand hover:underline">
                    ← املأ ملف المحتوى (النيتش، الهدف، الميزانية)
                  </Link>
                </li>
                <li>
                  <Link href="/settings" className="text-brand hover:underline">
                    ← اضبط الإعدادات (مستوى الأتمتة، المنصات)
                  </Link>
                </li>
                <li>
                  <Link href="/ideas" className="text-brand hover:underline">
                    ← اطّلع على أفكار المحتوى الجاهزة
                  </Link>
                </li>
                <li>
                  <Link href="/tools" className="text-brand hover:underline">
                    ← راجع الأدوات والتكاليف
                  </Link>
                </li>
              </ul>
            </CardBody>
          </Card>
        </FadeIn>
      </div>

      <FadeIn delay={0.3} className="mt-6 block">
        <Card>
          <CardBody>
            <SectionTitle>آخر النشاط</SectionTitle>
            <EmptyState
              title="لا يوجد نشاط بعد"
              description="أول ما يشتغل خط الإنتاج (المرحلة 2)، هتظهر هنا المهام والمسودات."
            />
          </CardBody>
        </Card>
      </FadeIn>
    </div>
  )
}
