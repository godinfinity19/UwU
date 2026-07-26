'use client'

import { useFormStatus } from 'react-dom'
import { Loader2 } from 'lucide-react'

/**
 * Submit button that shows a spinner while the server action is pending.
 * `.btn-pop` is the spec's primary action (Action Blue pill, weight 400,
 * scale(0.95) on press); the padding keeps it on a 44px touch target.
 */
export function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop inline-flex min-h-[44px] items-center justify-center gap-2 px-6 py-3 text-base"
    >
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}
