/**
 * `Inspector.tsx`: the selected object's id, editable name and parameters
 * (section 6 of `docs/PLAN.md`, PLAN 16.2). With several objects selected it
 * shows "N objects selected" (P2-T15 adds the colour row). After a
 * calculation it also shows the object's results and issues.
 *
 * Typed fields (name and numbers) keep a local draft and save only on Enter
 * or blur (`useDraftField`); an invalid draft is never stored, shows a message
 * and disables Calculate through `invalidFields`. `Details` is keyed on
 * `id + revision`, so the drafts re-sync after undo, redo and load.
 */
import { selectedObjectIds, useFluidStore } from '../store'
import { AIRFLOW_MODES, type AirflowMode, type CoilMode, type CoilType, type RoomParameters, type SystemDescription } from '../model/schema'
import { viewDoc } from '../model/views'
import { AirSideFields, ParamField } from './AirSideFields'
import { AIRFLOW_HINT, AIRFLOW_MODE_LABEL, TRANSFER_HINT } from './airflowText'
import { deleteSelectionGuarded } from '../canvas/deleteGuard'
import { ColorRow } from './ColorRow'
import { SameTypeView, hasAirSideCoil, sameComponentType } from './SameTypeView'
import type { PipeEnd } from '../model/schema'
import { ConnectorsGroup } from './ConnectorsGroup'
import { ObjectResults } from '../results/ObjectResults'
import './inspector.css'
import { usePrefs } from '../prefs/prefs'
import { UNIT_LABEL, inputText } from '../units/units'
import { useDraftField } from './useDraftField'
import { NAME_MAX_LENGTH, FIELD_QUANTITY, clampName, fieldKey, validateField, type NumericField } from './validation'

function endText(e: PipeEnd | undefined): string {
  if (!e) return 'open'
  return e.port ? `${e.id} ${e.port}` : e.id
}


interface NumberFieldProps {
  objectId: string
  field: NumericField
  label: string
  value: number
  onCommit: (value: number) => void
}

function NumberField({ objectId, field, label, value, onCommit }: NumberFieldProps) {
  const units = usePrefs((s) => s.units)
  const q = FIELD_QUANTITY[field]
  const key = fieldKey(objectId, field)
  const inputId = `inspector-${key}`
  const { error, inputProps } = useDraftField<number>({
    key,
    stored: inputText(q, value, units),
    parse: (text) => {
      const r = validateField(field, text, units)
      return 'value' in r ? { kind: 'ok', value: r.value } : { kind: 'bad', message: r.message }
    },
    apply: (v) => {
      if (v !== value) onCommit(v)
    },
  })

  return (
    <div className="inspector-field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        aria-invalid={error !== null}
        aria-describedby={error ? `${inputId}-error` : undefined}
        {...inputProps}
      />
      {error && (
        <div id={`${inputId}-error`} role="alert" className="field-error">
          {error}
        </div>
      )}
    </div>
  )
}

function NameField({ id, name }: { id: string; name: string }) {
  const rename = useFluidStore((s) => s.rename)
  const { inputProps } = useDraftField<string>({
    key: `${id}.name`,
    stored: name,
    parse: (text) => ({ kind: 'ok', value: clampName(text) }),
    apply: (v) => {
      if (v !== name) rename(id, v)
    },
  })
  return (
    <div className="inspector-field">
      <label htmlFor="inspector-name">Name</label>
      <input id="inspector-name" type="text" maxLength={NAME_MAX_LENGTH} {...inputProps} />
    </div>
  )
}

