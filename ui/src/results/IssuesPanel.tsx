/**
 * `IssuesPanel.tsx`: lists all issues of the last calculation, system-level
 * first; clicking one selects its object (section 6 of `docs/PLAN.md`).
 * Messages are shown verbatim.
 */
import type { Issue } from '../model/schema'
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
  const result = useFluidStore((s) => s.result)
  const select = useFluidStore((s) => s.select)
  const doc = useFluidStore((s) => s.doc)
  const exists = (id: string) =>
    doc.components.some((c) => c.id === id) ||
    doc.nodes.some((n) => n.id === id) ||
    doc.pipes.some((p) => p.id === id)

  if (!result) {
    return <div className="issues-panel issues-empty">No calculation yet. Press Calculate.</div>
  }
  const rows = orderIssues(result.errors, result.warnings)
  if (rows.length === 0) {
    return <div className="issues-panel issues-empty">No issues.</div>
  }
  return (
    <div className="issues-panel">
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
