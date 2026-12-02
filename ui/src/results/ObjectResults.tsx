/**
 * Results and issues of one object, as shown in the Inspector (section 6 of
 * `docs/PLAN.md`). Display only: every number is formatted from the engine's
 * raw value.
 */
import type { ObjectResult } from '../model/schema'
import {
  formatGpmUnit,
  formatLoadUnit,
  formatMassFlowUnit,
  formatTempUnit,
} from './format'
import { useObjectResult } from './issues'
import './results.css'

function rows(r: ObjectResult): [string, string][] {
  switch (r.kind) {
    case 'junction':
      return [
        ['Mass flow', formatMassFlowUnit(r.mass_flow_lb_hr)],
        ['Temperature', formatTempUnit(r.temp_f)],
      ]
    case 'pipe':
      return [
        ['Mass flow', formatMassFlowUnit(r.mass_flow_lb_hr)],
        ['Flow', formatGpmUnit(r.gpm)],
        ['Temperature', formatTempUnit(r.temp_f)],
      ]
    default:
      return [
        ['Mass flow', formatMassFlowUnit(r.mass_flow_lb_hr)],
        ['Flow', formatGpmUnit(r.gpm)],
        ['Inlet temperature', formatTempUnit(r.inlet_temp_f)],
        ['Outlet temperature', formatTempUnit(r.outlet_temp_f)],
        ['Load', formatLoadUnit(r.load_btu_hr)],
      ]
  }
}

export function ObjectResults({ id }: { id: string }) {
  const { result, issues } = useObjectResult(id)
  return (
    <>
      {result && (
        <section className="object-results" aria-label="Results">
          <h3>Results</h3>
          <dl>
            {rows(result).map(([k, v]) => (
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
