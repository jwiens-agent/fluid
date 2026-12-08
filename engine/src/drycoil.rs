//! Rated dry coil (sections 57 and 61 of `docs/PLAN.md`): a Rust port of the
//! steady-state equations of `Buildings.Fluid.HeatExchangers.DryCoilEffectivenessNTU`.
//!
//! The equations, constants and regularizations follow the Modelica Buildings
//! Library v14.0.0 (Copyright (c) 1998-2026 Modelica Association, the
//! International Building Performance Simulation Association (IBPSA), The
//! Regents of the University of California through Lawrence Berkeley National
//! Laboratory, and contributors; revised 3-clause BSD licence,
//! <https://github.com/lbl-srg/modelica-buildings>). This file is a Rust port
//! of those equations and contains no Modelica source. The licence text is in
//! `THIRD_PARTY_NOTICES.md` at the repository root.
//!
//! Source classes (file names are under `Buildings/` in the v14.0.0 tag):
//!
//! | Modelica class | File |
//! |---|---|
//! | `Fluid.HeatExchangers.DryCoilEffectivenessNTU` | `Fluid/HeatExchangers/DryCoilEffectivenessNTU.mo` |
//! | `Fluid.HeatExchangers.BaseClasses.PartialEffectivenessNTU` | `Fluid/HeatExchangers/BaseClasses/PartialEffectivenessNTU.mo` |
//! | `Fluid.HeatExchangers.BaseClasses.PartialEffectiveness` | `Fluid/HeatExchangers/BaseClasses/PartialEffectiveness.mo` |
//! | `Fluid.HeatExchangers.BaseClasses.HADryCoil` | `Fluid/HeatExchangers/BaseClasses/HADryCoil.mo` |
//! | `Fluid.HeatExchangers.BaseClasses.epsilon_C` | `Fluid/HeatExchangers/BaseClasses/epsilon_C.mo` |
//! | `Fluid.HeatExchangers.BaseClasses.epsilon_ntuZ` | `Fluid/HeatExchangers/BaseClasses/epsilon_ntuZ.mo` |
//! | `Fluid.HeatExchangers.BaseClasses.ntu_epsilonZ` | `Fluid/HeatExchangers/BaseClasses/ntu_epsilonZ.mo` |
//! | `Fluid.Types.HeatExchangerConfiguration`, `HeatExchangerFlowRegime` | `Fluid/Types.mo` |
//! | `Utilities.Math.Functions.regNonZeroPower`, `smoothMin`, `smoothMax`, `regStep`, `spliceFunction` | `Utilities/Math/Functions/*.mo` |
//!
//! In `DryCoilEffectivenessNTU` stream 1 is water and stream 2 is air; the
//! comments keep that numbering (`C1`, `C2`, `m1`, `m2`).
//!
//! # Units
//!
//! The API takes and returns US units (lb/hr, BTU/hr, BTU/(lb·F), F). All the
//! arithmetic inside is in SI (W/K, kg/s, K, J/(kg·K)), exactly as in Modelica,
//! so the regularization constants mean what they mean there (plan L12).
//!
//! # Deliberate differences from Modelica (plan 57.6)
//!
//! Water cp is supplied by the caller (nominal: at the nominal entering water
//! temperature; operating: at the actual inlet), not the constant 4184 of
//! `Buildings.Media.Water`. The model is steady state and the flow regime is
//! fixed from the nominal condition (`use_dynamicFlowRegime = false`).
//!
//! This module is pure: it knows nothing about the graph, the media or the
//! network, so it can be built and tested on its own.

/// The maximum water flow, as a multiple of the nominal water flow, used when
/// the coil has no `max_water_gpm` of its own (plan L14, 57.5).
pub const DEFAULT_MAX_WATER_FLOW_RATIO: f64 = 2.0;

/// W per BTU/hr (International Table BTU, 1055.05585262 J).
const W_PER_BTU_HR: f64 = 1055.05585262 / 3600.0;
/// W/K per BTU/(hr·F).
const W_K_PER_BTU_HR_F: f64 = W_PER_BTU_HR * 9.0 / 5.0;
/// kg/s per lb/hr (avoirdupois pound, 0.45359237 kg).
const KG_S_PER_LB_HR: f64 = 0.45359237 / 3600.0;
/// J/(kg·K) per BTU/(lb·F).
const J_KG_K_PER_BTU_LB_F: f64 = 4186.8;
/// K per F (a temperature difference).
const K_PER_F: f64 = 5.0 / 9.0;

/// `delta` of `epsilon_C` as called by `PartialEffectiveness`.
const EPS_C_DELTA: f64 = 1e-3;
/// The `delta` argument of `regNonZeroPower` used by `HADryCoil`.
const HA_REG_DELTA: f64 = 0.1;

/// Bisection stops when the bracket is this fraction of the bracket's start
/// (plan L13).
const BISECT_REL_TOL: f64 = 1e-14;
/// Bisection stops after this many halvings (plan L13).
const BISECT_MAX_ITER: usize = 100;

/// Heat exchanger configuration of the coil: Port of
/// `Buildings.Fluid.Types.HeatExchangerConfiguration` (Types.mo), Buildings
/// v14.0.0. `ConstantTemperaturePhaseChange` is not offered (plan L11).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Configuration {
    ParallelFlow,
    CounterFlow,
    CrossFlowUnmixed,
    CrossFlowWaterMixedAirUnmixed,
    CrossFlowWaterUnmixedAirMixed,
}

