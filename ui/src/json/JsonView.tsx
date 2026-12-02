/**
 * `JsonView.tsx`: read-only `<pre>` of `JSON.stringify(serialize(...))`,
 * updated live, with a Copy button (section 6 of `docs/PLAN.md`).
 */
import { useMemo, useState } from 'react'
import { serialize } from '../model/serialize'
import { useFluidStore } from '../store'

export function JsonView() {
  const nodes = useFluidStore((s) => s.nodes)
  const edges = useFluidStore((s) => s.edges)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const text = useMemo(() => JSON.stringify(serialize(nodes, edges), null, 2), [nodes, edges])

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
