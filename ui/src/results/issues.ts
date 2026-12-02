/**
 * Helpers that attach a `CalculationResult`'s issues to drawing objects by id
 * (section 2.5 of `docs/PLAN.md`). Pure lookup, no calculation.
 */
import { useMemo } from 'react'
import type { CalculationResult, ErrorCode, Issue, ObjectResult, WarningCode } from '../model/schema'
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

/** Result entry and issues of one object, from the store. */
export function useObjectResult(id: string): { result: ObjectResult | undefined; issues: ObjectIssues } {
  const calc = useFluidStore((s) => s.result)
  return useMemo(
    () => ({ result: calc?.results[id], issues: issuesFor(calc, id) }),
    [calc, id],
  )
}