/// Flow regime of the effectiveness-NTU relation: Port of
/// `Buildings.Fluid.Types.HeatExchangerFlowRegime` (Types.mo), Buildings
/// v14.0.0. The discriminants are the enumeration's `Integer` order.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FlowRegime {
    ParallelFlow = 1,
    CounterFlow = 2,
    CrossFlowUnmixed = 3,
    CrossFlowCMinMixedCMaxUnmixed = 4,
    CrossFlowCMinUnmixedCMaxMixed = 5,
}

// ---------------------------------------------------------------------------
// Regularizations
// ---------------------------------------------------------------------------

/// Port of `Buildings.Utilities.Math.Functions.regStep`
/// (`Utilities/Math/Functions/regStep.mo`), Buildings v14.0.0.
///
/// Smooth approximation of `if x > 0 then y1 else y2`, exact outside
/// `[-x_small, x_small]`.
pub(crate) fn reg_step(x: f64, y1: f64, y2: f64, x_small: f64) -> f64 {
    if x > x_small {
        y1
    } else if x < -x_small {
        y2
    } else if x_small > 0.0 {
        let s = x / x_small;
        s * (s * s - 3.0) * (y2 - y1) / 4.0 + (y1 + y2) / 2.0
    } else {
        (y1 + y2) / 2.0
    }
}

/// Port of `Buildings.Utilities.Math.Functions.smoothMin`
/// (`Utilities/Math/Functions/smoothMin.mo`), Buildings v14.0.0.
pub(crate) fn smooth_min(x1: f64, x2: f64, delta_x: f64) -> f64 {
    reg_step(x2 - x1, x1, x2, delta_x)
}

/// Port of `Buildings.Utilities.Math.Functions.smoothMax`
/// (`Utilities/Math/Functions/smoothMax.mo`), Buildings v14.0.0.
pub(crate) fn smooth_max(x1: f64, x2: f64, delta_x: f64) -> f64 {
    reg_step(x1 - x2, x1, x2, delta_x)
}

/// Port of `Buildings.Utilities.Math.Functions.spliceFunction`
/// (`Utilities/Math/Functions/spliceFunction.mo`), Buildings v14.0.0.
pub(crate) fn splice_function(pos: f64, neg: f64, x: f64, deltax: f64) -> f64 {
    const LIM: f64 = 0.9999999999;
    let scaled = x / deltax;
    if scaled <= -LIM {
        neg
    } else if scaled >= LIM {
        pos
    } else {
        // asin(1) = pi/2
        let y = ((scaled * std::f64::consts::FRAC_PI_2).tan().tanh() + 1.0) / 2.0;
        pos * y + (1.0 - y) * neg
    }
}

/// Port of `Buildings.Utilities.Math.Functions.regNonZeroPower`
/// (`Utilities/Math/Functions/regNonZeroPower.mo`), Buildings v14.0.0.
///
/// `|x|^n`, replaced inside `|x| <= delta` by an even polynomial that is
/// non-zero at `x = 0`.
pub(crate) fn reg_non_zero_power(x: f64, n: f64, delta: f64) -> f64 {
    if x.abs() > delta {
        x.abs().powf(n)
    } else {
        let delta2 = delta * delta;
        let x2 = x * x;
        let y_d = delta.powf(n);
        let yp_d = n * delta.powf(n - 1.0);
        let ypp_d = n * (n - 1.0) * delta.powf(n - 2.0);
        let a1 = -(yp_d / delta - ypp_d) / delta2 / 8.0;
        let a3 = (ypp_d - 12.0 * a1 * delta2) / 2.0;
        let a5 = y_d - delta2 * (a3 + delta2 * a1);
        a5 + x2 * (a3 + x2 * a1)
    }
}

// ---------------------------------------------------------------------------
// Effectiveness-NTU relations
// ---------------------------------------------------------------------------

/// Port of `Buildings.Fluid.HeatExchangers.BaseClasses.epsilon_ntuZ`
/// (`Fluid/HeatExchangers/BaseClasses/epsilon_ntuZ.mo`), Buildings v14.0.0.
///
/// Effectiveness for a number of transfer units `ntu` and a capacity-rate
/// ratio `z = CMin/CMax`.
pub(crate) fn epsilon_ntu_z(ntu: f64, z: f64, regime: FlowRegime) -> f64 {
    match regime {
        FlowRegime::ParallelFlow => (1.0 - (-ntu * (1.0 + z)).exp()) / (1.0 + z),
        FlowRegime::CounterFlow => {
            // `a` constrains Z, since eps is not defined for Z = 1.
            let a = if z < 0.97 {
                z
            } else {
                smooth_min(z, 0.98, 0.01)
            };
            (1.0 - (-ntu * (1.0 - a)).exp()) / (1.0 - a * (-ntu * (1.0 - a)).exp())
        }
        FlowRegime::CrossFlowUnmixed => {
            let a = ntu.powf(-0.22);
            1.0 - (((-ntu * z * a).exp() - 1.0) / (z * a)).exp()
        }
        FlowRegime::CrossFlowCMinUnmixedCMaxMixed => {
            // Single pass, CMax mixed, CMin unmixed (a coil with one row).
            (1.0 - (-z * (1.0 - (-ntu).exp())).exp()) / z
        }
        FlowRegime::CrossFlowCMinMixedCMaxUnmixed => {
            // Single pass, CMin mixed, CMax unmixed.
            1.0 - (-(1.0 - (-z * ntu).exp()) / z).exp()
        }
    }
}

