"""Independent reference values for PLAN section 67 (rooms in series and the
room airflow mode, V2.1-T15, SPEC R21.3, R21.6 and V2.1-10).

Hand calculation from the PLAN 55.3 air properties (Buildings.Media.Air as dry
air: constant cp; density from density_pTX at 101,325 Pa, X_w = 0) and the
PLAN 67 rules. Standard library only, independent of the engine code.
Run: python3 series_rooms_ref.py > series_rooms_ref.out.txt

Every case uses one Air side coil C1 (cooling, leaving air 55 F) and the
ducts named in each case. "Ring" means D1 C1.out -> R1.in, D2 R1.out -> R2.in,
D3 R2.out -> C1.in (R1 and R2 in one duct stream, transfer air).
"""

# ---------------------------------------------------------------- air (55.3)
CP = 1006.0 / 4186.8                     # BTU/(lb F)
R_AIR = 8.314510 / 0.0289651159          # J/(kg K)
P_PA = 101325.0
LBFT3 = 0.062427960576145                # lb/ft3 per kg/m3


def rho(t_f):
    """Air density, lb/ft3 (density_pTX, X_w = 0)."""
    t_k = (t_f - 32.0) * 5.0 / 9.0 + 273.15
    return P_PA / (R_AIR * t_k) * LBFT3


def cfm(m_lb_hr, t_f):
    """Volumetric flow at t_f, CFM (units::cfm_from_mass_flow)."""
    return m_lb_hr / rho(t_f) / 60.0


def mass(cfm_, t_f):
    """Mass flow of an airflow entered at t_f, lb/hr (units::mass_flow_from_cfm)."""
    return cfm_ * rho(t_f) * 60.0


def calc_room(q, sp, t_in):
    """Calculated mode: m = Q / (cp |T_set - T_in|)."""
    return q / (CP * abs(sp - t_in))


def ret(q, m, t_in, mode):
    """Return (resulting room) temperature: T_in -/+ Q/(m cp)."""
    return t_in + q / (m * CP) if mode == "cooling" else t_in - q / (m * CP)


MATCH_CFM = 0.5          # PLAN 67, FLOW_MATCH_CFM
WARN_F = 0.5             # PLAN 67, ROOM_SETPOINT_WARNING_F
T_SUP = 55.0


def show(label, value, fmt="{:.10g}"):
    print(f"  {label:<46} {fmt.format(value)}")


def follower_lead(f, g, m_s, v_s, t_f):
    return (f"Room {f}: it is in series with Room {g} (transfer air), so both carry the "
            f"same air. Room {g} sets {m_s:.1f} lb/hr, which is {v_s:.1f} CFM at this "
            f"room's {t_f:.1f} F supply air, ")


BYPASS = "or give the difference another path, such as a bypass duct."

# ---------------------------------------------------------------- RC-V1
print("RC-V1 matching series pair (ring): R1 Calculated cooling 24000 @ 72 F;")
print("      R2 User airflow cooling 4000 @ 75 F, airflow = V_s rounded to whole CFM")
m = calc_room(24000.0, 72.0, T_SUP)
v_s = cfm(m, 72.0)
v_user = float(round(v_s))
t_ret2 = ret(4000.0, m, 72.0, "cooling")
show("stream mass flow m (R1 = R2 = C1), lb/hr", m)
show("R1 cfm at 55 F", cfm(m, 55.0))
show("V_s = m at R2's 72 F supply, CFM", v_s)
show("R2 airflow_cfm entered", v_user, "{:.1f}")
show("|airflow - V_s| CFM (<= 0.5: match)", abs(v_user - v_s))
show("R2 mass flow of its own entry, lb/hr", mass(v_user, 72.0))
show("R2 result cfm (stream flow at 72 F)", v_s)
show("R2 return (resulting room) temperature, F", t_ret2)
show("R2 miss |T_ret - 75| F (<= 0.5: no warning)", abs(t_ret2 - 75.0))
show("C1 entering air, F", t_ret2)
show("C1 load = m cp (T_in - 55), BTU/hr", m * CP * (t_ret2 - T_SUP))
show("D1 cfm at 55 F", cfm(m, 55.0))
show("D2 cfm at 72 F", cfm(m, 72.0))
show("D3 cfm at T_ret2", cfm(m, t_ret2))

