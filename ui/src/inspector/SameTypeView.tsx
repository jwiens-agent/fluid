/**
 * `SameTypeView.tsx`: multi-edit of one component type (SPEC R13, PLAN 28,
 * 60.3). Shown when two or more selected objects are all components of one
 * type: boilers, chillers, Direct load coils, or rooms (Airside view). Each
 * field shows the shared value, or an empty "mixed" field. One committed edit
 * sets the value on every selected component as one undo step; invalid drafts
 * are never committed and keep Calculate disabled (commit on Enter or blur
 * only, `useDraftField`). Name and id are not shown.
 */
import { useFluidStore } from '../store'
import type { AirflowMode, CoilMode, SystemDescription } from '../model/schema'
import { AIRFLOW_MODES } from '../model/schema'
import { viewDoc } from '../model/views'
import { deleteSelectionGuarded } from '../canvas/deleteGuard'
import { ColorRow } from './ColorRow'
import { ConnectorsGroup } from './ConnectorsGroup'
import { usePrefs } from '../prefs/prefs'
import { UNIT_LABEL, inputText } from '../units/units'
import { useDraftField } from './useDraftField'
import { FIELD_QUANTITY, fieldKey, validateField, type NumericField } from './validation'
import { AIRFLOW_HINT, AIRFLOW_MODE_LABEL } from './airflowText'
import './inspector.css'

type CompType = 'boiler' | 'chiller' | 'coil' | 'room'

/** The components of `ids` in a view document, or null when any id is not a component. */
function viewComponents(doc: SystemDescription, ids: readonly string[]) {
  const all = doc.components as unknown as { id: string; type: CompType; parameters: Record<string, unknown> }[]
  const found = ids.map((id) => all.find((x) => x.id === id))
  return found.every((c) => c !== undefined) ? (found as NonNullable<(typeof found)[number]>[]) : null
}

/** The shared component type of `ids`, or null if any id is not a component or the types differ. */
export function sameComponentType(doc: SystemDescription, ids: readonly string[]): CompType | null {
  const comps = viewComponents(doc, ids)
  if (!comps || comps.length === 0) return null
  return comps.every((c) => c.type === comps[0].type) ? comps[0].type : null
}

/** True when `ids` are coils of both types, Direct load and Air side (a mixed selection, 60.3). */
export function mixedCoilTypes(doc: SystemDescription, ids: readonly string[]): boolean {
  const comps = viewComponents(doc, ids)
  if (!comps) return false
  const types = new Set(comps.filter((c) => c.type === 'coil').map((c) => c.parameters.coil_type))
  return types.size > 1
}

/** True when any of `ids` is an Air side coil: such a selection is never edited together (60.3). */
export function hasAirSideCoil(doc: SystemDescription, ids: readonly string[]): boolean {
  const comps = viewComponents(doc, ids)
  if (!comps) return false
  return comps.some((c) => c.type === 'coil' && c.parameters.coil_type === 'air_side')
}

interface MultiNumberFieldProps {
  ids: string[]
  field: NumericField
  label: string
  values: (number | undefined)[]
  /** An empty draft is valid (Airflow): it clears the value. */
  optional?: boolean
  hint?: string
  onCommit: (value: number | undefined) => void
}

function MultiNumberField({ ids, field, label, values, optional, hint, onCommit }: MultiNumberFieldProps) {
  const units = usePrefs((s) => s.units)
  const mixed = values.some((v) => v !== values[0])
  const key = fieldKey(`multi:${ids.join(',')}`, field)
  const inputId = `inspector-${key}`
  const first = values[0]
  const { error, inputProps } = useDraftField<number | undefined>({
    key,
    stored: mixed || first === undefined ? '' : inputText(FIELD_QUANTITY[field], first, units),
    parse: (text) => {
      // Untouched mixed field: "leave as is", not invalid.
      if (mixed && text.trim() === '') return { kind: 'skip' }
      if (optional && text.trim() === '') return { kind: 'ok', value: undefined }
      const r = validateField(field, text, units)
      return 'value' in r ? { kind: 'ok', value: r.value } : { kind: 'bad', message: r.message }
    },
    apply: (v) => {
      if (values.some((x) => x !== v)) onCommit(v)
    },
  })
  const describedBy = [error ? `${inputId}-error` : null, hint ? `${inputId}-hint` : null].filter(Boolean).join(' ')

  return (
    <div className="inspector-field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        placeholder={mixed ? 'mixed' : undefined}
        aria-invalid={error !== null}
        aria-describedby={describedBy || undefined}
        {...inputProps}
      />
      {hint && (
        <div id={`${inputId}-hint`} className="field-hint">
          {hint}
        </div>
      )}
      {error && (
        <div id={`${inputId}-error`} role="alert" className="field-error">
          {error}
        </div>
      )}
    </div>
  )
}

const PLURAL: Record<CompType, string> = { boiler: 'boilers', coil: 'coils', chiller: 'chillers', room: 'rooms' }