/// Port of `Buildings.Fluid.HeatExchangers.BaseClasses.ntu_epsilonZ`
/// (`Fluid/HeatExchangers/BaseClasses/ntu_epsilonZ.mo`), Buildings v14.0.0.
///
/// Number of transfer units for an effectiveness `eps`. Closed form for four
/// regimes. For `CrossFlowUnmixed` Modelica calls
/// `Modelica.Math.Nonlinear.solveOneNonlinearEquation` on `[1.5e-10, 1e6]`;
/// this port bisects the same equation on the same interval (geometric steps
/// while the bracket spans more than a factor 4, then arithmetic) to a
/// relative bracket of 1e-14.
///
/// For `CrossFlowCMinUnmixedCMaxMixed` the `a = smoothMin(0.02, Z, 0.01)`
/// guard of Modelica is left out on purpose: the inverse is the exact inverse
/// of `epsilon_ntuZ` with raw Z, so that the nominal capacity is reproduced
/// exactly (PLAN 57.6, SPEC V2.1-5). `epsilon_ntuZ` uses raw Z, and Z > 0 is
/// guaranteed by finite positive nominal flows. For `CrossFlowUnmixed` an
/// `eps` outside the values the bracket reaches returns NaN.
///
/// The caller guarantees `eps` is below the regime's maximum (`RatedCoil::new`
/// checks it). For parallel flow, `eps >= 1/(1+Z)` returns NaN (Modelica asserts).
pub(crate) fn ntu_epsilon_z(eps: f64, z: f64, regime: FlowRegime) -> f64 {
    match regime {
        FlowRegime::ParallelFlow => {
            let a = z + 1.0;
            if eps >= 1.0 / a {
                return f64::NAN;
            }
            -(1.0 - eps * a).ln() / a
        }
        FlowRegime::CounterFlow => {
            let a = if z < 0.97 {
                z
            } else {
                smooth_min(z, 0.98, 0.01)
            };
            ((1.0 - eps) / (1.0 - eps * a)).ln() / (a - 1.0)
        }
        FlowRegime::CrossFlowUnmixed => {
            let (mut lo, mut hi) = (1.5e-10_f64, 1e6_f64);
            // Check the bracket at both endpoints. An exact endpoint root is
            // returned as is; an unbracketed target is NaN (`RatedCoil::new`
            // rejects it).
            let (f_lo, f_hi) = (epsilon_ntu_z(lo, z, regime), epsilon_ntu_z(hi, z, regime));
            if f_lo == eps {
                return lo;
            }
            if f_hi == eps {
                return hi;
            }
            if !(f_lo < eps && eps < f_hi) {
                return f64::NAN;
            }
            for _ in 0..300 {
                let mid = if hi / lo > 4.0 {
                    (lo * hi).sqrt()
                } else {
                    (lo + hi) / 2.0
                };
                if epsilon_ntu_z(mid, z, regime) < eps {
                    lo = mid;
                } else {
                    hi = mid;
                }
                if hi - lo <= 1e-14 * lo {
                    break;
                }
            }
            (lo + hi) / 2.0
        }
        FlowRegime::CrossFlowCMinUnmixedCMaxMixed => -((-eps * z).ln_1p() / z).ln_1p(),
        FlowRegime::CrossFlowCMinMixedCMaxUnmixed => -(1.0 + z * (1.0 - eps).ln()).ln() / z,
    }
}

/// Port of `Buildings.Fluid.HeatExchangers.BaseClasses.epsilon_C`
/// (`Fluid/HeatExchangers/BaseClasses/epsilon_C.mo`), Buildings v14.0.0.
///
/// Effectiveness for capacity flow rates `c1`, `c2` (W/K) and a conductance
/// `ua` (W/K), smoothed so that zero flow is allowed. `cmin_nom` and
/// `cmax_nom` (W/K) set the smoothing widths (`delta` times each).
pub(crate) fn epsilon_c(
    ua: f64,
    c1: f64,
    c2: f64,
    regime: FlowRegime,
    cmin_nom: f64,
    cmax_nom: f64,
    delta: f64,
) -> f64 {
    let delta_c_min = delta * cmin_nom;
    let delta_c_max = delta * cmax_nom;
    let c_min = smooth_min(c1, c2, delta_c_min / 4.0);
    let c_max = smooth_max(c1, c2, delta_c_max / 4.0);
    // CMin and CMax, constrained to be non-zero for the eps-NTU-Z relation.
    let c_min_nz = smooth_max(c_min, delta_c_min, delta_c_min / 4.0);
    let c_max_nz = smooth_max(c_max, delta_c_max, delta_c_max / 4.0);
    let z = c_min / c_max_nz + 1e-10 * delta_c_min;
    // Gains that go to zero (eps) or to `delta` (NTU) as CMin drops below
    // deltaCMin; this is what allows zero flow.
    let gai_eps = splice_function(1.0, 0.0, c_min - delta_c_min, delta_c_min / 2.0);
    let gai_ntu = splice_function(1.0, delta, c_min - delta_c_min, delta_c_min / 2.0);
    let ntu = gai_ntu * ua / c_min_nz;
    gai_eps * epsilon_ntu_z(ntu, z, regime)
}

