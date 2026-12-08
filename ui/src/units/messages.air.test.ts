// V2.1-T12 AC3 and AC7: one SI sample of every new engine message template (PLAN 59.3, 58.2,
// 67.2.4-67.2.9, 67.3, 67.10.3), each copied from the engine's wording. IP stays verbatim
// (the same string); SI converts every quantity and keeps the words.
import { describe, expect, it } from 'vitest'
import { messageInUnits } from './messages'
import { formatQuantity } from './units'

/** [name, IP message, SI message] */
const SAMPLES: [string, string, string][] = [
  [
    'coil_capacity_exceeded, limit 2 × nominal',
    'Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only cool the air to 60.3 F, short of its 55.0 F leaving air temperature. Raise the water flow, increase the nominal capacity or the maximum water flow, or raise the leaving air temperature.',
    'Coil C1: even at its maximum water flow of 1.262 L/s (2 × nominal) it can only cool the air to 15.7 °C, short of its 12.8 °C leaving air temperature. Raise the water flow, increase the nominal capacity or the maximum water flow, or raise the leaving air temperature.',
  ],
  [
    'coil_capacity_exceeded, limit set on the coil',
    'Coil C1: even at its maximum water flow of 14.50 GPM (set on the coil) it can only cool the air to 60.3 F, short of its 55.0 F leaving air temperature.',
    'Coil C1: even at its maximum water flow of 0.915 L/s (set on the coil) it can only cool the air to 15.7 °C, short of its 12.8 °C leaving air temperature.',
  ],
  [
    '57.2 max_water_gpm below nominal',
    'Coil C1: its maximum water flow of 3.00 GPM is below its nominal water flow of 4.80 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal.',
    'Coil C1: its maximum water flow of 0.189 L/s is below its nominal water flow of 0.303 L/s. Enter at least the nominal flow, or clear the field to use 2 × nominal.',
  ],
  [
    'max_water_gpm not greater than 0',
    'Coil C1: its maximum water flow must be a number greater than 0 GPM.',
    'Coil C1: its maximum water flow must be a number greater than 0.000 L/s.',
  ],
  [
    'nominal air flow (CFM)',
    'Coil C1: its nominal air flow must be greater than 0 CFM.',
    'Coil C1: its nominal air flow must be greater than 0.0 L/s.',
  ],
  [
    'flow_conflict, follower (67.2.4)',
    "Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 5875.5 lb/hr, which is 1270.6 CFM at this room's 55.0 F supply air, but this room's airflow of 1000.0 CFM is 4500.0 lb/hr. Flows in series must match: set this room's airflow to 1270.6 CFM, set it to Transfer, or give the difference another path, such as a bypass duct.",
    "Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 0.740 kg/s, which is 599.7 L/s at this room's 12.8 °C supply air, but this room's airflow of 471.9 L/s is 0.567 kg/s. Flows in series must match: set this room's airflow to 599.7 L/s, set it to Transfer, or give the difference another path, such as a bypass duct.",
  ],
  [
    'flow_conflict, follower needing a load (67.2.4)',
    "Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 5875.5 lb/hr, which is 1270.6 CFM at this room's 55.0 F supply air, but this room needs 4500.0 lb/hr to hold its 75.0 F setpoint. Flows in series must match: set this room to Transfer, or to User airflow at 1270.6 CFM, or give the difference another path, such as a bypass duct.",
    "Room R2: it is in series with Room R1 (transfer air), so both carry the same air. Room R1 sets 0.740 kg/s, which is 599.7 L/s at this room's 12.8 °C supply air, but this room needs 0.567 kg/s to hold its 23.9 °C setpoint. Flows in series must match: set this room to Transfer, or to User airflow at 599.7 L/s, or give the difference another path, such as a bypass duct.",
  ],
  [
    'flow_conflict, governor (67.2.4)',
    'Room R1: it sets the air of its duct stream to 5875.5 lb/hr, but R2 in series with it need a different flow (transfer air). Flows in series must match: set R2 to Transfer, or to User airflow at 1270.6 CFM, or give the difference another path, such as a bypass duct.',
    'Room R1: it sets the air of its duct stream to 0.740 kg/s, but R2 in series with it need a different flow (transfer air). Flows in series must match: set R2 to Transfer, or to User airflow at 599.7 L/s, or give the difference another path, such as a bypass duct.',
  ],
  [
    'flow_conflict, water side series (existing wording, `apart`-like %)',
    'C2 is in series with C1, but needs 3000.0 lb/hr while C1 sets 3600.0 lb/hr (more than 1.0% apart). Give them matching loads and dTs, or put them in parallel branches.',
    'C2 is in series with C1, but needs 0.378 kg/s while C1 sets 0.454 kg/s (more than 1.0% apart). Give them matching loads and dTs, or put them in parallel branches.',
  ],
  [
    'room_dt_too_small, T6 form (no series)',
    'Room R1: its setpoint of 75.00 F is within 0.1 F of the supply air reaching it (75.04 F), so it would need an enormous air flow. Move the room setpoint or the leaving air temperature of the coil that feeds it at least 0.1 F apart.',
    'Room R1: its setpoint of 23.9 °C is within 0.1 K of the supply air reaching it (23.9 °C), so it would need an enormous air flow. Move the room setpoint or the leaving air temperature of the coil that feeds it at least 0.1 K apart.',
  ],
  [
    'room_dt_too_small, series wording (67.2.5)',
    'Room R2: its setpoint of 72.00 F is within 0.1 F of the supply air reaching it (72.10 F), so it would need an enormous air flow. Its supply air is the return air of Room R1 (rooms in series), so set this room to Transfer or User airflow, or move the two room setpoints at least 0.1 F apart.',
    'Room R2: its setpoint of 22.2 °C is within 0.1 K of the supply air reaching it (22.3 °C), so it would need an enormous air flow. Its supply air is the return air of Room R1 (rooms in series), so set this room to Transfer or User airflow, or move the two room setpoints at least 0.1 K apart.',
  ],
  [
    'room_dt_too_small, lead-in form (67.2.8)',
    'Room R2: its setpoint of 72.00 F is within 0.1 F of the 72.10 F air before R1 (Transfer, upstream of it), so it would need an enormous air flow. Move the room setpoint or that air temperature at least 0.1 F apart, or set this room to User airflow.',
    'Room R2: its setpoint of 22.2 °C is within 0.1 K of the 22.3 °C air before R1 (Transfer, upstream of it), so it would need an enormous air flow. Move the room setpoint or that air temperature at least 0.1 K apart, or set this room to User airflow.',
  ],
  [
    'setpoint_wrong_side lead-in, a net 6000 BTU/hr (67.2.8)',
    'Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The air is 72.0 F before R1 (Transfer, upstream of it), and together with this room they warm the air by a net 6000 BTU/hr. Set this room to User airflow, or change the loads or the mode.',
    'Room R2: it is set to cooling at 23.9 °C, but no airflow can bring it there. The air is 22.2 °C before R1 (Transfer, upstream of it), and together with this room they warm the air by a net 1.76 kW. Set this room to User airflow, or change the loads or the mode.',
  ],
  [
    'room_setpoint_missed, User airflow (67.2.6)',
    'Room R2: with its airflow of 1313.0 CFM it reaches 76.3 F, not its 75.0 F setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature.',
    'Room R2: with its airflow of 619.7 L/s it reaches 24.6 °C, not its 23.9 °C setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature.',
  ],
  [
    'room_setpoint_missed, Transfer (67.2.6)',
    'Room R2: in Transfer mode it takes 1312.6 CFM from its duct stream and reaches 74.8 F, not its 75.5 F setpoint. To reach the setpoint, lower the airflow of its duct stream or raise the supply air temperature.',
    'Room R2: in Transfer mode it takes 619.5 L/s from its duct stream and reaches 23.8 °C, not its 24.2 °C setpoint. To reach the setpoint, lower the airflow of its duct stream or raise the supply air temperature.',
  ],
  [
    'room_setpoint_missed, Calculated follower lead (67.10)',
    'Room R3: it carries 1000.0 CFM, the flow Room R1 sets, and reaches 76.0 F, not its 75.0 F setpoint. The supply air reaching it is already 80.0 F, so lower the supply air temperature below the setpoint.',
    'Room R3: it carries 471.9 L/s, the flow Room R1 sets, and reaches 24.4 °C, not its 23.9 °C setpoint. The supply air reaching it is already 26.7 °C, so lower the supply air temperature below the setpoint.',
  ],
  [
    'room_setpoint_missed, Calculated room that sets a stream (67.10)',
    'Room R1: it sets the flow of its duct stream and reaches 76.0 F, not its 75.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature.',
    'Room R1: it sets the flow of its duct stream and reaches 24.4 °C, not its 23.9 °C setpoint. To reach the setpoint, raise the airflow of its duct stream or lower the supply air temperature.',
  ],
  [
    'flow_undetermined, all-Transfer stream (67.2.9)',
    'Room R2: it is in Transfer mode, so it takes the air of its duct stream, but no room in Calculated or User airflow mode sets the flow of that stream. Set this room, or another room in series with it, to Calculated or User airflow.',
    'Room R2: it is in Transfer mode, so it takes the air of its duct stream, but no room in Calculated or User airflow mode sets the flow of that stream. Set this room, or another room in series with it, to Calculated or User airflow.',
  ],
  [
    'reverse_flow, Transfer room on a duct (67.10.3)',
    'Duct D3: the real flows need 1200.000 lb/hr to run backwards through Room R2 (out port to in port). At duct junction DJ1, where this duct\'s stream starts, the other ducts take 5000.000 lb/hr out but bring only 3800.000 lb/hr in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at DJ1, or give DJ1 another supply.',
    'Duct D3: the real flows need 0.151 kg/s to run backwards through Room R2 (out port to in port). At duct junction DJ1, where this duct\'s stream starts, the other ducts take 0.630 kg/s out but bring only 0.479 kg/s in, and the difference can only come back through this stream. Reverse flow through a component is not allowed: lower the flow taken out at DJ1, or give DJ1 another supply.',
  ],
  [
    '67.3 input: airflow not greater than 0 CFM',
    'Room R2: its airflow must be a number greater than 0 CFM (got -3). Enter a positive airflow.',
    'Room R2: its airflow must be a number greater than 0.0 L/s (got -1.4 L/s). Enter a positive airflow.',
  ],
  [
    '67.3 input: unusable airflow',
    'Room R2: airflow 0 CFM does not give a usable air flow. Enter a positive airflow.',
    'Room R2: airflow 0.0 L/s does not give a usable air flow. Enter a positive airflow.',
  ],
  [
    '67.3 input: User airflow without an airflow',
    'Room R2: it is set to User airflow but has no airflow. Enter its airflow, or set it to Calculated or Transfer.',
    'Room R2: it is set to User airflow but has no airflow. Enter its airflow, or set it to Calculated or Transfer.',
  ],
]

