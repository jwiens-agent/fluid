/**
 * `IssuesPanel.tsx`: lists all issues of the last calculation, system-level
 * first; clicking one selects its object (section 6 of `docs/PLAN.md`).
 * Messages are shown verbatim.
 */
import { useMemo } from 'react'
import type { Issue } from '../model/schema'
import { OPEN_END_MESSAGE, openEnds, useShownResult } from './issues'
import { viewOf } from '../model/views'
import { useFluidStore } from '../store'
import './results.css'

type Row = { severity: 'error' | 'warning'; issue: Issue }

export function orderIssues(errors: Issue[], warnings: Issue[]): Row[] {
  const rows: Row[] = [
    ...errors.map((issue) => ({ severity: 'error' as const, issue })),
    ...warnings.map((issue) => ({ severity: 'warning' as const, issue })),
  ]
  // Stable sort: system-level first, then errors before warnings in engine order.
  const rank = (r: Row) => (r.issue.object_id === null ? 0 : 1)
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map((x) => x.r)
}

export function IssuesPanel() {
  const result = useShownResult()
  const storeSelect = useFluidStore((s) => s.select)
  const view = useFluidStore((s) => s.view)
  const setView = useFluidStore((s) => s.setView)
  const doc = useFluidStore((s) => s.doc)
  const exists = (id: string) =>
    doc.components.some((c) => c.id === id) ||
    doc.nodes.some((n) => n.id === id) ||
    doc.pipes.some((p) => p.id === id) ||
    viewOf(doc, id) !== null
  /** Select `id`; an object that lives only in the other view switches to that view first (R20). */
  const select = (id: string) => {
    const where = viewOf(doc, id)
    if (where !== null && where !== 'both' && where !== view) setView(where)
    storeSelect(id)
  }

  const drawing = useMemo(() => openEnds(doc), [doc])
  const drawingPipes = new Set(drawing.map((o) => o.pipeId))
  const drawingGroup =
    drawing.length > 0 ? (
      <section className="issues-group" data-testid="issues-drawing">
        <h3 className="issues-group-title">Drawing</h3>
        <ul className="issues-list">
          {drawing.map((o) => (
            <li key={`${o.pipeId}.${o.end}`} className="issue error" data-severity="error" data-drawing="open-end">
              <button type="button" className="issue-button" onClick={() => select(o.pipeId)}>
                <span className="issue-badge error">error</span> <code className="issue-object">{o.pipeId}</code>{' '}
                <span className="issue-message">
                  {OPEN_END_MESSAGE} (end {o.end})
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    ) : null

  if (!result) {
    return (
      <div className="issues-panel">
        {drawingGroup}
        <div className="issues-empty">No calculation yet. Press Calculate.</div>
      </div>
    )
  }
  // The engine's pipe_open_end for a pipe already listed under Drawing is not shown twice.
  const rows = orderIssues(result.errors, result.warnings).filter(
    (r) => !(r.issue.code === 'pipe_open_end' && r.issue.object_id !== null && drawingPipes.has(r.issue.object_id)),
  )
  if (rows.length === 0 && !drawingGroup) {
    return <div className="issues-panel issues-empty">No issues.</div>
  }
  return (
    <div className="issues-panel">
      {drawingGroup}
      <ul className="issues-list">
        {rows.map(({ severity, issue }, i) => {
          const id = issue.object_id
          const body = (
            <>
              <span className={`issue-badge ${severity}`}>{severity}</span>{' '}
              {id !== null && <code className="issue-object">{id}</code>}{' '}
              <span className="issue-message">{issue.message}</span>
            </>
          )
          return (
            <li key={i} className={`issue ${severity}`} data-severity={severity}>
              {id !== null && exists(id) ? (
                <button type="button" className="issue-button" onClick={() => select(id)}>
                  {body}
                </button>
              ) : (
                <div className="issue-button static">{body}</div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