/// Port of the `regNonZeroPower` hA scaling of
/// `Buildings.Fluid.HeatExchangers.BaseClasses.HADryCoil`
/// (`Fluid/HeatExchangers/BaseClasses/HADryCoil.mo`), Buildings v14.0.0, with
/// `waterSideTemperatureDependent = false` and
/// `airSideTemperatureDependent = false` as set by `DryCoilEffectivenessNTU`.
///
/// `hA = hA_nominal * regNonZeroPower(m/m_nominal, n, 0.1)`.
fn ha_scaled(ha_nominal: f64, m: f64, m_nominal: f64, n: f64) -> f64 {
    ha_nominal * reg_non_zero_power(m / m_nominal, n, HA_REG_DELTA)
}

// ---------------------------------------------------------------------------
// The rated coil
// ---------------------------------------------------------------------------

/// Nominal (rating) data of a coil, in US units.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Nominal {
    /// Capacity at the rating point, BTU/hr, magnitude (> 0).
    pub capacity_btu_hr: f64,
    /// Water mass flow at the rating point, lb/hr (> 0).
    pub water_lb_hr: f64,
    /// Air mass flow at the rating point, lb/hr (> 0).
    pub air_lb_hr: f64,
    /// Entering water temperature at the rating point, F.
    pub entering_water_f: f64,
    /// Entering air temperature at the rating point, F.
    pub entering_air_f: f64,
    /// Water cp at the nominal entering water temperature, BTU/(lb·F) (plan L9).
    pub cp_water_btu_lb_f: f64,
    /// Air cp, BTU/(lb·F).
    pub cp_air_btu_lb_f: f64,
    pub configuration: Configuration,
    /// `true` for a heating coil (`mode: heating`), `false` for cooling. The
    /// plan's 57.7 sketch of this struct leaves the mode out, but AC5 needs it
    /// to report `WrongDirection`, and `water_flow_for` needs it for its
    /// water-temperature check.
    pub heating: bool,
    /// `r_nominal` of `HADryCoil`: ratio of air-side to water-side convective
    /// coefficient, 0 < r <= 1 (Modelica default 2/3 in `DryCoilEffectivenessNTU`).
    pub r_nominal: f64,
    /// Water-side exponent (Modelica default 0.85).
    pub n_w: f64,
    /// Air-side exponent (Modelica default 0.8).
    pub n_a: f64,
    /// Maximum water flow, lb/hr (`max_water_gpm` at the density at the
    /// nominal entering water temperature). `None` means
    /// `DEFAULT_MAX_WATER_FLOW_RATIO` times `water_lb_hr` (plan 57.5).
    pub max_water_lb_hr: Option<f64>,
}

/// Why a coil's nominal data cannot be used.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum NominalError {
    /// The nominal entering water is on the wrong side of the entering air for
    /// the mode: heating needs water warmer than air, cooling needs it colder.
    /// Equal temperatures, which carry no heat, are reported here too.
    WrongDirection,
    /// The nominal capacity is more than the coil can give at its nominal
    /// flows for its configuration. `max_capacity_btu_hr` is the most it can.
    EffectivenessTooHigh { max_capacity_btu_hr: f64 },
    /// An input is NaN, infinite, or not positive where it must be, or the
    /// nominal capacity is too small to rate (ε below the NTU range of
    /// `ntu_epsilonZ`).
    NotFinite,
    /// `max_water_lb_hr` is `Some(m)` with `m < water_lb_hr` (this covers
    /// `m <= 0`).
    MaxWaterBelowNominal,
}

/// Result of one operating point. Q is a magnitude (BTU/hr, >= 0); its
/// direction is given by the mode of the coil.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Operating {
    pub q_btu_hr: f64,
    pub effectiveness: f64,
    pub ua_btu_hr_f: f64,
}

/// Result of [`RatedCoil::water_flow_for`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Rated {
    /// The water mass flow, lb/hr, that gives exactly the requested load.
    Flow(f64),
    /// Even at the maximum water flow the coil gives only `q_max_btu_hr`
    /// (BTU/hr, magnitude).
    CapacityExceeded { q_max_btu_hr: f64 },
    /// The entering water is on the wrong side of the leaving-air setpoint
    /// (heating: not warmer; cooling: not colder), so no flow can reach it.
    WaterTempUnusable,
}

/// A coil with its nominal derivation done. All fields are SI.
#[derive(Debug, Clone)]
pub struct RatedCoil {
    regime: FlowRegime,
    heating: bool,
    /// Nominal conductance, W/K.
    ua_nom: f64,
    /// Nominal number of transfer units.
    ntu_nom: f64,
    /// Nominal capacity-rate ratio CMin/CMax.
    z_nom: f64,
    c_min_nom: f64,
    c_max_nom: f64,
    ha_w_nom: f64,
    ha_a_nom: f64,
    n_w: f64,
    n_a: f64,
    /// Nominal mass flows, kg/s.
    m_w_nom: f64,
    m_a_nom: f64,
    /// Air cp, J/(kg·K).
    cp_a: f64,
    // The same flows in lb/hr, as given (so the API returns what it was given).
    m_w_nom_lb_hr: f64,
    m_w_max_lb_hr: f64,
}