describe('new engine message templates convert to SI (PLAN 60.5, 67.5)', () => {
  for (const [name, ip, si] of SAMPLES) {
    it(`${name}: IP is the same string`, () => {
      expect(messageInUnits(ip, 'ip')).toBe(ip)
    })
    it(`${name}: SI`, () => {
      expect(messageInUnits(ip, 'si')).toBe(si)
    })
  }
})

describe('ΔT rule (PLAN 60.5, 67.5)', () => {
  it('"within 0.1 F" and "0.1 F apart" are differences, never an absolute temperature', () => {
    const out = messageInUnits('is within 0.1 F of x. Move at least 0.1 F apart.', 'si')
    expect(out).toBe('is within 0.1 K of x. Move at least 0.1 K apart.')
    expect(out).not.toContain('-17.7')
    expect(out).not.toContain('°C')
  })
  it('the absolute temperatures in the same message stay temperatures', () => {
    const out = messageInUnits('setpoint of 75.00 F is within 0.1 F of the air (75.04 F), at least 0.1 F apart.', 'si')
    expect(out).toBe('setpoint of 23.9 °C is within 0.1 K of the air (23.9 °C), at least 0.1 K apart.')
  })
  it('an F token that is neither is still an absolute temperature', () => {
    expect(messageInUnits('it reaches 0.1 F.', 'si')).toBe('it reaches -17.7 °C.')
  })
})

