/**
 * `DrawingMenu.tsx`: "New drawing" with confirm, and the corrupted-data
 * notice (section 6 of `docs/PLAN.md`).
 */
import { useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useFluidStore } from '../store'
import { openDrawingFile, saveToFile, useFileError } from './fileio'
import { CORRUPTED_MESSAGE, cancelPendingSave, saveNow, useStorageNotice } from './persistence'

export const NEW_DRAWING_CONFIRM = 'Start a new drawing? The current drawing will be cleared.'

export function DrawingMenu() {
  const corrupted = useStorageNotice((s) => s.corrupted)
  const setCorrupted = useStorageNotice((s) => s.setCorrupted)
  const fileError = useFileError((s) => s.message)
  const setFileError = useFileError((s) => s.setMessage)
  const clearDrawing = useFluidStore((s) => s.clearDrawing)
  const fileInput = useRef<HTMLInputElement>(null)

  const newDrawing = () => {
    if (!window.confirm(NEW_DRAWING_CONFIRM)) return
    clearDrawing()
    cancelPendingSave()
    saveNow() // the empty drawing replaces the stored one immediately
    setCorrupted(false)
    setFileError(null)
  }

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // allows opening the same file again
    if (file) void openDrawingFile(file)
  }

  return (
    <div className="drawing-menu">
      <button type="button" onClick={newDrawing}>
        New drawing
      </button>
      <button type="button" onClick={saveToFile}>
        Save to file
      </button>
      <button type="button" onClick={() => fileInput.current?.click()}>
        Open file…
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        aria-label="Open drawing file"
        hidden
        onChange={onFile}
      />
      {fileError && (
        <div role="alert" className="storage-notice">
          <span>{fileError}</span>{' '}
          <button type="button" onClick={() => setFileError(null)}>
            Dismiss
          </button>
        </div>
      )}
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