# ---------------------------------------------------------------- RC-V2
print()
print("RC-V2 two Calculated rooms (ring): R1 Calculated 24000 @ 72; R2 Calculated 4000 @ 75")
m_s = calc_room(24000.0, 72.0, T_SUP)
m_2 = calc_room(4000.0, 75.0, 72.0)
v_s = cfm(m_s, 72.0)
show("m_s set by R1, lb/hr", m_s)
show("R2 needs at its 72 F supply, lb/hr", m_2)
show("|V_2 - V_s| CFM", abs(cfm(m_2, 72.0) - v_s))
print("  message R2 (flow_conflict, field parameters.airflow_mode, related [R1]):")
print("    " + follower_lead("R2", "R1", m_s, v_s, 72.0)
      + f"but this room needs {m_2:.1f} lb/hr to hold its 75.0 F setpoint. Flows in series "
      f"must match: set one of the two rooms to User airflow, for example this room at "
      f"{v_s:.1f} CFM, " + BYPASS)
print("  message R1 (flow_conflict, field parameters.airflow_mode, related [R2]):")
print(f"    Room R1: it sets the air of its duct stream to {m_s:.1f} lb/hr, but Room R2 in "
      f"series with it needs a different flow (transfer air). Flows in series must match: "
      f"set the other rooms to User airflow with the flow this room sets, " + BYPASS)

# ---------------------------------------------------------------- RC-V3
print()
print("RC-V3 User airflow mismatch (ring): R1 Calculated 24000 @ 72; R2 User 1250 CFM, 4000 @ 75")
m_2 = mass(1250.0, 72.0)
show("m_s set by R1, lb/hr", m_s)
show("V_s at R2's 72 F supply, CFM", v_s)
show("R2 airflow 1250 CFM as mass at 72 F, lb/hr", m_2)
print("  message R2 (flow_conflict, field parameters.airflow_cfm, related [R1]):")
print("    " + follower_lead("R2", "R1", m_s, v_s, 72.0)
      + f"but this room's airflow of 1250.0 CFM is {m_2:.1f} lb/hr. Flows in series must "
      f"match: set this room's airflow to {v_s:.1f} CFM, " + BYPASS)
print("  message R1: as RC-V2 (R1 is Calculated).")
print("  boundary controls on R2's airflow (V_s +/- d):")
for d in (-0.51, -0.49, 0.49, 0.51):
    v = round(v_s + d, 2)
    verdict = "match" if abs(v - v_s) <= MATCH_CFM + 1e-9 else "flow_conflict"
    show(f"airflow {v:.2f} CFM", abs(v - v_s), "{:.6f} -> " + verdict)

# ---------------------------------------------------------------- RC-V4
print()
print("RC-V4 setpoint miss (ring): RC-V1 with R2's load 6100 (airflow as RC-V1)")
m = calc_room(24000.0, 72.0, T_SUP)
v_user = float(round(cfm(m, 72.0)))
for q in (6100.0, 4927.0, 4955.0):
    t = ret(q, m, 72.0, "cooling")
    warn = abs(t - 75.0) > WARN_F + 1e-9
    show(f"R2 load {q:.0f}: return F, miss F, warning", t,
         "{:.10g}" + f"  miss {abs(t - 75.0):.6f}  {'WARNING' if warn else 'none'}")
t = ret(6100.0, m, 72.0, "cooling")
show("C1 load with R2 6100, BTU/hr", m * CP * (t - T_SUP))
print("  message R2 (room_setpoint_missed, warning, field parameters.airflow_cfm):")
print(f"    Room R2: with its airflow of {v_user:.1f} CFM it reaches {t:.1f} F, not its 75.0 F "
      f"setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature.")