/** The room fields (PLAN 60.3, 67.5): Mode, load, setpoint, Airflow mode and, in User airflow mode only, Airflow. */
function RoomFields({ id, params }: { id: string; params: RoomParameters }) {
  const units = usePrefs((s) => s.units)
  const update = useFluidStore((s) => s.updateParameters)
  const setMode = useFluidStore((s) => s.setRoomAirflowMode)
  const setAirflow = useFluidStore((s) => s.setRoomAirflow)
  const u = UNIT_LABEL[units]
  const airflowMode = params.airflow_mode ?? 'calculated'
  return (
    <>
      <div className="inspector-field">
        <label htmlFor="inspector-mode">Mode</label>
        <select id="inspector-mode" value={params.mode} onChange={(e) => update(id, { mode: e.target.value as CoilMode })}>
          <option value="heating">Heating</option>
          <option value="cooling">Cooling</option>
        </select>
      </div>
      <ParamField
        objectId={id}
        field="load_btu_hr"
        label={`Sensible load (${u.load})`}
        value={params.load_btu_hr}
        onCommit={(v) => v !== undefined && update(id, { load_btu_hr: v })}
      />
      <ParamField
        objectId={id}
        field="setpoint_f"
        label={`Room setpoint (${u.temp})`}
        value={params.setpoint_f}
        onCommit={(v) => v !== undefined && update(id, { setpoint_f: v })}
      />
      <div className="inspector-field">
        <label htmlFor="inspector-airflow-mode">Airflow mode</label>
        <select
          id="inspector-airflow-mode"
          value={airflowMode}
          onChange={(e) => setMode([id], e.target.value as AirflowMode)}
        >
          {AIRFLOW_MODES.map((m) => (
            <option key={m} value={m}>
              {AIRFLOW_MODE_LABEL[m]}
            </option>
          ))}
        </select>
        {airflowMode === 'transfer' && <div className="field-hint">{TRANSFER_HINT}</div>}
      </div>
      {airflowMode === 'user' && (
        <ParamField
          objectId={id}
          field="airflow_cfm"
          label={`Airflow (${u.airFlow})`}
          value={params.airflow_cfm}
          optional
          hint={AIRFLOW_HINT}
          onCommit={(v) => setAirflow([id], v)}
        />
      )}
    </>
  )
}

const COIL_TYPE_LABEL: Record<CoilType, string> = { direct_load: 'Direct load', air_side: 'Air side' }

