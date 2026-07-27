'use client'

import { useFormState } from 'react-dom'
import { Sparkles, Youtube } from 'lucide-react'
import { SubmitButton } from '@/components/submit-button'
import { Card, CardBody } from '@/components/ui'
import { startClipJob, processLatest, type ActionState } from './actions'

function Feedback({ state }: { state: ActionState }) {
  if (!state) return null
  return (
    <p className={`mt-3 text-sm ${state.ok ? 'text-success' : 'text-danger'}`}>{state.message}</p>
  )
}

export function PipelineControls({ connected }: { connected: boolean }) {
  const [clipState, clipAction] = useFormState(startClipJob, null)
  const [latestState, latestAction] = useFormState(processLatest, null)

  return (
    <div className="grid gap-6 md:grid-cols-2">
      {/* Process the channel's latest landscape video */}
      <Card>
        <CardBody>
          <div className="mb-3 flex items-center gap-3">
            {/* Icon wells carry a gradient, not a flat wash — here the info half. */}
            <span className="bg-gradient-info flex h-10 w-10 items-center justify-center rounded-button text-white shadow-glow">
              <Sparkles className="h-5 w-5" />
            </span>
            <h3 className="font-display text-lg font-semibold text-fg">أحدث فيديو من قناتك</h3>
          </div>
          <p className="mb-6 text-base text-muted">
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
          <div className="mb-3 flex items-center gap-3">
            {/* …and here the violet half, so the accent pair reads across the row. */}
            <span className="bg-gradient-brand flex h-10 w-10 items-center justify-center rounded-button text-white">
              <Youtube className="h-5 w-5" />
            </span>
            <h3 className="font-display text-lg font-semibold text-fg">من رابط محدّد</h3>
          </div>
          <p className="mb-6 text-base text-muted">
            الصق رابط فيديو يوتيوب أفقي وابدأ التشغيل — القص بياخد حوالي ١٥ دقيقة، ولو الفيديو اتقطّع
            قبل كده هيتقص من جديد عادي.
          </p>
          <form action={clipAction}>
            <div className="flex flex-col gap-3 sm:flex-row">
              {/* The paste-link field: .input-base (radius 24, 44px min) paired with
                  the violet .btn-pop that SubmitButton renders. */}
              <input
                name="url"
                type="url"
                dir="ltr"
                placeholder="https://www.youtube.com/watch?v=..."
                className="input-base ltr min-w-0 flex-1"
              />
              <SubmitButton>ابدأ</SubmitButton>
            </div>
            <Feedback state={clipState} />
          </form>
        </CardBody>
      </Card>

      {!connected && (
        // Status reads as a glowing dot beside quiet text — never a coloured fill.
        <div className="card flex items-center gap-3 px-[22px] py-4 text-base text-fg md:col-span-2">
          <span
            aria-hidden
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-fill ring-4 ring-warning-fill/20"
          />
          ملاحظة: لازم تربط n8n من صفحة «الاتصال والحسابات» قبل التشغيل.
        </div>
      )}
    </div>
  )
}
