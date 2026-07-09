import Link from 'next/link'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Badge, Card, CardBody, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { Money } from '@/components/currency-provider'

export const dynamic = 'force-dynamic'

export default async function ToolsPage() {
  const supabase = createSupabaseServerClient()

  const [{ data: tools }, { data: scenarios }] = await Promise.all([
    supabase.from('tools').select('*').order('category', { ascending: true }),
    supabase.from('cost_scenarios').select('*').order('low', { ascending: true }),
  ])

  const grouped = groupByCategory(tools ?? [])

  return (
    <div>
      <PageHeader
        title="الأدوات والتكاليف"
        description="كل الأدوات اللازمة للمصنع + سيناريوهات الميزانية."
      />

      {scenarios && scenarios.length > 0 && (
        <div className="mb-8">
          <SectionTitle>سيناريوهات التكلفة</SectionTitle>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {scenarios.map((s) => (
              <Card key={s.id}>
                <CardBody>
                  <h3 className="font-semibold">{s.name}</h3>
                  {s.description && <p className="mt-1 text-xs text-muted">{s.description}</p>}
                  <p className="mt-3 text-lg font-bold text-brand">
                    <span className="ltr inline-block">
                      <Money amountUsd={s.low} /> – <Money amountUsd={s.high} />
                    </span>
                  </p>
                  <p className="text-xs text-muted">شهريًا</p>
                </CardBody>
              </Card>
            ))}
          </div>
        </div>
      )}

      <SectionTitle>الأدوات</SectionTitle>
      {!tools || tools.length === 0 ? (
        <EmptyState title="لا توجد أدوات بعد" description="طبّق ملف الـ seed لعرض قائمة الأدوات." />
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([category, items]) => (
            <div key={category}>
              <h3 className="mb-2 text-sm font-semibold text-muted">{category}</h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {items.map((tool) => (
                  <Link key={tool.id} href={`/tools/${tool.id}`}>
                    <Card className="h-full transition hover:-translate-y-0.5 hover:shadow-pop">
                      <CardBody className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-semibold">{tool.name}</h4>
                          <span className="whitespace-nowrap text-sm font-semibold text-brand">
                            {tool.price_low === 0 && tool.price_high === 0 ? (
                              <Badge tone="success">مجاني</Badge>
                            ) : (
                              <span className="ltr inline-block">
                                <Money amountUsd={tool.price_low ?? 0} />
                                {tool.price_high && tool.price_high !== tool.price_low ? (
                                  <>
                                    {' – '}
                                    <Money amountUsd={tool.price_high} />
                                  </>
                                ) : null}
                              </span>
                            )}
                          </span>
                        </div>
                        {tool.purpose && (
                          <p className="mt-1 line-clamp-2 text-xs text-muted">{tool.purpose}</p>
                        )}
                      </CardBody>
                    </Card>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function groupByCategory<T extends { category: string | null }>(items: T[]): Record<string, T[]> {
  return items.reduce<Record<string, T[]>>((acc, item) => {
    const key = item.category ?? 'أخرى'
    ;(acc[key] ??= []).push(item)
    return acc
  }, {})
}
