/**
 * `resultText.ts` (P3.1-T1, PLAN 36): result cards and pipe labels keep a
 * constant 10 pt size on screen at every zoom. `.canvas` carries
 * `--result-scale` = 1 / zoom, written imperatively from React Flow's store
 * (no React state), and the CSS counter-scales the text with it.
 */
export const RESULT_FONT_PT = 10
/** 10 pt in CSS px. */
export const RESULT_FONT_PX = 40 / 3
export const RESULT_SCALE_VAR = '--result-scale'
/** Flow px from the pipe axis to the near edge of the label (PLAN 36.3). */
export const LABEL_GAP = 9

/** 1 / zoom; 1 for a zoom that is not a finite number > 0. */
export function resultScale(zoom: number): number {
  return Number.isFinite(zoom) && zoom > 0 ? 1 / zoom : 1
}

interface TransformState {
  transform: readonly [number, number, number]
}
interface TransformStore {
  getState(): TransformState
  subscribe(listener: (s: TransformState) => void): () => void
}

/**
 * Sets `--result-scale` on `el` now and on every zoom change; returns the
 * unsubscribe. A pan (same zoom) writes nothing.
 */
export function bindResultScale(el: HTMLElement, store: TransformStore): () => void {
  let last = store.getState().transform[2]
  el.style.setProperty(RESULT_SCALE_VAR, String(resultScale(last)))
  return store.subscribe((s) => {
    const zoom = s.transform[2]
    if (zoom === last) return
    last = zoom
    el.style.setProperty(RESULT_SCALE_VAR, String(resultScale(zoom)))
  })
}

/** Where the label of a pipe goes. `horizontal` is the arrow's segment orientation, null with no arrow. */
export function labelPlacement(
  spot: { x: number; y: number },
  horizontal: boolean | null,
): { x: number; y: number; textAnchor: 'middle' | 'start'; dominantBaseline: 'text-after-edge' | 'central' } {
  if (horizontal === false) {
    return { x: spot.x + LABEL_GAP, y: spot.y, textAnchor: 'start', dominantBaseline: 'central' }
  }
  return { x: spot.x, y: spot.y - LABEL_GAP, textAnchor: 'middle', dominantBaseline: 'text-after-edge' }
}
