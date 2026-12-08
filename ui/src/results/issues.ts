/**
 * Helpers that attach a `CalculationResult`'s issues to drawing objects by id
 * (section 2.5 of `docs/PLAN.md`). Pure lookup, no calculation.
 */
import { useMemo } from 'react'
import type {
  CalculationResult,
  ErrorCode,
  GridPoint,
  IssueCode,
  Issue,
  AnyObjectResult,
  SystemDescription,
  WarningCode,
} from '../model/schema'
import { messageInUnits } from '../units/messages'
import { usePrefs } from '../prefs/prefs'
import { useFluidStore } from '../store'

export interface ObjectIssues {
  errors: Issue<ErrorCode>[]
  warnings: Issue<WarningCode>[]
}

const NONE: ObjectIssues = { errors: [], warnings: [] }

export function issuesFor(result: CalculationResult | null, id: string): ObjectIssues {
  if (!result) return NONE
  const errors = result.errors.filter((i) => i.object_id === id)
  const warnings = result.warnings.filter((i) => i.object_id === id)
  return errors.length || warnings.length ? { errors, warnings } : NONE
}

/** The outline class for an object: errors win over warnings. */
export function issueClass(i: ObjectIssues): '' | 'has-error' | 'has-warning' {
  return i.errors.length ? 'has-error' : i.warnings.length ? 'has-warning' : ''
}

/** Tooltip text: every message of the object, one per line. */
export function issueTooltip(i: ObjectIssues): string | undefined {
  const all = [...i.errors, ...i.warnings].map((x) => x.message)
  return all.length ? all.join('\n') : undefined
}

/**
 * The store's `result` with every issue message shown in the chosen units.
 * In IP it is the store's own reference; in SI only the messages change.
 */
export function useShownResult(): CalculationResult | null {
  const result = useFluidStore((s) => s.result)
  const units = usePrefs((s) => s.units)
  return useMemo(() => {
    if (!result || units === 'ip') return result
    const conv = <C extends IssueCode>(i: Issue<C>): Issue<C> => ({ ...i, message: messageInUnits(i.message, units) })
    return { ...result, errors: result.errors.map(conv), warnings: result.warnings.map(conv) }
  }, [result, units])
}

/** Result entry and issues of one object, from the store. */
export function useObjectResult(id: string): { result: AnyObjectResult | undefined; issues: ObjectIssues } {
  const calc = useShownResult()
  return useMemo(
    () => ({ result: calc?.results[id], issues: issuesFor(calc, id) }),
    [calc, id],
  )
}

/** Tooltip of an open pipe end (SPEC R5, PLAN 16.8). */
export const OPEN_END_MESSAGE = 'Open end: connect it or delete the pipe'

export interface OpenEnd {
  pipeId: string
  end: 'a' | 'b'
  /** Grid point of the end (first or last route point). */
  point: GridPoint
}

/** Every pipe end without a connection, from the document alone (no engine). */
export function openEnds(doc: Pick<SystemDescription, 'pipes'>): OpenEnd[] {
  const out: OpenEnd[] = []
  for (const p of doc.pipes) {
    if (p.route.length === 0) continue
    if (!p.a) out.push({ pipeId: p.id, end: 'a', point: p.route[0] })
    if (!p.b) out.push({ pipeId: p.id, end: 'b', point: p.route[p.route.length - 1] })
  }
  return out
}
