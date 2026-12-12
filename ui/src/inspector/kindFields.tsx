/**
 * `kindFields.tsx`: the Inspector field group of each component kind (V2.1.1-T5, 70.2). Each kind's
 * entry in `model/kinds.ts` points at one `Fields` (a single object) and one `MultiFields` (the
 * R13 multi-edit of several objects of that kind). The shared Inspector renders `kind.Fields`; it
 * never tests a type. The fields themselves moved here unchanged from `Inspector.tsx` and
 * `SameTypeView.tsx`.
 */
import { useFluidStore } from '../store'
import {
  AIRFLOW_MODES,
  type AirflowMode,
  type AirSideParameters,
  type CoilMode,
  type CoilParameters,
  type CoilType,
  type RoomParameters,
  type SourceParameters,
} from '../model/schema'
import { usePrefs } from '../prefs/prefs'
import { UNIT_LABEL } from '../units/units'
import { AirSideFields, ParamField } from './AirSideFields'
import { AIRFLOW_HINT, AIRFLOW_MODE_LABEL, TRANSFER_HINT } from './airflowText'
import { MultiNumberField } from './MultiNumberField'
import { NumberField } from './NumberField'

/** Props of a kind's single-object field group. `params` is the component's own parameters. */
export interface FieldsProps {
  id: string
  params: unknown
}

/** Props of a kind's multi-edit field group: the selected components all have this kind. */
export interface MultiFieldsProps {
  ids: string[]
  params: unknown[]
}

const COIL_TYPE_LABEL: Record<CoilType, string> = { direct_load: 'Direct load', air_side: 'Air side' }

/** Boiler and chiller: the supply temperature. */
export function SupplyFields({ id, params }: FieldsProps) {
  const units = usePrefs((s) => s.units)
  const updateParameters = useFluidStore((s) => s.updateParameters)
  return (
    <NumberField
      objectId={id}
      field="supply_temp_f"
      label={`Supply temperature (${UNIT_LABEL[units].temp})`}
      value={(params as SourceParameters).supply_temp_f}
      onCommit={(v) => updateParameters(id, { supply_temp_f: v })}
    />
  )
}

export function SupplyMultiFields({ ids, params }: MultiFieldsProps) {
  const units = usePrefs((s) => s.units)
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  return (
    <MultiNumberField
      ids={ids}
      field="supply_temp_f"
      label={`Supply temperature (${UNIT_LABEL[units].temp})`}
      values={(params as SourceParameters[]).map((p) => p.supply_temp_f)}
      onCommit={(v) => v !== undefined && updateMany(ids, { supply_temp_f: v })}
    />
  )
}

