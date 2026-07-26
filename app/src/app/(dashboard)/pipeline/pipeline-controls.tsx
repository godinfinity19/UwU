'use client'

import { useFormState } from 'react-dom'
import { Sparkles, Youtube } from 'lucide-react'
import { SubmitButton } from '@/components/submit-button'
import { Card, CardBody } from '@/components/ui'
import { startClipJob, processLatest, type ActionState } from './actions'

function Feedback({ state }: { state: ActionState }) {
  if (!state) return null
  return (
    <p className={`mt-2 text-sm ${state.ok ? 'text-success' : 'text-danger'}`}>{state.message}</p>
  )
}

export function PipelineControls({ connected }: { connected: boolean }) {
  const [clipState, clipAction] = useFormState(startClipJob, null)
  const [latestState, latestAction] = useFormState(processLatest, null)

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {/* Process the channel's latest landscape video */}
      <Card>
        <CardBody>
          <div className="mb-1 flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand ring-1 ring-inset ring-border">
              <Sparkles className="h-5 w-5" />
            </span>
            <h3 className="font-semibold text-fg">أحدث فيديو من قناتك</h3>
          </div>
          <p className="mb-4 text-sm text-muted">
            النظام يجيب آخر فيديو أفقي من قناتك تلقائيًا، يقصّه 3 مقاطع، ويحطها هنا كمسودات.
          </p>
          <form action={latestAction}>
            <SubmitButton>معالجة آخر فيديو</SubmitButton>
          </form>
          <Feedback state={latestState} />
        </CardBody>
      </Card>

      {/* Start from a specific URL */}
      <Card>
        <CardBody>
          <div className="mb-1 flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand ring-1 ring-inset ring-border">
              <Youtube className="h-5 w-5" />
            </span>
            <h3 className="font-semibold text-fg">من رابط محدّد</h3>
          </div>
          <p className="mb-4 text-sm text-muted">
            الصق رابط فيديو يوتيوب أفقي وابدأ التشغيل — القص بياخد حوالي ١٥ دقيقة، ولو الفيديو اتقطّع
            قبل كده هيتقص من جديد عادي.
          </p>
          <form action={clipAction}>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                name="url"
                type="url"
                dir="ltr"
                placeholder="https://www.youtube.com/watch?v=..."
                className="min-w-0 flex-1 rounded-lg input-glass px-3 py-2.5 text-sm text-fg outline-none transition focus:border-brand focus:ring-1 focus:ring-inset focus:ring-brand/40"
              />
              <SubmitButton>ابدأ</SubmitButton>
            </div>
            <Feedback state={clipState} />
          </form>
        </CardBody>
      </Card>

      {!connected && (
        <div className="rounded-xl border border-warning/20 bg-warning/10 px-4 py-3 text-sm font-medium text-warning md:col-span-2">
          ملاحظة: لازم تربط n8n من صفحة «الاتصال والحسابات» قبل التشغيل.
        </div>
      )}
    </div>
  )
}
