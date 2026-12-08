"""Extra reference values for PLAN Part 6 (defaults, error fixtures, monotonicity).
Imports airside_ref.py (same folder). Run: python airside_ref_extra.py"""
import contextlib
import importlib.util
import io
import math
import os

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("ref", os.path.join(here, "airside_ref.py"))
ref = importlib.util.module_from_spec(spec)
with contextlib.redirect_stdout(io.StringIO()):
    spec.loader.exec_module(ref)
show, Coil, CP_A = ref.show, ref.Coil, ref.CP_A

print("== UI defaults for a new Air side coil")
for label, args in (("heating default", (40000, 4, 1000, 180, 60, "counter_flow")),
                    ("cooling default", (24000, 4.8, 800, 44, 78, "counter_flow"))):
    c = Coil(*args)
    show(label, m_w=c.mw, m_a=c.ma, Z=c.z, eps=c.eps, NTU=c.ntu, UA=c.ua / ref.WK_PER_BTUHRF)

print("== eps_max per configuration at coil C nominal Z (nominal-data check)")
C = Coil(100000, 10, 2000, 180, 60, "counter_flow")
z = C.z
show("eps_max", parallel=1 / (1 + z), counter=1.0, cross_unmixed=1.0,
     cmin_mixed=1 - math.exp(-1 / z), cmin_unmixed=(1 - math.exp(-z)) / z, eps_nom=C.eps)
# An infeasible nominal: parallel flow, 10 GPM / 2000 CFM, 180/60, capacity 200,000 BTU/hr
qmax = min(C.c1, C.c2) / ref.W_PER_BTUHR * (180 - 60) * 5 / 9
show("parallel infeasible nominal", qmax_btuhr=qmax, eps_req=200000 / qmax, eps_max_parallel=1 / (1 + z),
     q_limit_parallel=qmax / (1 + z))

print("== capacity-exceeded fixture: coil C, EWT 170, room heating 96000 BTU/hr at 65 F, coil setpoint 120 F")
ma = 96000 / (CP_A * (120 - 65))
q2 = C.run(2 * C.mw, ma, 170, 65)[0]
show("capacity", m_a=ma, Q_req=96000, Q_at_2x=q2, gpm_max=ref.gpm(2 * C.mw, 170),
     Tsa_max=65 + q2 / (ma * CP_A), found=float(C.water_flow(96000, ma, 170, 65) is not None))
ma2 = 96000 / (CP_A * (110 - 65))
mw2 = C.water_flow(96000, ma2, 170, 65)
q_, e_, ua_ = C.run(mw2, ma2, 170, 65)
show("reachable at 110 F setpoint", m_a=ma2, m_w=mw2, ratio=mw2 / C.mw, gpm=ref.gpm(mw2, 170), eps=e_, UA=ua_,
     T_w_out=ref.t_w_of_h(ref.h_w(170) - 96000 / mw2))

print("== heating room: 30000 BTU/hr at 70 F, supply 95 F")
m = 30000 / (CP_A * 25)
show("heating room", m=m, cfm_supply=ref.cfm(m, 95), cfm_return=ref.cfm(m, 70))

print("== monotonicity of Q(m_w) on [0, 2 m_nom] (C at 1600 cfm 170/65; X at 60% air 44/78)")
for name, coil, ma_, tw, ta in (("C", C, ref.lbhr_from_cfm(1600, 65), 170, 65),
                               ("X", Coil(60000, 12, 2500, 44, 80, "cross_flow_unmixed"), 0.6 * Coil(60000, 12, 2500, 44, 80, "cross_flow_unmixed").ma, 44, 78)):
    prev, worst, n = -1.0, 0.0, 20000
    for i in range(n + 1):
        q = abs(coil.run(2 * coil.mw * i / n, ma_, tw, ta)[0])
        worst = min(worst, q - prev)
        prev = q
    show(f"monotone {name}", min_step=worst, q0=abs(coil.run(0.0, ma_, tw, ta)[0]))

print("== SI factors")
show("SI", L_s_per_cfm=0.028316846592 * 1000 / 60, cfm_per_L_s=60 / (0.028316846592 * 1000),
     W_K_per_btuhrF=ref.WK_PER_BTUHRF, cp_air_btu_lb_f=CP_A,
     air_T_min_F=(200 - 273.15) * 9 / 5 + 32, air_T_max_F=(423.15 - 273.15) * 9 / 5 + 32)