export function SameTypeView({ ids }: { ids: string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const units = usePrefs((s) => s.units)
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  const setAirflowMode = useFluidStore((s) => s.setRoomAirflowMode)
  const setAirflow = useFluidStore((s) => s.setRoomAirflow)
  const shown = viewDoc(doc, view) as unknown as SystemDescription
  const type = sameComponentType(shown, ids)
  const comps = viewComponents(shown, ids)
  if (type === null || comps === null || comps.length === 0) return null

  const colours = new Set(comps.map((c) => (c as { color?: string }).color))
  const colour = colours.size === 1 ? [...colours][0] : null
  const P = comps.map((c) => c.parameters)

  const supply = type === 'boiler' || type === 'chiller' ? P.map((p) => p.supply_temp_f as number) : []
  const coils = type === 'coil' ? P.filter((p) => p.coil_type === 'direct_load') : []
  const rooms = type === 'room' ? P : []
  const modeOf = (list: Record<string, unknown>[]) => {
    const modes = new Set(list.map((p) => p.mode))
    return modes.size === 1 ? ([...modes][0] as CoilMode) : 'mixed'
  }
  const sharedMode = modeOf(type === 'room' ? rooms : coils)
  const modeSelect = (htmlId: string, labels: Record<CoilMode, string>) => (
    <div className="inspector-field">
      <label htmlFor={htmlId}>Mode</label>
      <select id={htmlId} value={sharedMode} onChange={(e) => updateMany(ids, { mode: e.target.value as CoilMode })}>
        {sharedMode === 'mixed' && (
          <option value="mixed" disabled>
            mixed
          </option>
        )}
        <option value="heating">{labels.heating}</option>
        <option value="cooling">{labels.cooling}</option>
      </select>
    </div>
  )

  const airflowModes = new Set(rooms.map((p) => (p.airflow_mode as AirflowMode | undefined) ?? 'calculated'))
  const sharedAirflowMode = airflowModes.size === 1 ? [...airflowModes][0] : 'mixed'
  const u = UNIT_LABEL[units]

  return (
    <div className="inspector">
      <h2 className="inspector-title" data-testid="inspector-multi">
        {comps.length} {PLURAL[type]} selected
      </h2>
      <ColorRow ids={ids} current={colour} />
      {(type === 'boiler' || type === 'chiller') && (
        <MultiNumberField
          ids={ids}
          field="supply_temp_f"
          label={`Supply temperature (${u.temp})`}
          values={supply}
          onCommit={(v) => v !== undefined && updateMany(ids, { supply_temp_f: v })}
        />
      )}
      {type === 'coil' && coils.length === comps.length && (
        <>
          <MultiNumberField
            ids={ids}
            field="load_btu_hr"
            label={`Load (${u.load})`}
            values={coils.map((p) => p.load_btu_hr as number)}
            onCommit={(v) => v !== undefined && updateMany(ids, { load_btu_hr: v })}
          />
          <MultiNumberField
            ids={ids}
            field="dt_f"
            label={`Design dT (${u.deltaT})`}
            values={coils.map((p) => p.dt_f as number)}
            onCommit={(v) => v !== undefined && updateMany(ids, { dt_f: v })}
          />
          {modeSelect('inspector-multi-mode', { heating: 'heating', cooling: 'cooling' })}
        </>
      )}
      {type === 'room' && (
        <>
          {modeSelect('inspector-multi-mode', { heating: 'Heating', cooling: 'Cooling' })}
          <MultiNumberField
            ids={ids}
            field="load_btu_hr"
            label={`Sensible load (${u.load})`}
            values={rooms.map((p) => p.load_btu_hr as number)}
            onCommit={(v) => v !== undefined && updateMany(ids, { load_btu_hr: v })}
          />
          <MultiNumberField
            ids={ids}
            field="setpoint_f"
            label={`Room setpoint (${u.temp})`}
            values={rooms.map((p) => p.setpoint_f as number)}
            onCommit={(v) => v !== undefined && updateMany(ids, { setpoint_f: v })}
          />
          <div className="inspector-field">
            <label htmlFor="inspector-multi-airflow-mode">Airflow mode</label>
            <select
              id="inspector-multi-airflow-mode"
              value={sharedAirflowMode}
              onChange={(e) => setAirflowMode(ids, e.target.value as AirflowMode)}
            >
              {sharedAirflowMode === 'mixed' && (
                <option value="mixed" disabled>
                  mixed
                </option>
              )}
              {AIRFLOW_MODES.map((m) => (
                <option key={m} value={m}>
                  {AIRFLOW_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </div>
          {sharedAirflowMode === 'user' && (
            <MultiNumberField
              ids={ids}
              field="airflow_cfm"
              label={`Airflow (${u.airFlow})`}
              values={rooms.map((p) => p.airflow_cfm as number | undefined)}
              optional
              hint={AIRFLOW_HINT}
              onCommit={(v) => setAirflow(ids, v)}
            />
          )}
        </>
      )}
      <ConnectorsGroup ids={ids} />
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}
