import { useEffect, useState } from 'react'

import { reloadOnce } from '@/lib/reload-once'

/**
 * Whether this page is on its way to opening itself again. `wanted` is read when the failure is first drawn: that the
 * page is from an earlier build, and holds nothing a fresh one would lose. False means the caller's own screen stands,
 * with its button, and no later change of `wanted` takes it away from the person reading it.
 */
export function useReloadOnce(wanted: boolean): boolean {
  const [isOpening, setOpening] = useState(wanted)
  useEffect(() => {
    if (isOpening && !reloadOnce()) setOpening(false)
  }, [isOpening])
  return isOpening
}
