"""Independent reference values for PLAN section 67 (rooms in series and the
room airflow mode, V2.1-T15, SPEC R19.3, R21.2-R21.6 and V2.1-10).

Hand calculation from the PLAN 55.3 air properties (Buildings.Media.Air as dry
air: constant cp; density from density_pTX at 101,325 Pa, X_w = 0) and the
PLAN 67 rules. Standard library only, independent of the engine code.
Run: python3 series_rooms_ref.py > series_rooms_ref.out.txt
RC-V16...RC-V20 were added by the T15 round-1 plan amendment (PLAN 67.10).
The V2.1-T17 proxies and the full RC-V20 result were added by the plan
amendment for V2.1-T16 and V2.1-T17 (PLAN 67.10.10).

Every case uses one Air side coil C1 (cooling, leaving air 55 F) and the
ducts named in each case. "Ring" means D1 C1.out -> R1.in, D2 R1.out -> R2.in,
D3 R2.out -> C1.in (R1 and R2 in one duct stream, transfer air).
"RC-N layout" is schema/examples/v3/valid/rc-n.json: D1 C1.out -> DJ1,
D2 DJ1 -> R1.in, D3 DJ1 -> R2.in, D4 R1.out -> DJ2, D5 R2.out -> DJ2,
D6 DJ2 -> C1.in.

Airflow modes (SPEC R21.2-R21.3, owner decisions 2026-12-08):
  Calculated  m = Q / (cp |T_set - T_in|), return air at the setpoint;
  User        m = its airflow at T_in, return = T_in -/+ Q/(m cp);
  Transfer    m = the stream's flow (set by other rooms), return as User.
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


def heat(q, mode):
    """Heat added to the air by a room, BTU/hr (+Q cooling, -Q heating)."""
    return q if mode == "cooling" else -q


MATCH_CFM = 0.5          # PLAN 67.2.3, SERIES_MATCH_VOLUME (owner, R21.6)
WARN_F = 0.5             # PLAN 67.2.6, ROOM_SETPOINT_WARNING_F (owner, R21.3)
T_SUP = 55.0


def show(label, value, fmt="{:.10g}"):
    print(f"  {label:<46} {fmt.format(value)}")


def follower_lead(f, g, m_s, v_s, t_f):
    return (f"Room {f}: it is in series with Room {g} (transfer air), so both carry the "
            f"same air. Room {g} sets {m_s:.1f} lb/hr, which is {v_s:.1f} CFM at this "
            f"room's {t_f:.1f} F supply air, ")


BYPASS = "or give the difference another path, such as a bypass duct."


def governor_msg(g, m_s, names, g_user, n=1):
    """67.2.4 governor message; n is the number of rooms that do not match."""
    need = "needs" if n == 1 else "need"
    that = "that room" if n == 1 else "those rooms"
    fix = (f"change this room's airflow, set {that} to Transfer, " if g_user else
           f"set {that} to Transfer, or to User airflow with the flow this room sets, ")
    return (f"Room {g}: it sets the air of its duct stream to {m_s:.1f} lb/hr, but {names} "
            f"in series with it {need} a different flow (transfer air). Flows in series must "
            f"match: {fix}" + BYPASS)


def warning_msg(room, cfm_, t_ret, sp, kind):
    """67.2.6 warning, row "cooling, above, T_in < T_set" (the only row used here)."""
    if kind == "user":
        lead = f"Room {room}: with its airflow of {cfm_:.1f} CFM it reaches {t_ret:.1f} F, "
        its = "its airflow"
    else:
        lead = (f"Room {room}: in Transfer mode it takes {cfm_:.1f} CFM from its duct stream "
                f"and reaches {t_ret:.1f} F, ")
        its = "the airflow of its duct stream"
    return (lead + f"not its {sp:.1f} F setpoint. To reach the setpoint, raise {its} or lower "
            f"the supply air temperature.")


TRANSFER_ALONE = ("it is in Transfer mode, so it takes the air of its duct stream, but no room "
                  "in Calculated or User airflow mode sets the flow of that stream. Set this "
                  "room, or another room in series with it, to Calculated or User airflow.")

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
print("  message R1 (flow_conflict, field parameters.airflow_mode, related [R2]):")
print("    " + governor_msg("R1", m_s, "Room R2", g_user=False))
print("  message R2 (flow_conflict, field parameters.airflow_mode, related [R1]):")
print("    " + follower_lead("R2", "R1", m_s, v_s, 72.0)
      + f"but this room needs {m_2:.1f} lb/hr to hold its 75.0 F setpoint. Flows in series "
      f"must match: set this room to Transfer, or to User airflow at {v_s:.1f} CFM, " + BYPASS)

# ---------------------------------------------------------------- RC-V3
print()
print("RC-V3 User airflow mismatch (ring): R1 Calculated 24000 @ 72; R2 User 1250 CFM, 4000 @ 75")
m_2 = mass(1250.0, 72.0)
show("m_s set by R1, lb/hr", m_s)
show("V_s at R2's 72 F supply, CFM", v_s)
show("R2 airflow 1250 CFM as mass at 72 F, lb/hr", m_2)
print("  message R1: as RC-V2 (R1 is Calculated).")
print("  message R2 (flow_conflict, field parameters.airflow_cfm, related [R1]):")
print("    " + follower_lead("R2", "R1", m_s, v_s, 72.0)
      + f"but this room's airflow of 1250.0 CFM is {m_2:.1f} lb/hr. Flows in series must "
      f"match: set this room's airflow to {v_s:.1f} CFM, set it to Transfer, " + BYPASS)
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
print("    " + warning_msg("R2", v_user, t, 75.0, "user"))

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
mm = mass(600.0, T_SUP)
tt = ret(12000.0, mm, T_SUP, "cooling")
show("control: R2 at 600 CFM, return F", tt,
     "{:.10g}" + f"  miss {abs(tt - 72.0):.6f}  "
     + ("WARNING" if abs(tt - 72.0) > WARN_F + 1e-9 else "none"))
print("  message R2 at 600 CFM (room_setpoint_missed):")
print("    " + warning_msg("R2", 600.0, tt, 72.0, "user"))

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
print("  message R1 (flow_conflict, field parameters.airflow_cfm, related [R2]):")
print("    " + governor_msg("R1", m_s, "Room R2", g_user=True))
print("  message R2 (flow_conflict, field parameters.airflow_mode, related [R1]):")
print("    " + follower_lead("R2", "R1", m_s, v_s, t1)
      + f"but this room needs {m_2:.1f} lb/hr to hold its 75.0 F setpoint. Flows in series "
      f"must match: set this room to Transfer, or to User airflow at {v_s:.1f} CFM, change "
      f"the airflow of Room R1, " + BYPASS)

# ---------------------------------------------------------------- RC-V7
print()
print("RC-V7 Calculated follower on the wrong side (ring): R1 Calculated 24000 @ 75;")
print("      R2 Calculated 12000 @ 72 (T6's series test drawing)")
print("  R2's supply is R1's return, 75.0 F, warmer than its 72 F setpoint:")
print("    Room R2: it is set to cooling at 72.0 F, but the supply air reaching it is 75.0 F, "
      "which is warmer than the room. Its supply air is the return air of Room R1 (rooms in "
      "series), so set this room to Transfer or User airflow, or change the setpoints.")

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

# ---------------------------------------------------------------- RC-V9
print()
print("RC-V9 Transfer follower (ring): R1 Calculated cooling 24000 @ 72;")
print("      R2 Transfer cooling 4000 @ 75 (no airflow input)")
m = calc_room(24000.0, 72.0, T_SUP)
t_ret2 = ret(4000.0, m, 72.0, "cooling")
show("stream mass flow m (R1 = R2 = C1), lb/hr", m)
show("R1 cfm at 55 F", cfm(m, 55.0))
show("R2 result cfm (stream flow at its 72 F supply)", cfm(m, 72.0))
show("R2 return (resulting room) temperature, F", t_ret2)
show("R2 miss |T_ret - 75| F (<= 0.5: no warning)", abs(t_ret2 - 75.0))
show("C1 load, BTU/hr", m * CP * (t_ret2 - T_SUP))
for q in (6100.0, 4927.0, 4955.0):
    t = ret(q, m, 72.0, "cooling")
    warn = abs(t - 75.0) > WARN_F + 1e-9
    show(f"R2 load {q:.0f}: return F, miss F, warning", t,
         "{:.10g}" + f"  miss {abs(t - 75.0):.6f}  {'WARNING' if warn else 'none'}")
t = ret(6100.0, m, 72.0, "cooling")
print("  message R2 at 6100 (room_setpoint_missed, warning, field parameters.airflow_mode):")
print("    " + warning_msg("R2", cfm(m, 72.0), t, 75.0, "transfer"))

# ---------------------------------------------------------------- RC-V10
print()
print("RC-V10 Transfer room before the Calculated governor (lead-in, 67.2.2) (ring):")
print("      R1 Transfer cooling 24000 @ 72; R2 Calculated cooling 4000 @ 75")
q_net = heat(24000.0, "cooling") + heat(4000.0, "cooling")
m = q_net / (CP * (75.0 - T_SUP))   # (h(T_set) - h(T_e)) with constant cp
t1 = ret(24000.0, m, T_SUP, "cooling")
show("net heat added by R1 and R2, BTU/hr", q_net)
show("stream mass flow m = q_net / (cp (75 - 55))", m)
show("R1 result cfm (at 55 F)", cfm(m, T_SUP))
show("R1 return = R2 supply, F", t1)
show("R1 miss |T_ret - 72| F (<= 0.5: no warning)", abs(t1 - 72.0))
show("R2 result cfm (at its supply)", cfm(m, t1))
show("R2 return, F (its setpoint)", ret(4000.0, m, t1, "cooling"))
show("R2 own rule at its real supply, lb/hr (= m)", calc_room(4000.0, 75.0, t1))
show("C1 load, BTU/hr", m * CP * (ret(4000.0, m, t1, "cooling") - T_SUP))
show("D3 cfm at 75 F", cfm(m, 75.0))
show("plain substitution factor |L_t / Q_g| (> 1)", 24000.0 / 4000.0)

# ---------------------------------------------------------------- RC-V11
print()
print("RC-V11 lead-in that cannot reach the setpoint (ring): R1 Transfer heating 10000 @ 70;")
print("      R2 Calculated cooling 4000 @ 75")
q_net = heat(10000.0, "heating") + heat(4000.0, "cooling")
show("net heat added by R1 and R2, BTU/hr", q_net)
show("q_net / (cp (75 - 55)) (<= 0: no airflow)", q_net / (CP * (75.0 - T_SUP)))
print("  message R2 (setpoint_wrong_side, field parameters.setpoint_f, related [R1]):")
print(f"    Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The "
      f"air is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room "
      f"they cool the air by a net {abs(q_net):.0f} BTU/hr. Set this room to User airflow, or "
      f"change the loads or setpoints.")

# ---------------------------------------------------------------- RC-V12
print()
print("RC-V12 every room of the stream in Transfer mode (ring): R1 Transfer cooling 24000 @ 72;")
print("      R2 Transfer cooling 4000 @ 75")
for r in ("R1", "R2"):
    print(f"  message {r} (flow_undetermined, field parameters.airflow_mode, "
          f"related [D1, D2, D3]):")
    print(f"    Room {r}: " + TRANSFER_ALONE)

# ---------------------------------------------------------------- RC-V13
print()
print("RC-V13 Transfer room on the common return (RC-N layout with D6 DJ2 -> R3.in and")
print("      D7 R3.out -> C1.in): R1 Calculated 24000 @ 75; R2 Calculated 12000 @ 72;")
print("      R3 Transfer cooling 6000 @ 77 (its flow is set by the junction balance)")
m1 = calc_room(24000.0, 75.0, T_SUP)
m2 = calc_room(12000.0, 72.0, T_SUP)
mt = m1 + m2
t_mix = (m1 * 75.0 + m2 * 72.0) / mt
t3 = ret(6000.0, mt, t_mix, "cooling")
show("R1 mass flow, lb/hr", m1)
show("R2 mass flow, lb/hr", m2)
show("R3 mass flow = R1 + R2, lb/hr", mt)
show("R3 supply (mixed at DJ2), F", t_mix)
show("R3 result cfm (at its supply)", cfm(mt, t_mix))
show("R3 return = C1 entering air, F", t3)
show("R3 miss |T_ret - 77| F (<= 0.5: no warning)", abs(t3 - 77.0))
show("C1 load, BTU/hr", mt * CP * (t3 - T_SUP))
show("C1 cfm (at its entering air)", cfm(mt, t3))

# ---------------------------------------------------------------- RC-V14
print()
print("RC-V14 Transfer room alone in a parallel branch (RC-N with R2 Transfer cooling 12000 @ 72)")
print("  exactly one issue; the coil stream D1/D6, undetermined with it, is not reported:")
print("  message R2 (flow_undetermined, field parameters.airflow_mode, related [D3, D5]):")
print("    Room R2: " + TRANSFER_ALONE)

# ---------------------------------------------------------------- RC-V15
print()
print("RC-V15 Transfer room before a User airflow governor (ring): R1 Transfer cooling")
print("      24000 @ 72; R2 User airflow cooling 4000 @ 75, airflow_cfm 1300 (at R2's supply)")
m = mass(1300.0, T_SUP)
for _ in range(200):                 # fixed point m = 1300 rho(T_R2,in(m)) 60
    m_new = mass(1300.0, ret(24000.0, m, T_SUP, "cooling"))
    done = abs(m_new - m) <= 1e-14 * m
    m = m_new
    if done:
        break
t1 = ret(24000.0, m, T_SUP, "cooling")
t2 = ret(4000.0, m, t1, "cooling")
show("stream mass flow m, lb/hr", m)
show("R1 return = R2 supply, F", t1)
show("R2 result cfm (= 1300 at its supply)", cfm(m, t1))
show("R2 return, F", t2)
show("R2 miss |T_ret - 75| F", abs(t2 - 75.0),
     "{:.6f}  " + ("WARNING" if abs(t2 - 75.0) > WARN_F + 1e-9 else "none"))
show("R1 miss |T_ret - 72| F", abs(t1 - 72.0),
     "{:.6f}  " + ("WARNING" if abs(t1 - 72.0) > WARN_F + 1e-9 else "none"))
show("C1 load, BTU/hr", m * CP * (t2 - T_SUP))
show("substitution factor (T_in - 55) / T_in absolute", (t1 - T_SUP) / (t1 + 459.67))

# ---------------------------------------------------------------- RC-V16
# Split-return layout (PLAN 67.6): D1 DJ1 -> C1.in, D2 C1.out -> R1.in,
# D3 R1.out -> DJ2, D4 DJ2 -> R2.in, D5 R2.out -> DJ1, D6 DJ2 -> R3.in,
# D7 R3.out -> DJ1. Streams: DJ1 -> C1 -> R1 -> DJ2 (R1 governs),
# DJ2 -> R2 -> DJ1 (R2 governs), DJ2 -> R3 -> DJ1 (no flow-fixing element).
print()
print("RC-V16 Transfer room on a branch the junction balance sets, forward (split-return")
print("      layout): R1 Calculated cooling 12000 @ 65; R2 Calculated cooling 16000 @ 85;")
print("      R3 Transfer cooling 1000 @ 68 (the PR #83 reviewer's case)")
m1 = calc_room(12000.0, 65.0, T_SUP)
m2 = calc_room(16000.0, 85.0, 65.0)
m3 = m1 - m2
t3 = ret(1000.0, m3, 65.0, "cooling")
t_mix = (m2 * 85.0 + m3 * t3) / m1
show("orientation proxies Q/20: R1, R2, R3 = R1 - R2", 12000.0 / 20.0,
     "{:.1f}" + f", {16000.0 / 20.0:.1f}, {12000.0 / 20.0 - 16000.0 / 20.0:.1f} (negative)")
show("pass 1 at the 55 F seed: R2, R3 = R1 - R2, lb/hr", calc_room(16000.0, 85.0, T_SUP),
     "{:.6f}" + f", {m1 - calc_room(16000.0, 85.0, T_SUP):.6f} (forward)")
show("R1 mass flow (= C1), lb/hr", m1)
show("R2 mass flow (supply = R1 return 65 F), lb/hr", m2)
show("R3 mass flow = R1 - R2 (forward), lb/hr", m3)
show("R3 supply, F", 65.0)
show("R3 result cfm (at 65 F)", cfm(m3, 65.0))
show("R3 return, F", t3)
show("R3 miss |T_ret - 68| F (<= 0.5 + 1e-9: no warning)", abs(t3 - 68.0))
show("DJ1 mix = C1 entering air, F", t_mix)
show("C1 load, BTU/hr", m1 * CP * (t_mix - T_SUP))
show("C1 cfm at its entering air", cfm(m1, t_mix))

# ---------------------------------------------------------------- RC-V17
print()
print("RC-V17 a room that asks for more air than reaches it (owner's example, R19.5;")
print("      split-return layout): RC-V16 with R2 Calculated cooling 30000 @ 85")
m1 = calc_room(12000.0, 65.0, T_SUP)
m2_seed = calc_room(30000.0, 85.0, T_SUP)
m2 = calc_room(30000.0, 85.0, 65.0)
show("pass 1 at the 55 F seed: R2, R3 = R1 - R2, lb/hr", m2_seed,
     "{:.6f}" + f", {m1 - m2_seed:.6f} (forward)")
show("pass 2 (R2 supply = R1 return 65 F): R2, lb/hr", m2)
show("R3 = R1 - R2 (negative: backwards), lb/hr", m1 - m2)
print("  issues: reverse_flow on D6 then D7, related [R3], no other issue:")
for d in ("D6", "D7"):
    print(f"    Duct {d}: the real flows need {m2 - m1:.3f} lb/hr to run backwards through "
          f"Room R3 (out port to in port). At duct junction DJ2, where this duct's stream "
          f"starts, the other ducts take {m2:.3f} lb/hr out but bring only {m1:.3f} lb/hr "
          f"in, and the difference can only come back through this stream. Reverse flow "
          f"through a component is not allowed: lower the flow taken out at DJ2, or give "
          f"DJ2 another supply.")

# ---------------------------------------------------------------- RC-V18
print()
print("RC-V18 a Calculated follower that matches within 0.5 CFM but misses its setpoint")
print("      (ring; Q2 (b)): R1 Calculated cooling 180 @ 72; R2 Calculated cooling 220 @ 92")
m_s = calc_room(180.0, 72.0, T_SUP)
v_s = cfm(m_s, 72.0)
for q2 in (220.0, 215.0):
    m_2 = calc_room(q2, 92.0, 72.0)
    t2 = ret(q2, m_s, 72.0, "cooling")
    warn = abs(t2 - 92.0) > WARN_F + 1e-9
    show(f"R2 load {q2:.0f}: need CFM, |V_2 - V_s|, return F", cfm(m_2, 72.0),
         "{:.6f}" + f", {abs(cfm(m_2, 72.0) - v_s):.6f} (match), {t2:.8f}"
         + f"  miss {abs(t2 - 92.0):.6f}  {'WARNING' if warn else 'none'}")
show("stream m_s (R1 = R2 = C1), lb/hr", m_s)
show("V_s = R2 result cfm (at 72 F)", v_s)
t2 = ret(220.0, m_s, 72.0, "cooling")
show("C1 load with R2 220, BTU/hr", m_s * CP * (t2 - T_SUP))
print("  warning R2 (room_setpoint_missed, field parameters.airflow_mode, related [R1]):")
print(f"    Room R2: it carries {v_s:.1f} CFM, the flow Room R1 sets, and reaches {t2:.1f} F, "
      f"not its 92.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream "
      f"or lower the supply air temperature.")

# ---------------------------------------------------------------- RC-V19
# Parallel-then-return layout: D1 C1.out -> DJ1, D2 DJ1 -> R1.in, D3 R1.out -> DJ2,
# D4 DJ1 -> R3.in, D5 R3.out -> DJ2, D6 DJ2 -> R2.in, D7 R2.out -> C1.in.
print()
print("RC-V19 KNOWN LIMITATION (67.8, V2.1-T16): a forward Transfer branch that the seeded")
print("      first pass shows backwards. Layout D1 C1.out -> DJ1, D2 DJ1 -> R1.in,")
print("      D3 R1.out -> DJ2, D4 DJ1 -> R3.in, D5 R3.out -> DJ2, D6 DJ2 -> R2.in,")
print("      D7 R2.out -> C1.in; R1 Calculated cooling 12000 @ 65; R3 Transfer cooling")
print("      2000 @ 62; R2 Calculated cooling 16000 @ 75")
m1 = calc_room(12000.0, 65.0, T_SUP)
m2_seed = calc_room(16000.0, 75.0, T_SUP)
# Converged: R2's supply is the DJ2 mix of R1 (65 F) and R3; energy balance over
# everything between the coil and R2's outlet gives m2 cp (75 - 55) = 12000+2000+16000.
m2 = (12000.0 + 2000.0 + 16000.0) / (CP * (75.0 - T_SUP))
m3 = m2 - m1
t3 = ret(2000.0, m3, T_SUP, "cooling")
t_mix = (m1 * 65.0 + m3 * t3) / m2
show("proxies Q/20: R3 = R2 - R1", 16000.0 / 20.0 - 12000.0 / 20.0, "{:.1f} (forward)")
show("pass 1 at the 55 F seed: R3 = R2 - R1, lb/hr", m2_seed - m1, "{:.6f} (backwards)")
show("converged R2 (= C1), lb/hr", m2)
show("converged R3 = R2 - R1 (forward), lb/hr", m3)
show("R3 return, F", t3)
show("R3 miss |T_ret - 62| F (no warning)", abs(t3 - 62.0))
show("R2 supply (DJ2 mix), F", t_mix)
show("R2 own rule at that supply, lb/hr (= R2)", calc_room(16000.0, 75.0, t_mix))
show("C1 load, BTU/hr", m2 * CP * (75.0 - T_SUP))
print("  physically ok. With the T15 round-1 design, pass 1 reports reverse_flow on D4, D5;")
print("  V2.1-T16 must make it ok.")

# ---------------------------------------------------------------- RC-V20
print()
print("RC-V20 KNOWN LIMITATION (67.8, Q-V2.1-14): equal room loads cancel the proxies.")
print("      RC-V16 with R2 Calculated cooling 12000 @ 85")
m1 = calc_room(12000.0, 65.0, T_SUP)
m2 = calc_room(12000.0, 85.0, 65.0)
show("proxies Q/20: R3 = R1 - R2", 12000.0 / 20.0 - 12000.0 / 20.0, "{:.1f} (zero_flow, 15.1)")
show("real R3 = R1 - R2 (forward), lb/hr", m1 - m2)
show("R3 return, F", ret(1000.0, m1 - m2, 65.0, "cooling"))

# ---------------------------------------------------------------- 67.10.10 (V2.1-T17)
# The general proxy rule (owner, Q-V2.1-14 (b)): every proxy is the load's own flow
# rule at its seed temperature, the flow the iteration's seed step gives it. Every
# room below is seeded at the coil setpoint (55 F), the nearest source upstream.
print()
print("V2.1-T17 (67.10.10): stage-3 proxies = each governor's own rule at its 55 F seed")
for name, q1, sp1, q2, sp2 in (("RC-V16", 12000.0, 65.0, 16000.0, 85.0),
                               ("RC-V17", 12000.0, 65.0, 30000.0, 85.0),
                               ("RC-V20", 12000.0, 65.0, 12000.0, 85.0)):
    p1, p2 = calc_room(q1, sp1, T_SUP), calc_room(q2, sp2, T_SUP)
    show(f"{name}: R1, R2, R3 = R1 - R2, lb/hr", p1,
         "{:.6f}" + f", {p2:.6f}, {p1 - p2:.6f} (sensed: sign not judged; non-zero)")
p1, p2 = calc_room(12000.0, 65.0, T_SUP), calc_room(16000.0, 75.0, T_SUP)
show("RC-V19: R1, R2, R3 = R2 - R1, lb/hr", p1,
     "{:.6f}" + f", {p2:.6f}, {p2 - p1:.6f} (= pass 1; T17 alone still refuses RC-V19)")

print()
print("RC-V20 under V2.1-T17 (67.10.10): ok, one warning (split-return layout;")
print("      R1 Calculated cooling 12000 @ 65; R2 Calculated cooling 12000 @ 85;")
print("      R3 Transfer cooling 1000 @ 68)")
m1 = calc_room(12000.0, 65.0, T_SUP)
m2 = calc_room(12000.0, 85.0, 65.0)
m3 = m1 - m2
t3 = ret(1000.0, m3, 65.0, "cooling")
t_mix = (m2 * 85.0 + m3 * t3) / m1
show("R1 mass flow (= C1), lb/hr", m1)
show("R2 mass flow (supply = R1 return 65 F), lb/hr", m2)
show("R3 mass flow = R1 - R2 (forward), lb/hr", m3)
show("R2 result cfm (at 65 F)", cfm(m2, 65.0))
show("R3 result cfm (at 65 F)", cfm(m3, 65.0))
show("R3 return, F", t3)
show("R3 miss |T_ret - 68| F (> 0.5: warning)", abs(t3 - 68.0))
show("DJ1 mix = C1 entering air, F", t_mix)
show("C1 load, BTU/hr", m1 * CP * (t_mix - T_SUP))
show("C1 cfm at its entering air", cfm(m1, t_mix))
print("  warning R3 (room_setpoint_missed, field parameters.airflow_mode, related []):")
print(f"    Room R3: in Transfer mode it takes {cfm(m3, 65.0):.1f} CFM from its duct stream "
      f"and reaches {t3:.1f} F, not its 68.0 F setpoint. To reach the setpoint, lower the "
      f"airflow of its duct stream or raise the supply air temperature.")
