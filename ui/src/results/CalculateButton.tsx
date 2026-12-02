/**
 * `CalculateButton.tsx`: sends the current drawing to the engine and stores
 * the result. Disabled while `invalidFields` is non-empty or a calculation is
 * running (section 6 of `docs/PLAN.md`). Also shows the status line and the
 * "engine not reachable" banner.
 */
import { calculate, CalculateError, ENGINE_UNREACHABLE_MESSAGE } from '../api/client'
import { serialize } from '../model/serialize'
import { useFluidStore } from '../store'
import './results.css'

export async function runCalculation(): Promise<void> {
  const store = useFluidStore.getState()
  const sent = serialize(store.nodes, store.edges)
  const sentJson = JSON.stringify(sent)
  store.setCalcState({ state: 'running' })
  try {
    const result = await calculate(sent)
    const now = useFluidStore.getState()
    // The drawing changed while the engine was working: the result is stale.
    if (JSON.stringify(serialize(now.nodes, now.edges)) !== sentJson) {
      now.setCalcState({ state: 'idle' })
      return
    }
    now.setResult(result)
    now.setCalcState({ state: 'idle' })
  } catch (e) {
    const now = useFluidStore.getState()
    now.setResult(null)
    now.setCalcState({
      state: 'error',
      message: e instanceof CalculateError ? e.message : ENGINE_UNREACHABLE_MESSAGE,
    })
  }
}

function statusText(running: boolean, result: ReturnType<typeof useFluidStore.getState>['result']): string {
  if (running) return 'Calculating…'
  if (!result) return ''
  const w = result.warnings.length
  const warn = w ? `, ${w} warning${w === 1 ? '' : 's'}` : ''
  if (result.status === 'ok') return `Calculated${warn}`
  const e = result.errors.length
  return `${e} error${e === 1 ? '' : 's'}${warn} — see the Issues tab`
}

export function CalculateButton() {
  const blocked = useFluidStore((s) => Object.keys(s.invalidFields).length > 0)
  const calc = useFluidStore((s) => s.calc)
  const result = useFluidStore((s) => s.result)
  const running = calc.state === 'running'
  const text = statusText(running, result)

  return (
    <>
      <button
        type="button"
        className="calculate-button"
        disabled={blocked || running}
        title={blocked ? 'Fix the invalid fields in the Inspector first' : undefined}
        onClick={() => void runCalculation()}
      >
        Calculate
      </button>
      <span className="calc-status" role="status" aria-live="polite">
        {text}
      </span>
      {calc.state === 'error' && (
        <div role="alert" className="engine-banner">
          {calc.message ?? ENGINE_UNREACHABLE_MESSAGE}
        </div>
      )}
    </>
  )
}
