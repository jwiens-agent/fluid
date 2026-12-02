/**
 * `DrawingMenu.tsx`: "New drawing" with confirm, and the corrupted-data
 * notice (section 6 of `docs/PLAN.md`).
 */
import { useFluidStore } from '../store'
import { CORRUPTED_MESSAGE, cancelPendingSave, saveNow, useStorageNotice } from './persistence'

export const NEW_DRAWING_CONFIRM = 'Start a new drawing? The current drawing will be cleared.'

export function DrawingMenu() {
  const corrupted = useStorageNotice((s) => s.corrupted)
  const setCorrupted = useStorageNotice((s) => s.setCorrupted)
  const clearDrawing = useFluidStore((s) => s.clearDrawing)

  const newDrawing = () => {
    if (!window.confirm(NEW_DRAWING_CONFIRM)) return
    clearDrawing()
    cancelPendingSave()
    saveNow() // the empty drawing replaces the stored one immediately
    setCorrupted(false)
  }

  return (
    <div className="drawing-menu">
      <button type="button" onClick={newDrawing}>
        New drawing
      </button>
      {corrupted && (
        <div role="alert" className="storage-notice">
          <span>{CORRUPTED_MESSAGE}</span>{' '}
          <button type="button" onClick={() => setCorrupted(false)}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