/// Largest effectiveness the regime allows at capacity-rate ratio `z`
/// (plan 57.3).
fn eps_max(regime: FlowRegime, z: f64) -> f64 {
    match regime {
        FlowRegime::ParallelFlow => 1.0 / (1.0 + z),
        FlowRegime::CounterFlow | FlowRegime::CrossFlowUnmixed => 1.0,
        FlowRegime::CrossFlowCMinMixedCMaxUnmixed => 1.0 - (-1.0 / z).exp(),
        FlowRegime::CrossFlowCMinUnmixedCMaxMixed => (1.0 - (-z).exp()) / z,
    }
}

impl RatedCoil {
    /// Nominal derivation.
    ///
    /// Port of the initial equations of
    /// `Buildings.Fluid.HeatExchangers.BaseClasses.PartialEffectivenessNTU`
    /// (`PartialEffectivenessNTU.mo`; nominal flow regime, `eps_nominal`,
    /// `NTU_nominal`, `UA_nominal`) and of `HADryCoil` (`hA_nominal_w`,
    /// `hA_nominal_a`), Buildings v14.0.0.
    pub fn new(n: &Nominal) -> Result<RatedCoil, NominalError> {
        let finite_positive = |x: f64| x.is_finite() && x > 0.0;
        let r = n.r_nominal;
        if !(finite_positive(n.capacity_btu_hr)
            && finite_positive(n.water_lb_hr)
            && finite_positive(n.air_lb_hr)
            && n.entering_water_f.is_finite()
            && n.entering_air_f.is_finite()
            && finite_positive(n.cp_water_btu_lb_f)
            && finite_positive(n.cp_air_btu_lb_f)
            && finite_positive(r)
            && r <= 1.0
            && finite_positive(n.n_w)
            && n.n_w <= 1.0
            && finite_positive(n.n_a)
            && n.n_a <= 1.0)
        {
            return Err(NominalError::NotFinite);
        }
        let m_w_max_lb_hr = match n.max_water_lb_hr {
            None => DEFAULT_MAX_WATER_FLOW_RATIO * n.water_lb_hr,
            Some(m) if m.is_nan() || m.is_infinite() => return Err(NominalError::NotFinite),
            Some(m) if m < n.water_lb_hr => return Err(NominalError::MaxWaterBelowNominal),
            Some(m) => m,
        };
        let dt_f = n.entering_water_f - n.entering_air_f;
        let heating = n.heating;
        // Heating needs the water warmer than the air, cooling colder. Equal
        // temperatures carry no heat and are refused in either mode.
        if (heating && dt_f <= 0.0) || (!heating && dt_f >= 0.0) {
            return Err(NominalError::WrongDirection);
        }

        let m_w_nom = n.water_lb_hr * KG_S_PER_LB_HR;
        let m_a_nom = n.air_lb_hr * KG_S_PER_LB_HR;
        let cp_a = n.cp_air_btu_lb_f * J_KG_K_PER_BTU_LB_F;
        let c1_nom = m_w_nom * n.cp_water_btu_lb_f * J_KG_K_PER_BTU_LB_F;
        let c2_nom = m_a_nom * cp_a;
        let c_min_nom = c1_nom.min(c2_nom);
        let c_max_nom = c1_nom.max(c2_nom);
        let z_nom = c_min_nom / c_max_nom;
        let q_nom = n.capacity_btu_hr * W_PER_BTU_HR;
        let dt_k = dt_f.abs() * K_PER_F;
        let eps_nom = (q_nom / (dt_k * c_min_nom)).abs();

        // Nominal flow regime (`flowRegime_nominal` of PartialEffectivenessNTU).
        let regime = match n.configuration {
            Configuration::ParallelFlow => FlowRegime::ParallelFlow,
            Configuration::CounterFlow => FlowRegime::CounterFlow,
            Configuration::CrossFlowUnmixed => FlowRegime::CrossFlowUnmixed,
            Configuration::CrossFlowWaterMixedAirUnmixed => {
                if c1_nom < c2_nom {
                    FlowRegime::CrossFlowCMinMixedCMaxUnmixed
                } else {
                    FlowRegime::CrossFlowCMinUnmixedCMaxMixed
                }
            }
            Configuration::CrossFlowWaterUnmixedAirMixed => {
                if c1_nom < c2_nom {
                    FlowRegime::CrossFlowCMinUnmixedCMaxMixed
                } else {
                    FlowRegime::CrossFlowCMinMixedCMaxUnmixed
                }
            }
        };

        let eps_limit = if regime == FlowRegime::CrossFlowUnmixed {
            epsilon_ntu_z(1e6, z_nom, regime)
        } else {
            eps_max(regime, z_nom)
        };
        let too_high = || NominalError::EffectivenessTooHigh {
            max_capacity_btu_hr: eps_limit * c_min_nom * dt_k / W_PER_BTU_HR,
        };
        if eps_nom >= eps_limit {
            return Err(too_high());
        }
        if regime == FlowRegime::CrossFlowUnmixed && eps_nom < epsilon_ntu_z(1.5e-10, z_nom, regime)
        {
            return Err(NominalError::NotFinite);
        }

        let ntu_nom = ntu_epsilon_z(eps_nom, z_nom, regime);
        let ua_nom = ntu_nom * c_min_nom;
        // HADryCoil: hA_nominal_w = UA*(r+1)/r, hA_nominal_a = r*hA_nominal_w.
        let ha_w_nom = ua_nom * (r + 1.0) / r;
        let ha_a_nom = r * ha_w_nom;
        if ![ntu_nom, ua_nom, ha_w_nom, ha_a_nom]
            .iter()
            .all(|x| finite_positive(*x))
        {
            return Err(too_high());
        }
        Ok(RatedCoil {
            regime,
            heating,
            ua_nom,
            ntu_nom,
            z_nom,
            c_min_nom,
            c_max_nom,
            ha_w_nom,
            ha_a_nom,
            n_w: n.n_w,
            n_a: n.n_a,
            m_w_nom,
            m_a_nom,
            cp_a,
            m_w_nom_lb_hr: n.water_lb_hr,
            m_w_max_lb_hr,
        })
    }

