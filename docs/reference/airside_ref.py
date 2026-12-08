"""Independent reference values for PLAN Part 6 (v2 Phase 1, air side).

Hand calculation from the Modelica Buildings Library v14.0.0 equations
(DryCoilEffectivenessNTU, PartialEffectivenessNTU, HADryCoil, epsilon_C,
epsilon_ntuZ, ntu_epsilonZ, regNonZeroPower, smoothMin/Max, regStep,
spliceFunction), Buildings.Media.Air (cp, enthalpy) and
Buildings.Utilities.Psychrometrics.Functions.density_pTX (X_w = 0).
Water: IAPWS-IF97 (iapws 1.5.5, IAPWS97) at 50 psia, independent of the
engine's own IF97 code. Run: pip install iapws==1.5.5; python airside_ref.py
"""
import math
from iapws import IAPWS97

# ---------------------------------------------------------------- units
P_W = 50 * 0.00689475729            # MPa, water reference pressure
K = lambda f: (f - 32) * 5 / 9 + 273.15
LBFT3 = 0.062427960576145           # lb/ft3 per kg/m3
GAL_FT3 = 7.480519480519
W_PER_BTUHR = 1055.05585262 / 3600  # W per BTU/hr
WK_PER_BTUHRF = W_PER_BTUHR * 9 / 5 # W/K per BTU/(hr F)
KG_S_PER_LB_HR = 0.45359237 / 3600

# ---------------------------------------------------------------- water
def w(f):
    return IAPWS97(T=K(f), P=P_W)
h_w = lambda f: w(f).h / 2.326                   # BTU/lb
cp_w = lambda f: w(f).cp / 4.1868                # BTU/(lb F)
rho_w = lambda f: w(f).rho * LBFT3               # lb/ft3
def t_w_of_h(x, lo=32.0, hi=250.0):
    for _ in range(80):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if h_w(mid) < x else (lo, mid)
    return (lo + hi) / 2
gpm = lambda m, t: m / rho_w(t) * GAL_FT3 / 60
lbhr_from_gpm = lambda g, t: g * rho_w(t) * 60 / GAL_FT3

# ---------------------------------------------------------------- air
CP_A_SI = 1006.0                                 # J/(kg K), Psychrometrics.Constants.cpAir
CP_A = CP_A_SI / 4186.8                          # BTU/(lb F)
R_AIR = 8.314510 / 0.0289651159                  # J/(kg K), MSL 4.1.0 SingleGasesData.Air.R_s
P_A = 101325.0
h_a = lambda f: CP_A * (f - 32)                  # BTU/lb, h = 0 at 0 degC
rho_a = lambda f: P_A / (R_AIR * K(f)) * LBFT3   # lb/ft3
cfm = lambda m, t: m / rho_a(t) / 60
lbhr_from_cfm = lambda q, t: q * 60 * rho_a(t)

# ---------------------------------------------------------------- Buildings math
def reg_step(x, y1, y2, x_small):
    if x > x_small:
        return y1
    if x < -x_small:
        return y2
    if x_small > 0:
        return (x / x_small) * ((x / x_small) ** 2 - 3) * (y2 - y1) / 4 + (y1 + y2) / 2
    return (y1 + y2) / 2
smooth_min = lambda x1, x2, d: reg_step(x2 - x1, x1, x2, d)
smooth_max = lambda x1, x2, d: reg_step(x1 - x2, x1, x2, d)
def splice(pos, neg, x, deltax):
    lim = 0.9999999999
    s = x / deltax
    if s <= -lim:
        return neg
    if s >= lim:
        return pos
    y = (math.tanh(math.tan(s * math.asin(1))) + 1) / 2
    return pos * y + (1 - y) * neg
def reg_nonzero_power(x, n, delta=0.01):
    if abs(x) > delta:
        return abs(x) ** n
    d2, x2 = delta * delta, x * x
    y_d, yp, ypp = delta ** n, n * delta ** (n - 1), n * (n - 1) * delta ** (n - 2)
    a1 = -(yp / delta - ypp) / d2 / 8
    a3 = (ypp - 12 * a1 * d2) / 2
    a5 = y_d - d2 * (a3 + d2 * a1)
    return a5 + x2 * (a3 + x2 * a1)