function Details({ id }: { id: string }) {
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const updateParameters = useFluidStore((s) => s.updateParameters)
  const setCoilType = useFluidStore((s) => s.setCoilType)
  const result = useFluidStore((s) => s.result)
  const units = usePrefs((s) => s.units)
  // The shown view's objects: in the Airside view rooms are components and ducts are pipes (60.1).
  const vdoc = viewDoc(doc, view)
  const comp = vdoc.components.find((c) => c.id === id)
  const obj = comp ?? vdoc.nodes.find((n) => n.id === id) ?? vdoc.pipes.find((p) => p.id === id)
  if (!obj) return null
  const name = obj.name ?? ''
  const pipe = vdoc.pipes.find((p) => p.id === id)
  const pr = result?.results[id]
  const kind = comp ? comp.type : vdoc.nodes.some((n) => n.id === id) ? 'junction' : 'pipe'

  return (
    <div className="inspector">
      <h2 className="inspector-title">{kind}</h2>
      <div className="inspector-field">
        <span className="inspector-label">ID</span>
        <code data-testid="inspector-id">{id}</code>
      </div>
      <NameField id={id} name={name} />
      {pipe && (
        <>
          <div className="inspector-field">
            <span className="inspector-label">Ends</span>
            <span data-testid="inspector-ends">
              {endText(pipe.a)} ↔ {endText(pipe.b)}
            </span>
          </div>
          {pr && pr.kind === 'pipe' && (
            <div className="inspector-field" data-testid="inspector-direction">
              Flow direction:{' '}
              {pr.direction === 'a_to_b'
                ? `${endText(pipe.a)} → ${endText(pipe.b)}`
                : `${endText(pipe.b)} → ${endText(pipe.a)}`}
            </div>
          )}
        </>
      )}
      {(comp || pipe) && <ColorRow ids={[id]} current={(comp ?? pipe)?.color ?? undefined} />}
      {comp && (comp.type === 'boiler' || comp.type === 'chiller') && (
        <NumberField
          objectId={id}
          field="supply_temp_f"
          label={`Supply temperature (${UNIT_LABEL[units].temp})`}
          value={comp.parameters.supply_temp_f}
          onCommit={(v) => updateParameters(id, { supply_temp_f: v })}
        />
      )}
      {comp && comp.type === 'room' && <RoomFields id={id} params={comp.parameters} />}
      {comp && comp.type === 'coil' && (
        <div className="inspector-field">
          <label htmlFor="inspector-coil-type">Coil type</label>
          <select
            id="inspector-coil-type"
            value={comp.parameters.coil_type}
            onChange={(e) => setCoilType([id], e.target.value as CoilType)}
          >
            {(['direct_load', 'air_side'] as const).map((t) => (
              <option key={t} value={t}>
                {COIL_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
      )}
      {comp && comp.type === 'coil' && comp.parameters.coil_type === 'air_side' && (
        <AirSideFields id={id} params={comp.parameters} />
      )}
      {comp && comp.type === 'coil' && comp.parameters.coil_type === 'direct_load' && (
        <>
          <NumberField
            objectId={id}
            field="load_btu_hr"
            label={`Load (${UNIT_LABEL[units].load})`}
            value={comp.parameters.load_btu_hr}
            onCommit={(v) => updateParameters(id, { load_btu_hr: v })}
          />
          <NumberField
            objectId={id}
            field="dt_f"
            label={`Design dT (${UNIT_LABEL[units].deltaT})`}
            value={comp.parameters.dt_f}
            onCommit={(v) => updateParameters(id, { dt_f: v })}
          />
          <div className="inspector-field">
            <label htmlFor="inspector-mode">Mode</label>
            <select
              id="inspector-mode"
              value={comp.parameters.mode}
              onChange={(e) => updateParameters(id, { mode: e.target.value as CoilMode })}
            >
              <option value="heating">heating</option>
              <option value="cooling">cooling</option>
            </select>
          </div>
        </>
      )}
      {comp && <ConnectorsGroup ids={[id]} />}
      <ObjectResults id={id} />
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}

function MultiView({ ids }: { ids: string[] }) {
  const doc = useFluidStore((s) => s.doc)
  const find = (i: string) => doc.components.find((c) => c.id === i) ?? doc.pipes.find((p) => p.id === i)
  const colourable = ids.filter((i) => find(i) !== undefined)
  const colours = new Set(colourable.map((i) => find(i)?.color))
  const current = colours.size === 1 ? [...colours][0] : null
  return (
    <div className="inspector">
      <h2 className="inspector-title" data-testid="inspector-multi">
        {ids.length} objects selected
      </h2>
      {colourable.length > 0 && <ColorRow ids={colourable} current={current} />}
      <button type="button" className="inspector-delete" onClick={deleteSelectionGuarded}>
        Delete
      </button>
    </div>
  )
}

export function Inspector() {
  const selection = useFluidStore(selectedObjectIds)
  const revision = useFluidStore((s) => s.revision)
  const doc = useFluidStore((s) => s.doc)
  const view = useFluidStore((s) => s.view)
  const units = usePrefs((s) => s.units)
  if (selection.length === 0) {
    return (
      <div className="inspector inspector-empty">
        Select a component, junction or pipe to edit it.
      </div>
    )
  }
  if (selection.length > 1) {
    // One component type (R13): multi-edit; every other multi-selection keeps the count view.
    // Any Air side coil in the selection (a mix, or all Air side) keeps the count view (60.3).
    const shown = viewDoc(doc, view) as unknown as SystemDescription
    if (sameComponentType(shown, selection) !== null && !hasAirSideCoil(shown, selection)) {
      return <SameTypeView key={`${selection.join(',')}:${revision}:${units}`} ids={selection} />
    }
    return <MultiView ids={selection} />
  }
  // key: fresh drafts for each selected object, and after undo/redo/load.
  return <Details key={`${selection[0]}:${revision}:${units}`} id={selection[0]} />
}
