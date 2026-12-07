/**
 * Results and issues of one object, as shown in the Inspector (section 6 of
 * `docs/PLAN.md`). Display only: every number is formatted from the engine's
 * raw value, in the chosen units and decimals (always every row, R16.3).
 */
import { resultRows, useDisplayOptions } from './format'
import { useObjectResult } from './issues'
import './results.css'

export function ObjectResults({ id }: { id: string }) {
  const { result, issues } = useObjectResult(id)
  const opts = useDisplayOptions()
  return (
    <>
      {result && (
        <section className="object-results" aria-label="Results">
          <h3>Results</h3>
          <dl>
            {resultRows(result, opts).map(([k, v]) => (
              <div key={k} className="object-results-row">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {(issues.errors.length > 0 || issues.warnings.length > 0) && (
        <section className="object-issues" aria-label="Issues">
          <h3>Issues</h3>
          <ul>
            {issues.errors.map((i, n) => (
              <li key={`e${n}`} className="issue error">
                <span className="issue-badge error">error</span> {i.message}
              </li>
            ))}
            {issues.warnings.map((i, n) => (
              <li key={`w${n}`} className="issue warning">
                <span className="issue-badge warning">warning</span> {i.message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