PAR, CNT, XUN, XCMINMIX, XCMINUNMIX, PHASE = range(6)   # HeatExchangerFlowRegime
def eps_ntuz(ntu, z, reg):
    if reg == PAR:
        return (1 - math.exp(-ntu * (1 + z))) / (1 + z)
    if reg == CNT:
        a = z if z < 0.97 else smooth_min(z, 0.98, 0.01)
        return (1 - math.exp(-ntu * (1 - a))) / (1 - a * math.exp(-ntu * (1 - a)))
    if reg == XUN:
        a = ntu ** (-0.22)
        return 1 - math.exp((math.exp(-ntu * z * a) - 1) / (z * a))
    if reg == XCMINUNMIX:
        return (1 - math.exp(-z * (1 - math.exp(-ntu)))) / z
    if reg == XCMINMIX:
        return 1 - math.exp(-(1 - math.exp(-z * ntu)) / z)
    return 1 - math.exp(-ntu)
def ntu_epsz(eps, z, reg):
    if reg == PAR:
        a = z + 1
        assert eps < 1 / a
        return -math.log(1 - eps * a) / a
    if reg == CNT:
        a = z if z < 0.97 else smooth_min(z, 0.98, 0.01)
        return math.log((1 - eps) / (1 - eps * a)) / (a - 1)
    if reg == XUN:
        lo, hi = 1.5e-10, 1e6
        for _ in range(300):
            mid = math.sqrt(lo * hi) if hi / lo > 4 else (lo + hi) / 2
            lo, hi = (mid, hi) if eps_ntuz(mid, z, XUN) < eps else (lo, mid)
        return (lo + hi) / 2
    if reg == XCMINUNMIX:
        a = z if z > 0.03 else smooth_min(0.02, z, 0.01)
        return -math.log(1 + math.log(1 - eps * a) / a)
    if reg == XCMINMIX:
        return -math.log(1 + z * math.log(1 - eps)) / z
    return -math.log(1 - eps)
def eps_c(ua, c1, c2, reg, cmin_nom, cmax_nom, delta=1e-3):
    dmin, dmax = delta * cmin_nom, delta * cmax_nom
    cmin = smooth_min(c1, c2, dmin / 4)
    cmax = smooth_max(c1, c2, dmax / 4)
    cminnz = smooth_max(cmin, dmin, dmin / 4)
    cmaxnz = smooth_max(cmax, dmax, dmax / 4)
    z = cmin / cmaxnz + 1e-10 * dmin
    gai_eps = splice(1, 0, cmin - dmin, dmin / 2)
    gai_ntu = splice(1, delta, cmin - dmin, dmin / 2)
    ntu = gai_ntu * ua / cminnz
    return gai_eps * eps_ntuz(ntu, z, reg), ntu, z

# configurations (HeatExchangerConfiguration), stream 1 = water, stream 2 = air
CONF = {"parallel_flow": 0, "counter_flow": 1, "cross_flow_unmixed": 2,
        "cross_flow_water_mixed_air_unmixed": 3, "cross_flow_water_unmixed_air_mixed": 4}
def regime(conf, c1, c2):
    if conf == "cross_flow_water_mixed_air_unmixed":
        return XCMINMIX if c1 < c2 else XCMINUNMIX
    if conf == "cross_flow_water_unmixed_air_mixed":
        return XCMINUNMIX if c1 < c2 else XCMINMIX
    return {"parallel_flow": PAR, "counter_flow": CNT, "cross_flow_unmixed": XUN}[conf]