describe('units', () => {
  it('CFM → L/s, with the unit-less words kept', () => {
    expect(messageInUnits('airflow 1000 CFM, then 0.5 CFM.', 'si')).toBe('airflow 471.9 L/s, then 0.2 L/s.')
  })
  it('BTU/hr·F → W/K, and BTU/hr alone is still a load', () => {
    expect(messageInUnits('UA of 1000 BTU/hr·F and 6000 BTU/hr.', 'si')).toBe('UA of 527.5 W/K and 1.76 kW.')
  })
  it('bracketed limit words stay', () => {
    expect(messageInUnits('flow of 20.00 GPM (2 × nominal) or 14.50 GPM (set on the coil).', 'si')).toBe(
      'flow of 1.262 L/s (2 × nominal) or 0.915 L/s (set on the coil).',
    )
  })
})

// Round 1 (architect, issuecomment-7532271357): one sample per new engine template, copied
// from what `calculate_json` emits for the named v3 fixture (or a one-field edit of it).
const ENGINE: [string, string, string, string][] = [
  [
    'RC-B: rc-k-110 C1 parallel_flow, nominal 200,000 (grouped numbers, 57.3)',
    'Coil C1: its nominal capacity of 200,000 BTU/hr is more than a parallel flow coil can give at its nominal flows, at most 181,910 BTU/hr. Lower the nominal capacity, raise the nominal flows, or change the configuration.',
    'Coil C1: its nominal capacity of 58.61 kW is more than a parallel flow coil can give at its nominal flows, at most 53.31 kW. Lower the nominal capacity, raise the nominal flows, or change the configuration.',
    'v3/valid/rc-k-110.json with C1 parallel_flow, capacity 200000',
  ],
  [
    'leaving air temperature range (between A and B F)',
    'Coil C1: its leaving air temperature must be between -99.67 and 302 F. Fix `parameters.leaving_air_temp_f` and try again.',
    'Coil C1: its leaving air temperature must be between -73.2 and 150.0 °C. Fix `parameters.leaving_air_temp_f` and try again.',
    'v3/invalid/air-side-setpoint-too-hot.json',
  ],
  [
    'nominal entering water range',
    'Coil C1: its nominal entering water temperature must be between 32 and 250 F. Fix `parameters.nominal.entering_water_temp_f` and try again.',
    'Coil C1: its nominal entering water temperature must be between 0.0 and 121.1 °C. Fix `parameters.nominal.entering_water_temp_f` and try again.',
    'rc-k-110 with nominal.entering_water_temp_f 300',
  ],
  [
    'nominal entering air range',
    'Coil C1: its nominal entering air temperature must be between -99.67 and 302 F. Fix `parameters.nominal.entering_air_temp_f` and try again.',
    'Coil C1: its nominal entering air temperature must be between -73.2 and 150.0 °C. Fix `parameters.nominal.entering_air_temp_f` and try again.',
    'rc-k-110 with nominal.entering_air_temp_f 400',
  ],
  [
    'Air side coil setpoint on the wrong side (58.2)',
    'Coil C1: it is set to heating with a leaving air temperature of 55.0 F, but the air entering it is already 75.0 F. Raise the leaving air temperature above the entering air temperature, or set the coil to cooling.',
    'Coil C1: it is set to heating with a leaving air temperature of 12.8 °C, but the air entering it is already 23.9 °C. Raise the leaving air temperature above the entering air temperature, or set the coil to cooling.',
    'rc-r1 with C1 mode heating, entering water 180',
  ],
  [
    'unusable entering water',
    'Coil C1: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature.',
    'Coil C1: its entering water is 14.4 °C, which cannot cool the air to its 12.8 °C leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature.',
    'v3/engine-invalid/coil-water-temp-unusable.json',
  ],
  [
    'coil_no_air_flow (no duct)',
    'Coil C1: no air flows through it, because no duct is connected to its air ports. Connect a duct from its `out` port to a room, and a duct from the room back to its `in` port.',
    'Coil C1: no air flows through it, because no duct is connected to its air ports. Connect a duct from its `out` port to a room, and a duct from the room back to its `in` port.',
    'rc-k-110 with ducts []',
  ],
  [
    'air-network no_source (duct)',
    "Duct D3 is in a part of the Airside drawing with no Air side coil. Connect it, through ducts and duct junctions, to a coil's air ports.",
    "Duct D3 is in a part of the Airside drawing with no Air side coil. Connect it, through ducts and duct junctions, to a coil's air ports.",
    'rc-r1 plus rooms R2, R3 and ducts D3, D4 between them',
  ],
  [
    'air-network no_source (room)',
    "Room R2 is not connected to any Air side coil. Connect it with ducts to a coil's air ports.",
    "Room R2 is not connected to any Air side coil. Connect it with ducts to a coil's air ports.",
    'same fixture',
  ],
  [
    'max-water-below-nominal',
    'Coil C1: its maximum water flow of 9.99 GPM is below its nominal water flow of 10.00 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal.',
    'Coil C1: its maximum water flow of 0.630 L/s is below its nominal water flow of 0.631 L/s. Enter at least the nominal flow, or clear the field to use 2 × nominal.',
    'v3/engine-invalid/max-water-below-nominal.json (rc-k-max-9-99.json)',
  ],
  [
    'nominal direction (cooling, water warmer than air)',
    'Coil C1: it is set to cooling, so its nominal entering water must be colder than its nominal entering air (90.0 F water, 78.0 F air). Fix `parameters.nominal` and try again.',
    'Coil C1: it is set to cooling, so its nominal entering water must be colder than its nominal entering air (32.2 °C water, 25.6 °C air). Fix `parameters.nominal` and try again.',
    'v3/engine-invalid/air-coil-water-warmer-than-air-cooling.json',
  ],
  [
    'setpoint range with (got N)',
    'Coil C1: setpoint must be a number from -99.67 to 302 F (got 400). Set a temperature in that range.',
    'Coil C1: setpoint must be a number from -73.2 to 150.0 °C (got 204.4 °C). Set a temperature in that range.',
    'existing `to` form with (got N)',
  ],
  [
    'coil_capacity_exceeded, heating (rc-k-capacity-exceeded)',
    'Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint.',
    'Coil C1: even at its maximum water flow of 1.262 L/s (2 × nominal) it can only heat the air to 46.7 °C, short of its 48.9 °C leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint.',
    'v3/engine-invalid/rc-k-capacity-exceeded.json',
  ],
]

