//! Air properties (sections 55.3 and 61 of `docs/PLAN.md`): dry air,
//! sensible only (humidity ignored), at sea-level pressure.
//!
//! The constants and equations follow the Modelica Buildings Library
//! v14.0.0 (Lawrence Berkeley National Laboratory, BSD 3-clause licence,
//! <https://github.com/lbl-srg/modelica-buildings>) and the Modelica
//! Standard Library 4.1.0 (BSD 3-clause licence). This file is a Rust port
//! of those equations and contains no Modelica source. See
//! `THIRD_PARTY_NOTICES.md` for the licence texts.
//!
//! All functions take and return US units and return `Err(OutOfRange)`
//! outside -99.67..=302 F (200 K to 423.15 K), the same strict style as
//! `water.rs`.

use crate::units;
pub use crate::water::OutOfRange;

/// Specific heat, J/(kg·K).
/// Port of `Buildings.Utilities.Psychrometrics.Constants.cpAir`
/// (Constants.mo), Buildings v14.0.0; used by `Buildings.Media.Air` dry air.
pub const CP_J_KG_K: f64 = 1006.0;
/// Specific heat, BTU/(lb·F): `CP_J_KG_K` over the engine's
/// 4186.8 J/(kg·K) per BTU/(lb·F).
pub const CP_BTU_LB_F: f64 = CP_J_KG_K / (units::KJ_PER_KG_K_PER_BTU_LB_F * 1000.0);
/// Specific gas constant of air, J/(kg·K): `R_NASA_2002 / Air.MM` with
/// R_NASA_2002 = 8.314510 and MM = 0.0289651159.
/// Port of `Modelica.Media.IdealGases.Common.SingleGasesData.Air` (`R_s`),
/// Modelica Standard Library 4.1.0.
pub const R_J_KG_K: f64 = 8.314510 / 0.0289651159;
/// Pressure, Pa. `Buildings.Media.Air.reference_p` (sea level).
pub const P_PA: f64 = 101_325.0;
/// Enthalpy reference temperature, K (h = 0 at 0 degC = 32 F).
/// `Buildings.Media.Air.reference_T`.
pub const T_REF_K: f64 = 273.15;
/// Lowest valid temperature, F (200 K). `Buildings.Media.Air.BaseProperties`
/// asserts `T >= 200.0`.
pub const T_MIN_F: f64 = -99.67;
/// Highest valid temperature, F (423.15 K). `Buildings.Media.Air.BaseProperties`
/// asserts `T <= 423.15`.
pub const T_MAX_F: f64 = 302.0;

fn check_range(t_f: f64) -> Result<(), OutOfRange> {
    if (T_MIN_F..=T_MAX_F).contains(&t_f) {
        Ok(())
    } else {
        Err(OutOfRange) // also catches NaN
    }
}

fn h_at(t_f: f64) -> f64 {
    CP_BTU_LB_F * (t_f - units::F_AT_FREEZING)
}

/// Specific enthalpy in BTU/lb: `cp · (T − 32 F)`, dry air.
/// Port of `Buildings.Media.Air.specificEnthalpy` (Air.mo) with X_w = 0,
/// Buildings v14.0.0.
pub fn enthalpy_btu_lb(t_f: f64) -> Result<f64, OutOfRange> {
    check_range(t_f)?;
    Ok(h_at(t_f))
}

/// Temperature in F for a specific enthalpy in BTU/lb (inverse of
/// [`enthalpy_btu_lb`]). `Err(OutOfRange)` outside `[h(-99.67 F), h(302 F)]`
/// and for NaN.
/// Port of `Buildings.Media.Air.temperature_phX` (Air.mo) with X_w = 0,
/// Buildings v14.0.0.
pub fn temperature_from_enthalpy_f(h_btu_lb: f64) -> Result<f64, OutOfRange> {
    if !(h_at(T_MIN_F)..=h_at(T_MAX_F)).contains(&h_btu_lb) {
        return Err(OutOfRange);
    }
    // The clamp only absorbs round-off at the bounds.
    Ok((units::F_AT_FREEZING + h_btu_lb / CP_BTU_LB_F).clamp(T_MIN_F, T_MAX_F))
}

/// Specific heat in BTU/(lb·F): constant.
/// Port of `Buildings.Media.Air.specificHeatCapacityCp` (Air.mo) with
/// X_w = 0, Buildings v14.0.0.
pub fn cp_btu_lb_f(t_f: f64) -> Result<f64, OutOfRange> {
    check_range(t_f)?;
    Ok(CP_BTU_LB_F)
}

/// Density in lb/ft³: ideal gas at 101,325 Pa, `p / (R · T)`.
/// Port of `Buildings.Utilities.Psychrometrics.Functions.density_pTX`
/// (Functions/density_pTX.mo) with X_w = 0, Buildings v14.0.0.
pub fn density_lb_ft3(t_f: f64) -> Result<f64, OutOfRange> {
    check_range(t_f)?;
    let rho = P_PA / (R_J_KG_K * units::f_to_k(t_f));
    Ok(units::kg_m3_to_lb_ft3(rho))
}