class Coil:
    """Nominal data in IP; internals in SI (W/K) as in Modelica."""
    def __init__(s, q, g, a, tw, ta, conf, r=2 / 3, n_w=0.85, n_a=0.8):
        s.q, s.tw, s.ta, s.conf, s.r, s.nw, s.na = q, tw, ta, conf, r, n_w, n_a
        s.mw = lbhr_from_gpm(g, tw)                  # lb/hr
        s.ma = lbhr_from_cfm(a, ta)
        s.c1 = s.mw * cp_w(tw) * WK_PER_BTUHRF       # W/K
        s.c2 = s.ma * CP_A * WK_PER_BTUHRF
        s.cmin, s.cmax = min(s.c1, s.c2), max(s.c1, s.c2)
        s.z = s.cmin / s.cmax
        s.eps = abs(q * W_PER_BTUHR / ((tw - ta) * 5 / 9 * s.cmin))
        s.reg = regime(conf, s.c1, s.c2)
        s.ntu = ntu_epsz(s.eps, s.z, s.reg)
        s.ua = s.ntu * s.cmin                        # W/K
        s.haw = s.ua * (r + 1) / r
        s.haa = r * s.haw
    def run(s, mw, ma, twin, tain):
        """Forward: flows lb/hr, temperatures F -> (Q BTU/hr, eps, UA BTU/hr F)."""
        hw = s.haw * reg_nonzero_power(mw / s.mw, s.nw, 0.1)
        ha = s.haa * reg_nonzero_power(ma / s.ma, s.na, 0.1)
        ua = 1 / (1 / hw + 1 / ha)
        c1 = mw * cp_w(twin) * WK_PER_BTUHRF
        c2 = ma * CP_A * WK_PER_BTUHRF
        e, _, _ = eps_c(ua, c1, c2, s.reg, s.cmin, s.cmax)
        qmax = min(c1, c2) * abs(twin - tain) * 5 / 9     # W
        return e * qmax / W_PER_BTUHR, e, ua / WK_PER_BTUHRF
    def water_flow(s, qreq, ma, twin, tain, ratio=2.0):
        lo, hi = 0.0, ratio * s.mw
        if s.run(hi, ma, twin, tain)[0] < qreq:
            return None
        for _ in range(200):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if s.run(mid, ma, twin, tain)[0] < qreq else (lo, mid)
            if hi - lo <= 1e-13 * hi:
                break
        return (lo + hi) / 2

def show(name, **kv):
    print(name + ": " + ", ".join(f"{k}={v:.10g}" for k, v in kv.items()))

print("== properties")
show("air", cp_btu_lb_f=CP_A, R=R_AIR, rho55=rho_a(55), rho60=rho_a(60), rho75=rho_a(75),
     rho_68=rho_a(68), h55=h_a(55), h75=h_a(75))
for t in (44, 55.0, 140, 170, 180):
    show(f"water {t}", h=h_w(t), cp=cp_w(t), rho=rho_w(t))

print("== eps/NTU function vectors")
for reg in range(6):
    for ntu, z in ((0.5, 0.25), (1.5, 0.6), (3.0, 0.95), (2.0, 1.0)):
        if reg == PHASE and z != 0.25:
            continue
        e = eps_ntuz(ntu, z, reg)
        back = ntu_epsz(e, z, reg) if not (reg == PAR and e >= 1 / (1 + z)) else float('nan')
        show(f"reg{reg} NTU={ntu} Z={z}", eps=e, ntu_back=back)

def coil_case(label, coil, fw, fa, twin, tain):
    mw, ma = fw * coil.mw, fa * coil.ma
    q, e, ua = coil.run(mw, ma, twin, tain)
    sgn = 1 if twin > tain else -1
    ta_out = tain + sgn * q / (ma * CP_A)
    tw_out = t_w_of_h(h_w(twin) - sgn * q / mw)
    show(label, m_w_lb_hr=mw, m_a_lb_hr=ma, Q=q, eps=e, UA_btuhrF=ua, T_air_out=ta_out, T_w_out=tw_out)

print("== coils")
C = Coil(100000, 10, 2000, 180, 60, "counter_flow")
show("C nominal", m_w=C.mw, m_a=C.ma, C1_WK=C.c1, C2_WK=C.c2, Z=C.z, eps=C.eps, NTU=C.ntu,
     UA_btuhrF=C.ua / WK_PER_BTUHRF, hAw=C.haw / WK_PER_BTUHRF, hAa=C.haa / WK_PER_BTUHRF)
coil_case("C @nominal", C, 1, 1, 180, 60)
coil_case("C @part 50%w 70%a, 170/65", C, 0.5, 0.7, 170, 65)
coil_case("C @low 5%w 70%a, 170/65", C, 0.05, 0.7, 170, 65)

X = Coil(60000, 12, 2500, 44, 80, "cross_flow_unmixed")
show("X nominal", m_w=X.mw, m_a=X.ma, C1_WK=X.c1, C2_WK=X.c2, Z=X.z, eps=X.eps, NTU=X.ntu,
     UA_btuhrF=X.ua / WK_PER_BTUHRF)
coil_case("X @nominal", X, 1, 1, 44, 80)
coil_case("X @part 60%w 60%a, 44/78", X, 0.6, 0.6, 44, 78)

