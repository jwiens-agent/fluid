/**
 * The pipe draft, the live L preview and the target highlight (PLAN 16.6).
 * Mounted by the Canvas inside the viewport portal, in flow px. Renders
 * nothing unless the pipe tool is active. Pointer events are off.
 *
 *  - draft: solid line through the committed points, a dot on the start;
 *  - preview: dashed line from the last point through `previewRoute` to the
 *    pointer, so it follows the pointer as an L;
 *  - target: a ring at the pointer's grid point, accent colour for a point
 *    that would be accepted, error colour for one the tool would refuse.
 */
import { GRID } from '../../model/defaults'
import { classify, previewRoute, type PipeDraft } from '../../model/pipeTool'
import type { GridPoint } from '../../model/schema'
import { selectViewDoc, useFluidStore } from '../../store'
import { routePath } from '../PipeLayer'

const px = (n: number): number => n * GRID

export function DraftLayer() {
  const tool = useFluidStore((s) => s.tool)
  const pointer = useFluidStore((s) => s.pointer)
  const doc = useFluidStore(selectViewDoc)
  const view = useFluidStore((s) => s.view)
  if (tool.kind !== 'pipe') return null
  const draft: PipeDraft | null = tool.draft
  const target = pointer ? classify(doc, pointer, view) : null

  let preview: GridPoint[] = []
  if (draft && pointer) {
    preview = [draft.points[draft.points.length - 1], ...previewRoute(draft, pointer)]
  }

  return (
    <svg
      className="draft-layer"
      data-testid="draft-layer"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: 1,
        height: 1,
        overflow: 'visible',
        pointerEvents: 'none',
      }}
    >
      {draft && draft.points.length >= 2 && (
        <path
          data-testid="draft-path"
          d={routePath(draft.points)}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {draft && (
        <circle
          data-testid="draft-start"
          cx={px(draft.points[0].x)}
          cy={px(draft.points[0].y)}
          r={4}
          fill="var(--accent)"
        />
      )}
      {preview.length >= 2 && (
        <path
          data-testid="draft-preview"
          d={routePath(preview)}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeDasharray="6 4"
          strokeLinejoin="round"
        />
      )}
      {target && (
        <circle
          data-testid="draft-target"
          data-refused={target.kind === 'refused' ? 'true' : 'false'}
          data-kind={target.kind}
          cx={px(pointer!.x)}
          cy={px(pointer!.y)}
          r={7}
          fill="none"
          stroke={target.kind === 'refused' ? 'var(--error)' : 'var(--accent)'}
          strokeWidth={2}
        />
      )}
    </svg>
  )
}
