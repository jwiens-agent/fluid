/**
 * `client.ts`: POST a `SystemDescription` to `/api/v1/calculate` and return
 * the `CalculationResult` (section 6 of `docs/PLAN.md`).
 *
 * The engine answers 200, 422 and 413 with a `CalculationResult` body, so
 * all three are returned as results. Anything else (network failure, the Vite
 * proxy's 500/502/503/504 when the engine is down, a body that is not a
 * result) is thrown as a `CalculateError`.
 */
import type { CalculationResult } from '../model/schema'
import type { SystemDescription } from '../model/schemaV1'

export const CALCULATE_URL = '/api/v1/calculate'
export const ENGINE_UNREACHABLE_MESSAGE =
  'Engine not reachable — start it with `cargo run -p fluid-api`'

export class CalculateError extends Error {
  readonly kind: 'unreachable' | 'unexpected'
  constructor(kind: 'unreachable' | 'unexpected', message: string) {
    super(message)
    this.name = 'CalculateError'
    this.kind = kind
  }
}

function isResult(v: unknown): v is CalculationResult {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Record<string, unknown>
  return (
    (r.status === 'ok' || r.status === 'invalid') &&
    typeof r.results === 'object' &&
    r.results !== null &&
    Array.isArray(r.errors) &&
    Array.isArray(r.warnings)
  )
}

const unreachable = () => new CalculateError('unreachable', ENGINE_UNREACHABLE_MESSAGE)

export async function calculate(
  description: SystemDescription,
  signal?: AbortSignal,
): Promise<CalculationResult> {
  let res: Response
  try {
    res = await fetch(CALCULATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(description),
      signal,
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw unreachable()
  }

  if (res.status === 200 || res.status === 422 || res.status === 413) {
    let body: unknown
    try {
      body = await res.json()
    } catch {
      throw new CalculateError('unexpected', `The engine sent a reply that is not JSON (HTTP ${res.status}).`)
    }
    if (!isResult(body)) {
      throw new CalculateError('unexpected', `The engine sent an unexpected reply (HTTP ${res.status}).`)
    }
    return body
  }
  if (res.status >= 500) throw unreachable()
  throw new CalculateError('unexpected', `The engine sent an unexpected reply (HTTP ${res.status}).`)
}