M = Coil(100000, 10, 2000, 180, 60, "cross_flow_water_mixed_air_unmixed")
show("M nominal", reg=M.reg, Z=M.z, eps=M.eps, NTU=M.ntu, UA_btuhrF=M.ua / WK_PER_BTUHRF)
coil_case("M @nominal", M, 1, 1, 180, 60)
coil_case("M @part 50%w 70%a, 170/65", M, 0.5, 0.7, 170, 65)

P = Coil(100000, 10, 2000, 180, 60, "parallel_flow")
show("P nominal", eps=P.eps, NTU=P.ntu, UA_btuhrF=P.ua / WK_PER_BTUHRF)
U = Coil(100000, 10, 2000, 180, 60, "cross_flow_water_unmixed_air_mixed")
show("U nominal", reg=U.reg, eps=U.eps, NTU=U.ntu, UA_btuhrF=U.ua / WK_PER_BTUHRF)

print("== inverse (water flow for a setpoint)")
ma = lbhr_from_cfm(1600, 65)
qreq = ma * CP_A * (95 - 65)
mw = C.water_flow(qreq, ma, 170, 65)
q, e, ua = C.run(mw, ma, 170, 65)
show("C inverse 1600cfm@65F -> 95F, EWT 170", m_a=ma, Q_req=qreq, m_w=mw, gpm_in=gpm(mw, 170),
     ratio=mw / C.mw, eps=e, UA=ua, T_w_out=t_w_of_h(h_w(170) - qreq / mw))
show("C max-flow capacity 1600cfm@65F EWT 170", Q_at_2x=C.run(2 * C.mw, ma, 170, 65)[0],
     Tsa_max=65 + C.run(2 * C.mw, ma, 170, 65)[0] / (ma * CP_A))

print("== rooms")
m1 = 24000 / (CP_A * 20)
show("R single 24000@75, supply 55", m=m1, cfm55=cfm(m1, 55))
m2 = 12000 / (CP_A * 17)
tmix = (m1 * 75 + m2 * 72) / (m1 + m2)
show("two rooms R1 24000@75 R2 12000@72 supply 55", m1=m1, m2=m2, mtot=m1 + m2, Tmix=tmix,
     coil_load=(m1 + m2) * CP_A * (tmix - 55), cfm1=cfm(m1, 55), cfm2=cfm(m2, 55),
     cfm_tot_in=cfm(m1 + m2, tmix))

print("== coupled V2.1-6: chiller 44 F, two cooling Air side coils in parallel")
TCH = 44.0
A1 = Coil(60000, 12, 2500, 44, 78, "counter_flow")
A2 = Coil(40000, 8, 1800, 44, 78, "cross_flow_unmixed")
rooms1 = [(24000, 75), (12000, 72)]
rooms2 = [(20000, 74)]
out = []
for name, coil, tsa, rooms in (("C1", A1, 55.0, rooms1), ("C2", A2, 56.0, rooms2)):
    ms = [q / (CP_A * (tr - tsa)) for q, tr in rooms]
    ma_ = sum(ms)
    tin = sum(m * tr for m, (_, tr) in zip(ms, rooms)) / ma_
    qreq_ = ma_ * CP_A * (tin - tsa)
    mw_ = coil.water_flow(qreq_, ma_, TCH, tin)
    q_, e_, ua_ = coil.run(mw_, ma_, TCH, tin)
    hout = h_w(TCH) + qreq_ / mw_
    show(name, room_flows=ms[0], room_flow2=ms[-1], m_air=ma_, cfm_in=cfm(ma_, tin), T_air_in=tin,
         Q=qreq_, m_w=mw_, gpm=gpm(mw_, TCH), ratio=mw_ / coil.mw, eps=e_, UA=ua_,
         T_w_out=t_w_of_h(hout), Q_check=q_)
    for (qr, tr), m in zip(rooms, ms):
        show(f"   room {qr}@{tr}", m=m, cfm_supply=cfm(m, tsa))
    out.append((mw_, hout, qreq_))
mtot = sum(o[0] for o in out)
hret = sum(o[0] * o[1] for o in out) / mtot
show("chiller", m=mtot, gpm=gpm(mtot, TCH), T_return=t_w_of_h(hret), load=mtot * (hret - h_w(TCH)),
     sum_coil_loads=sum(o[2] for o in out))