/** Coil: the Coil type switch, then the Air side fields or the Direct load fields. */
export function CoilFields({ id, params }: FieldsProps) {
  const units = usePrefs((s) => s.units)
  const updateParameters = useFluidStore((s) => s.updateParameters)
  const setCoilType = useFluidStore((s) => s.setCoilType)
  const p = params as CoilParameters
  return (
    <>
      <div className="inspector-field">
        <label htmlFor="inspector-coil-type">Coil type</label>
        <select
          id="inspector-coil-type"
          value={p.coil_type}
          onChange={(e) => setCoilType([id], e.target.value as CoilType)}
        >
          {(['direct_load', 'air_side'] as const).map((t) => (
            <option key={t} value={t}>
              {COIL_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
      {p.coil_type === 'air_side' && <AirSideFields id={id} params={p as AirSideParameters} />}
      {p.coil_type === 'direct_load' && (
        <>
          <NumberField
            objectId={id}
            field="load_btu_hr"
            label={`Load (${UNIT_LABEL[units].load})`}
            value={p.load_btu_hr}
            onCommit={(v) => updateParameters(id, { load_btu_hr: v })}
          />
          <NumberField
            objectId={id}
            field="dt_f"
            label={`Design dT (${UNIT_LABEL[units].deltaT})`}
            value={p.dt_f}
            onCommit={(v) => updateParameters(id, { dt_f: v })}
          />
          <div className="inspector-field">
            <label htmlFor="inspector-mode">Mode</label>
            <select
              id="inspector-mode"
              value={p.mode}
              onChange={(e) => updateParameters(id, { mode: e.target.value as CoilMode })}
            >
              <option value="heating">heating</option>
              <option value="cooling">cooling</option>
            </select>
          </div>
        </>
      )}
    </>
  )
}

/** The shared Mode select of a multi-edit group ("mixed" when the values differ). */
function MultiModeSelect({
  ids,
  htmlId,
  params,
  labels,
}: {
  ids: string[]
  htmlId: string
  params: { mode?: unknown }[]
  labels: Record<CoilMode, string>
}) {
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  const modes = new Set(params.map((p) => p.mode))
  const shared = modes.size === 1 ? ([...modes][0] as CoilMode) : 'mixed'
  return (
    <div className="inspector-field">
      <label htmlFor={htmlId}>Mode</label>
      <select id={htmlId} value={shared} onChange={(e) => updateMany(ids, { mode: e.target.value as CoilMode })}>
        {shared === 'mixed' && (
          <option value="mixed" disabled>
            mixed
          </option>
        )}
        <option value="heating">{labels.heating}</option>
        <option value="cooling">{labels.cooling}</option>
      </select>
    </div>
  )
}

/** Multi-edit of Direct load coils (an Air side coil is never edited together, 60.3). */
export function CoilMultiFields({ ids, params }: MultiFieldsProps) {
  const units = usePrefs((s) => s.units)
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  const coils = (params as CoilParameters[]).filter((p) => p.coil_type === 'direct_load')
  if (coils.length !== params.length) return null
  const u = UNIT_LABEL[units]
  return (
    <>
      <MultiNumberField
        ids={ids}
        field="load_btu_hr"
        label={`Load (${u.load})`}
        values={coils.map((p) => p.load_btu_hr)}
        onCommit={(v) => v !== undefined && updateMany(ids, { load_btu_hr: v })}
      />
      <MultiNumberField
        ids={ids}
        field="dt_f"
        label={`Design dT (${u.deltaT})`}
        values={coils.map((p) => p.dt_f)}
        onCommit={(v) => v !== undefined && updateMany(ids, { dt_f: v })}
      />
      <MultiModeSelect
        ids={ids}
        htmlId="inspector-multi-mode"
        params={coils}
        labels={{ heating: 'heating', cooling: 'cooling' }}
      />
    </>
  )
}

/** The room fields (PLAN 60.3, 67.5): Mode, load, setpoint, Airflow mode and, in User airflow mode only, Airflow. */
export function RoomFields({ id, params }: FieldsProps) {
  const p = params as RoomParameters
  const units = usePrefs((s) => s.units)
  const update = useFluidStore((s) => s.updateParameters)
  const setMode = useFluidStore((s) => s.setRoomAirflowMode)
  const setAirflow = useFluidStore((s) => s.setRoomAirflow)
  const u = UNIT_LABEL[units]
  const airflowMode = p.airflow_mode ?? 'calculated'
  return (
    <>
      <div className="inspector-field">
        <label htmlFor="inspector-mode">Mode</label>
        <select id="inspector-mode" value={p.mode} onChange={(e) => update(id, { mode: e.target.value as CoilMode })}>
          <option value="heating">Heating</option>
          <option value="cooling">Cooling</option>
        </select>
      </div>
      <ParamField
        objectId={id}
        field="load_btu_hr"
        label={`Sensible load (${u.load})`}
        value={p.load_btu_hr}
        onCommit={(v) => v !== undefined && update(id, { load_btu_hr: v })}
      />
      <ParamField
        objectId={id}
        field="setpoint_f"
        label={`Room setpoint (${u.temp})`}
        value={p.setpoint_f}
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
          value={p.airflow_cfm}
          optional
          hint={AIRFLOW_HINT}
          onCommit={(v) => setAirflow([id], v)}
        />
      )}
    </>
  )
}

export function RoomMultiFields({ ids, params }: MultiFieldsProps) {
  const units = usePrefs((s) => s.units)
  const updateMany = useFluidStore((s) => s.updateParametersMany)
  const setAirflowMode = useFluidStore((s) => s.setRoomAirflowMode)
  const setAirflow = useFluidStore((s) => s.setRoomAirflow)
  const rooms = params as RoomParameters[]
  const u = UNIT_LABEL[units]
  const airflowModes = new Set(rooms.map((p) => p.airflow_mode ?? 'calculated'))
  const sharedAirflowMode = airflowModes.size === 1 ? [...airflowModes][0] : 'mixed'
  return (
    <>
      <MultiModeSelect
        ids={ids}
        htmlId="inspector-multi-mode"
        params={rooms}
        labels={{ heating: 'Heating', cooling: 'Cooling' }}
      />
      <MultiNumberField
        ids={ids}
        field="load_btu_hr"
        label={`Sensible load (${u.load})`}
        values={rooms.map((p) => p.load_btu_hr)}
        onCommit={(v) => v !== undefined && updateMany(ids, { load_btu_hr: v })}
      />
      <MultiNumberField
        ids={ids}
        field="setpoint_f"
        label={`Room setpoint (${u.temp})`}
        values={rooms.map((p) => p.setpoint_f)}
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
          values={rooms.map((p) => p.airflow_cfm)}
          optional
          hint={AIRFLOW_HINT}
          onCommit={(v) => setAirflow(ids, v)}
        />
      )}
    </>
  )
}
