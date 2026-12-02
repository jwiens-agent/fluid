/**
 * `JsonView.tsx`: read-only `<pre>` of the editor store's `doc` (the v2
 * document, exactly what autosave, files and Calculate use), pretty-printed
 * and updated live, with a Copy button (PLAN 16.2, P2-T9 AC4).
 */
import { useMemo, useState } from 'react'
import { useFluidStore } from '../store'

export function JsonView() {
  const doc = useFluidStore((s) => s.doc)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const text = useMemo(() => JSON.stringify(doc, null, 2), [doc])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('copied')
    } catch {
      setCopied('failed')
    }
  }

  return (
    <div className="json-view">
      <button type="button" onClick={copy}>
        Copy
      </button>
      <span role="status" className="json-copy-status">
        {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : ''}
      </span>
      <pre aria-label="System description JSON" data-testid="json-output">
        {text}
      </pre>
    </div>
  )
}
