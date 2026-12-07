/** Toolbar "Show results" button (PLAN 37.2 / 44.3). Reads and writes `usePrefs.showResults`. */
import { usePrefs } from './prefs'
import './prefs.css'

export function ResultsToggle() {
  const showResults = usePrefs((s) => s.showResults)
  const setPref = usePrefs((s) => s.setPref)
  return (
    <button
      type="button"
      className={showResults ? 'results-toggle active' : 'results-toggle'}
      aria-pressed={showResults}
      onClick={() => setPref('showResults', !showResults)}
    >
      Show results
    </button>
  )
}