# ---------------------------------------------------------------- RC-V5
print()
print("RC-V5 parallel User airflow room (RC-N layout: C1 -> DJ1 splits to R1, R2; DJ2 mixes):")
print("      R1 Calculated 24000 @ 75; R2 User 650 CFM, 12000 @ 72")
m1 = calc_room(24000.0, 75.0, T_SUP)
m2 = mass(650.0, T_SUP)
t2 = ret(12000.0, m2, T_SUP, "cooling")
mt = m1 + m2
t_mix = (m1 * 75.0 + m2 * t2) / mt   # constant cp: enthalpy mixing is linear in T
show("R1 mass flow, lb/hr", m1)
show("R2 mass flow = 650 CFM at 55 F, lb/hr", m2)
show("R2 result cfm (= its entry)", cfm(m2, T_SUP))
show("R2 return (resulting room) temperature, F", t2)
show("R2 miss |T_ret - 72| F (<= 0.5: no warning)", abs(t2 - 72.0))
show("total (C1) mass flow, lb/hr", mt)
show("mixed return (C1 entering air), F", t_mix)
show("C1 load, BTU/hr", mt * CP * (t_mix - T_SUP))
show("C1 cfm at mixed return", cfm(mt, t_mix))
for v in (600.0,):
    mm = mass(v, T_SUP)
    tt = ret(12000.0, mm, T_SUP, "cooling")
    show(f"control: R2 at {v:.0f} CFM, return F", tt,
         "{:.10g}" + f"  miss {abs(tt - 72.0):.6f}  "
         + ("WARNING" if abs(tt - 72.0) > WARN_F + 1e-9 else "none"))
mm = mass(600.0, T_SUP)
tt = ret(12000.0, mm, T_SUP, "cooling")
print("  message R2 at 600 CFM (room_setpoint_missed):")
print(f"    Room R2: with its airflow of 600.0 CFM it reaches {tt:.1f} F, not its 72.0 F "
      f"setpoint. To reach the setpoint, raise its airflow or lower the supply air temperature.")

# ---------------------------------------------------------------- RC-V6
print()
print("RC-V6 User governor, Calculated follower (ring): R1 User 1300 CFM, 24000 @ 72;")
print("      R2 Calculated 4000 @ 75")
m_s = mass(1300.0, T_SUP)
t1 = ret(24000.0, m_s, T_SUP, "cooling")
m_2 = calc_room(4000.0, 75.0, t1)
v_s = cfm(m_s, t1)
show("m_s = 1300 CFM at 55 F, lb/hr", m_s)
show("R1 return = R2 supply, F", t1)
show("R2 needs, lb/hr", m_2)
show("V_s at R2's supply, CFM", v_s)
print("  message R2 (flow_conflict, field parameters.airflow_mode, related [R1]):")
print("    " + follower_lead("R2", "R1", m_s, v_s, t1)
      + f"but this room needs {m_2:.1f} lb/hr to hold its 75.0 F setpoint. Flows in series "
      f"must match: set this room to User airflow at {v_s:.1f} CFM, change the airflow of "
      f"Room R1, " + BYPASS)
print("  message R1 (flow_conflict, field parameters.airflow_cfm, related [R2]):")
print(f"    Room R1: it sets the air of its duct stream to {m_s:.1f} lb/hr, but Room R2 in "
      f"series with it needs a different flow (transfer air). Flows in series must match: "
      f"change this room's airflow or theirs, " + BYPASS)

# ---------------------------------------------------------------- RC-V8
print()
print("RC-V8 two Calculated rooms that match at their real inlets (ring): R1 Calculated")
print("      17000 @ 72; R2 Calculated 3000 @ 75 (m cp = 1000 BTU/hr F for both)")
m_s = calc_room(17000.0, 72.0, T_SUP)
m_2 = calc_room(3000.0, 75.0, 72.0)
m_seed = calc_room(3000.0, 75.0, T_SUP)
show("m_s set by R1, lb/hr", m_s)
show("R2 needs at its real 72 F supply, lb/hr", m_2)
show("|V_2 - V_s| CFM (match)", abs(cfm(m_2, 72.0) - cfm(m_s, 72.0)))
show("R2 demand at the 55 F seed (T6 compared this)", m_seed)
show("R2 return, F", ret(3000.0, m_s, 72.0, "cooling"))
show("C1 load, BTU/hr", m_s * CP * (ret(3000.0, m_s, 72.0, "cooling") - T_SUP))

# ---------------------------------------------------------------- RC-V7
print()
print("RC-V7 Calculated follower on the wrong side (ring): R1 Calculated 24000 @ 75;")
print("      R2 Calculated 12000 @ 72 (T6's series test drawing)")
print("  R2's supply is R1's return, 75.0 F, warmer than its 72 F setpoint:")
print("    Room R2: it is set to cooling at 72.0 F, but the supply air reaching it is 75.0 F, "
      "which is warmer than the room. Its supply air is the return air of Room R1 (rooms in "
      "series), so set this room to User airflow, or change the setpoints.")
