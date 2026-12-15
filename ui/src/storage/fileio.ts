/**
 * `fileio.ts`: Save to file and Open file (PLAN E18, 16.15, P2-T16).
 *
 * - Save: downloads `fluid-drawing.json` = `JSON.stringify(doc, null, 2) + "\n"`,
 *   always a version 4 document (opened v1, v2 and v3 files were migrated on open).
 * - Open: parse JSON, `parseDrawing` (migrates v1, v2 and v3 to v4, validates), and only then ask
 *   for confirmation. A file that will be refused never triggers a prompt.
 *   Confirmed files go in with `loadDocument` (one undo step).
 */
import { create } from 'zustand'
import { parseDrawing } from '../model/checkDrawing'
import { useFluidStore } from '../store'

export const SAVE_FILE_NAME = 'fluid-drawing.json'

export const replaceConfirm = (fileName: string): string =>
  `Replace the current drawing with ${fileName}?`

/** Readable error from the last refused file, shown by `DrawingMenu`. */
export const useFileError = create<{
  message: string | null
  setMessage: (message: string | null) => void
}>((set) => ({ message: null, setMessage: (message) => set({ message }) }))

/** The exact text written by "Save to file". */
export function drawingFileText(): string {
  return JSON.stringify(useFluidStore.getState().doc, null, 2) + '\n'
}

/** Download the current drawing as pretty JSON. */
export function saveToFile(): void {
  const blob = new Blob([drawingFileText()], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = SAVE_FILE_NAME
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}

export type OpenResult =
  { status: 'loaded' } | { status: 'cancelled' } | { status: 'refused'; message: string }

/** Open a drawing file. Never changes the drawing unless the user confirms a valid file. */
export async function openDrawingFile(file: File): Promise<OpenResult> {
  const setMessage = useFileError.getState().setMessage
  setMessage(null)
  const refuse = (message: string): OpenResult => {
    setMessage(message)
    return { status: 'refused', message }
  }
  let text: string
  try {
    text = await readText(file)
  } catch {
    return refuse(`${file.name} could not be read.`)
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return refuse(`${file.name} is not a drawing file: it is not valid JSON.`)
  }
  // Engine examples carry no geometry check, so Open re-routes a pipe or duct that is off its connectors.
  const r = parseDrawing(json, { repairRoutes: true })
  if (r.ok === false) return refuse(`${file.name} was not opened: ${r.message}`)
  if (!window.confirm(replaceConfirm(file.name))) return { status: 'cancelled' }
  useFluidStore.getState().loadDocument(r.doc)
  return { status: 'loaded' }
}
