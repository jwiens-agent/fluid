/** Component kind (R26.4), not the coil's Air side / Direct load field. */
import { isKindId, kindsForView, type KindId } from '../model/kinds'
import { useFluidStore } from '../store'

export function TypeField({ ids, type }: { ids: string[]; type: KindId }) {
  const view = useFluidStore((s) => s.view)
  const changeType = useFluidStore((s) => s.changeType)
  return (
    <div className="inspector-field">
      <label htmlFor="inspector-type">Type</label>
      <select id="inspector-type" value={type} onChange={(e) => {
        const next = e.target.value
        if (isKindId(next)) changeType(ids, next)
      }}>
        {kindsForView(view).map((kind) => <option key={kind.id} value={kind.id}>{kind.label}</option>)}
      </select>
    </div>
  )
}