    /// Nominal conductance UA, BTU/(hr·F).
    pub fn ua_nominal_btu_hr_f(&self) -> f64 {
        self.ua_nom / W_K_PER_BTU_HR_F
    }

    /// Nominal number of transfer units.
    pub fn ntu_nominal(&self) -> f64 {
        self.ntu_nom
    }

    /// Nominal capacity-rate ratio CMin/CMax.
    pub fn z_nominal(&self) -> f64 {
        self.z_nom
    }

    /// Nominal water flow, lb/hr.
    pub fn nominal_water_lb_hr(&self) -> f64 {
        self.m_w_nom_lb_hr
    }

    /// Maximum water flow, lb/hr: the bisection bracket of
    /// [`RatedCoil::water_flow_for`] and the flow a caller uses when the coil
    /// is saturated.
    pub fn max_water_lb_hr(&self) -> f64 {
        self.m_w_max_lb_hr
    }

    /// One operating point: flows in lb/hr, water cp in BTU/(lb·F) at the
    /// water inlet, temperatures in F.
    ///
    /// Port of `Buildings.Fluid.HeatExchangers.BaseClasses.PartialEffectiveness`
    /// (`PartialEffectiveness.mo`: `C1_flow`, `C2_flow`, `QMax_flow`,
    /// `Q1_flow = eps*QMax_flow`) with `epsilon_C` and, for hA,
    /// `HADryCoil` (`hA_1`, `hA_2`) and `DryCoilEffectivenessNTU`
    /// (`UA = 1/(1/hA_1 + 1/hA_2)`), Buildings v14.0.0.
    pub fn operate(
        &self,
        m_w_lb_hr: f64,
        m_a_lb_hr: f64,
        cp_w_btu_lb_f: f64,
        t_w_in_f: f64,
        t_a_in_f: f64,
    ) -> Operating {
        let m_w = m_w_lb_hr * KG_S_PER_LB_HR;
        let m_a = m_a_lb_hr * KG_S_PER_LB_HR;
        let ha_w = ha_scaled(self.ha_w_nom, m_w, self.m_w_nom, self.n_w);
        let ha_a = ha_scaled(self.ha_a_nom, m_a, self.m_a_nom, self.n_a);
        let ua = 1.0 / (1.0 / ha_w + 1.0 / ha_a);
        let c1 = m_w * cp_w_btu_lb_f * J_KG_K_PER_BTU_LB_F;
        let c2 = m_a * self.cp_a;
        let eps = epsilon_c(
            ua,
            c1,
            c2,
            self.regime,
            self.c_min_nom,
            self.c_max_nom,
            EPS_C_DELTA,
        );
        // QMax_flow = CMin_flow*(T_in2 - T_in1); the magnitude is returned.
        let q_max = c1.min(c2) * (t_w_in_f - t_a_in_f).abs() * K_PER_F;
        Operating {
            q_btu_hr: eps * q_max / W_PER_BTU_HR,
            effectiveness: eps,
            ua_btu_hr_f: ua / W_K_PER_BTU_HR_F,
        }
    }

