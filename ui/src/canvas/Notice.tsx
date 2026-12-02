/**
 * `Notice.tsx`: the transient canvas message for refusals (PLAN 16.2). The
 * store holds the text; this component clears it after 4 s.
 */
import { useEffect } from 'react'
import { useFluidStore } from '../store'
import './canvas.css'

export const NOTICE_MS = 4000

export function Notice() {
  const notice = useFluidStore((s) => s.notice)
  useEffect(() => {
    if (notice === null) return
    const t = setTimeout(() => useFluidStore.getState().showNotice(null), NOTICE_MS)
    return () => clearTimeout(t)
  }, [notice])
  if (notice === null) return null
  return (
    <div className="canvas-notice" role="status" data-testid="canvas-notice">
      {notice}
    </div>
  )
}