describe('engine-emitted samples, one per new template (round 1)', () => {
  it.each(ENGINE)('%s', (_name, ip, si) => {
    expect(messageInUnits(ip, 'ip')).toBe(ip)
    expect(messageInUnits(ip, 'si')).toBe(si)
  })
  it('SI never leaves an IP unit behind', () => {
    for (const [, ip, si] of ENGINE) {
      if (ip === si) continue
      expect(si).not.toMatch(/\d (F|BTU\/hr|GPM|CFM|lb\/hr)\b/)
      expect(si).not.toMatch(/between -?[\d.]+ and -?[\d.]+ F\b/)
    }
  })
  it('the RC-B capacity message uses formatQuantity for its load', () => {
    expect(formatQuantity('load', 200000, 'si', 'standard')).toBe('58.61')
    expect(formatQuantity('load', 181910, 'si', 'standard')).toBe('53.31')
  })
  it('an ungrouped control still converts', () => {
    expect(messageInUnits('a capacity of 12000 BTU/hr here', 'si')).toBe('a capacity of 3.52 kW here')
  })
  it('between A and B F: both bounds convert, one unit at the end', () => {
    expect(messageInUnits('must be between 32 and 212 F.', 'si')).toBe('must be between 0.0 and 100.0 °C.')
  })
})