    /// The water flow that gives the load `q_req_btu_hr` (magnitude) at air
    /// flow `m_a_lb_hr` and the given inlet temperatures (plan 57.5, L13).
    ///
    /// Heating needs `t_w_in_f > t_set_f`; cooling needs `t_w_in_f < t_set_f`
    /// (the mode is that of the nominal data). If the load is beyond what the
    /// maximum water flow gives, the result is `CapacityExceeded`. Otherwise
    /// the flow is found by bisection on `[0, max_water_lb_hr()]`, which needs
    /// only that Q is non-decreasing in the water flow.
    pub fn water_flow_for(
        &self,
        q_req_btu_hr: f64,
        m_a_lb_hr: f64,
        cp_w_at_inlet: f64,
        t_w_in_f: f64,
        t_a_in_f: f64,
        t_set_f: f64,
    ) -> Rated {
        let usable = if self.heating {
            t_w_in_f > t_set_f
        } else {
            t_w_in_f < t_set_f
        };
        if !usable {
            return Rated::WaterTempUnusable;
        }
        let q_at = |m_w_lb_hr: f64| {
            self.operate(m_w_lb_hr, m_a_lb_hr, cp_w_at_inlet, t_w_in_f, t_a_in_f)
                .q_btu_hr
        };
        let m_max = self.m_w_max_lb_hr;
        let q_max = q_at(m_max);
        if q_max < q_req_btu_hr {
            return Rated::CapacityExceeded {
                q_max_btu_hr: q_max,
            };
        }
        if q_req_btu_hr <= 0.0 {
            return Rated::Flow(0.0);
        }
        let (mut lo, mut hi) = (0.0_f64, m_max);
        for _ in 0..BISECT_MAX_ITER {
            if hi - lo <= BISECT_REL_TOL * m_max {
                break;
            }
            let mid = (lo + hi) / 2.0;
            if q_at(mid) < q_req_btu_hr {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        Rated::Flow((lo + hi) / 2.0)
    }
}

#[cfg(test)]
mod tests {
    //! Unit tests of the pub(crate) functions. Expected values come from
    //! `docs/reference/airside_ref.out.txt` (function vectors) and from
    //! `docs/reference/airside_ref.py` run on its own Buildings-math section
    //! (branch points; the script is the independent implementation).
    use super::*;

    fn rel(a: f64, b: f64) -> f64 {
        if b == 0.0 {
            a.abs()
        } else {
            ((a - b) / b).abs()
        }
    }

    const PAR: FlowRegime = FlowRegime::ParallelFlow;
    const CNT: FlowRegime = FlowRegime::CounterFlow;
    const XUN: FlowRegime = FlowRegime::CrossFlowUnmixed;
    const XMIX: FlowRegime = FlowRegime::CrossFlowCMinMixedCMaxUnmixed;
    const XUNM: FlowRegime = FlowRegime::CrossFlowCMinUnmixedCMaxMixed;

    /// RC-E (AC1): the 20 rows of "eps/NTU function vectors" in
    /// `airside_ref.out.txt`: regimes 0..4 there are 1..5 here; each row is
    /// (NTU, Z) = (0.5, 0.25), (1.5, 0.6), (3.0, 0.95), (2.0, 1.0).
    #[test]
    fn rc_e_function_vectors() {
        let points = [(0.5, 0.25), (1.5, 0.6), (3.0, 0.95), (2.0, 1.0)];
        let table: [(FlowRegime, [f64; 4]); 5] = [
            (
                PAR,
                [0.3717908572, 0.5683012792, 0.5113436415, 0.4908421806],
            ),
            (
                CNT,
                [0.3775889264, 0.6726995773, 0.7639663949, 0.6711109131],
            ),
            (
                XUN,
                [0.3720570881, 0.6401932091, 0.6980381315, 0.6154071254],
            ),
            (
                XMIX,
                [0.3750054752, 0.6280703543, 0.6290703363, 0.5788072522],
            ),
            (
                XUNM,
                [0.3747363161, 0.6209486781, 0.6258184466, 0.5788072522],
            ),
        ];
        for (regime, eps_row) in table {
            for (&(ntu, z), &want) in points.iter().zip(&eps_row) {
                let e = epsilon_ntu_z(ntu, z, regime);
                assert!(
                    rel(e, want) < 1e-9,
                    "{regime:?} NTU={ntu} Z={z}: {e} vs {want}"
                );
                let back = ntu_epsilon_z(e, z, regime);
                assert!(
                    rel(back, ntu) < 1e-9,
                    "{regime:?} NTU={ntu} Z={z}: round trip {back}"
                );
            }
        }
    }

    /// Parallel flow cannot reach 1/(1+Z): Modelica asserts, the port gives NaN.
    #[test]
    fn parallel_flow_inverse_above_limit_is_nan() {
        assert!(ntu_epsilon_z(0.8, 0.25, PAR).is_nan());
        assert!(ntu_epsilon_z(0.79, 0.25, PAR).is_finite());
    }

    /// AC2: regNonZeroPower at |x| = delta +- eps, 0 and the polynomial
    /// interior, against `airside_ref.py` (`reg_nonzero_power`, delta 0.1).
    #[test]
    fn reg_non_zero_power_branch_points() {
        let cases: [(f64, f64, f64); 22] = [
            (0.85, 0.099999999, 0.14125375326161854),
            (0.85, 0.1, 0.14125375446227545),
            (0.85, 0.100000001, 0.14125375566293236),
            (0.85, 0.05, 0.08652068347053558),
            (0.85, 0.0, 0.06396146569244913),
            (0.85, -0.05, 0.08652068347053558),
            (0.85, -0.1, 0.14125375446227545),
            (0.85, -0.100000001, 0.14125375566293236),
            (0.85, 0.5, 0.5547847360339225),
            (0.85, 1.0, 1.0),
            (0.85, -1.0, 1.0),
            (0.8, 0.099999999, 0.15848931797819676),
            (0.8, 0.1, 0.15848931924611134),
            (0.8, 0.100000001, 0.1584893205140259),
            (0.8, 0.05, 0.10024449442316542),
            (0.8, 0.0, 0.07607487323813344),
            (0.8, -0.05, 0.10024449442316542),
            (0.8, -0.1, 0.15848931924611134),
            (0.8, -0.100000001, 0.1584893205140259),
            (0.8, 0.5, 0.5743491774985174),
            (0.8, 1.0, 1.0),
            (0.8, -1.0, 1.0),
        ];
        for (n, x, want) in cases {
            let got = reg_non_zero_power(x, n, 0.1);
            assert!(rel(got, want) < 1e-12, "n={n} x={x}: {got} vs {want}");
        }
        // Continuous across the branch: the jump at |x| = delta is below 1e-9.
        for n in [0.85, 0.8] {
            let inside = reg_non_zero_power(0.1, n, 0.1);
            let outside = reg_non_zero_power(0.1 + 1e-12, n, 0.1);
            assert!((inside - outside).abs() < 1e-9);
        }
    }

    /// AC2: spliceFunction at +-0.9999999999 (scaled) and inside, `airside_ref.py`
    /// (`splice`, pos 1, neg 0, deltax 0.5).
    #[test]
    fn splice_function_branch_points() {
        let cases = [
            (-0.6, 0.0),
            (-0.5 * 0.9999999999, 0.0),
            (-0.5 * 0.9999999998, 0.0),
            (-0.25, 0.11920292202211757),
            (0.0, 0.5),
            (0.25, 0.8807970779778824),
            (0.5 * 0.9999999998, 1.0),
            (0.5 * 0.9999999999, 1.0),
            (0.6, 1.0),
        ];
        for (x, want) in cases {
            let got = splice_function(1.0, 0.0, x, 0.5);
            assert!((got - want).abs() < 1e-12, "x={x}: {got} vs {want}");
        }
        // Continuity across the limit, both sides.
        let lim = 0.9999999999 * 0.5;
        let below = splice_function(1.0, 0.0, lim - 1e-13, 0.5);
        let above = splice_function(1.0, 0.0, lim + 1e-13, 0.5);
        assert!((above - below).abs() < 1e-9);
        let below = splice_function(1.0, 0.0, -lim - 1e-13, 0.5);
        let above = splice_function(1.0, 0.0, -lim + 1e-13, 0.5);
        assert!((above - below).abs() < 1e-9);
    }

    /// AC2: smoothMin / smoothMax inside and outside +-delta, `airside_ref.py`
    /// (`smooth_min`, `smooth_max`, x1 = 1, delta 0.01).
    #[test]
    fn smooth_min_max_branch_points() {
        let cases = [
            (1.02, 1.0, 1.02),
            (1.01, 1.0, 1.01),
            (1.005, 1.00078125, 1.00421875),
            (1.0, 1.0, 1.0),
            (0.995, 0.9957812500000001, 0.99921875),
            (0.99, 0.99, 1.0),
            (0.98, 0.98, 1.0),
            (1.01 + 1e-9, 1.0, 1.010000001),
            (1.01 - 1e-9, 1.0, 1.0099999989999997),
        ];
        for (x2, want_min, want_max) in cases {
            let lo = smooth_min(1.0, x2, 0.01);
            let hi = smooth_max(1.0, x2, 0.01);
            assert!(
                (lo - want_min).abs() < 1e-12,
                "min x2={x2}: {lo} vs {want_min}"
            );
            assert!(
                (hi - want_max).abs() < 1e-12,
                "max x2={x2}: {hi} vs {want_max}"
            );
        }
    }

    /// AC2: regStep at +-x_small and inside (`airside_ref.py`, y1 3, y2 7,
    /// x_small 0.01), continuity at both ends, and the x_small = 0 form.
    #[test]
    fn reg_step_branch_points() {
        let cases = [
            (0.02, 3.0),
            (0.01, 3.0),
            (0.005, 3.625),
            (0.0, 5.0),
            (-0.005, 6.375),
            (-0.01, 7.0),
            (-0.02, 7.0),
        ];
        for (x, want) in cases {
            let got = reg_step(x, 3.0, 7.0, 0.01);
            assert!((got - want).abs() < 1e-12, "x={x}: {got} vs {want}");
        }
        assert!(
            (reg_step(0.01 + 1e-12, 3.0, 7.0, 0.01) - reg_step(0.01, 3.0, 7.0, 0.01)).abs() < 1e-9
        );
        assert!(
            (reg_step(-0.01 - 1e-12, 3.0, 7.0, 0.01) - reg_step(-0.01, 3.0, 7.0, 0.01)).abs()
                < 1e-9
        );
        assert_eq!(reg_step(0.0, 3.0, 7.0, 0.0), 5.0);
    }

    /// Zero capacity flow gives zero effectiveness and no NaN, in every regime.
    #[test]
    fn epsilon_c_zero_flow() {
        for regime in [PAR, CNT, XUN, XMIX, XUNM] {
            for (c1, c2) in [(0.0, 1000.0), (1000.0, 0.0), (0.0, 0.0)] {
                let e = epsilon_c(500.0, c1, c2, regime, 1000.0, 2000.0, 1e-3);
                assert_eq!(e, 0.0, "{regime:?} c1={c1} c2={c2}");
            }
        }
    }
}
