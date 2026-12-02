//! Water properties: IAPWS-IF97 Region 1 basic equation at a fixed 50 psia
//! reference pressure (section 3 of `docs/PLAN.md`). Public API is fixed by
//! section 2.3. All functions take and return US units and return
//! `Err(OutOfRange)` outside 32..=250 F.

use crate::units;
use std::fmt;

/// Lowest valid temperature, F.
pub const T_MIN_F: f64 = 32.0;
/// Highest valid temperature, F.
pub const T_MAX_F: f64 = 250.0;
/// Fixed reference pressure, psia.
pub const P_REF_PSIA: f64 = 50.0;

/// Input outside the validity range of the property model.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OutOfRange;

impl fmt::Display for OutOfRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "value outside the water property range ({T_MIN_F}..={T_MAX_F} F)"
        )
    }
}

impl std::error::Error for OutOfRange {}

/// Specific gas constant of water, kJ/(kg·K) (IF97).
const R: f64 = 0.461526;
/// Reducing pressure, MPa.
const P_STAR: f64 = 16.53;
/// Reducing temperature, K.
const T_STAR: f64 = 1386.0;

/// IF97 Region 1 coefficients (R7-97(2012), Table 2): (I, J, n).
const COEFFS: [(i32, i32, f64); 34] = [
    (0, -2, 0.14632971213167),
    (0, -1, -0.84548187169114),
    (0, 0, -0.37563603672040e1),
    (0, 1, 0.33855169168385e1),
    (0, 2, -0.95791963387872),
    (0, 3, 0.15772038513228),
    (0, 4, -0.16616417199501e-1),
    (0, 5, 0.81214629983568e-3),
    (1, -9, 0.28319080123804e-3),
    (1, -7, -0.60706301565874e-3),
    (1, -1, -0.18990068218419e-1),
    (1, 0, -0.32529748770505e-1),
    (1, 1, -0.21841717175414e-1),
    (1, 3, -0.52838357969930e-4),
    (2, -3, -0.47184321073267e-3),
    (2, 0, -0.30001780793026e-3),
    (2, 1, 0.47661393906987e-4),
    (2, 3, -0.44141845330846e-5),
    (2, 17, -0.72694996297594e-15),
    (3, -4, -0.31679644845054e-4),
    (3, 0, -0.28270797985312e-5),
    (3, 6, -0.85205128120103e-9),
    (4, -5, -0.22425281908000e-5),
    (4, -2, -0.65171222895601e-6),
    (4, 10, -0.14341729937924e-12),
    (5, -8, -0.40516996860117e-6),
    (8, -11, -0.12734301741641e-8),
    (8, -6, -0.17424871230634e-9),
    (21, -29, -0.68762131295531e-18),
    (23, -31, 0.14478307828521e-19),
    (29, -38, 0.26335781662795e-22),
    (30, -39, -0.11947622640071e-22),
    (31, -40, 0.18228094581404e-23),
    (32, -41, -0.93537087292458e-25),
];

/// IF97 Region 1 in SI: returns `(v [m³/kg], h [kJ/kg], cp [kJ/(kg·K)])` at
/// temperature `t_k` (K) and pressure `p_mpa` (MPa). No range check; the
/// caller is responsible for staying inside Region 1.
pub fn region1_si(t_k: f64, p_mpa: f64) -> (f64, f64, f64) {
    let pi = p_mpa / P_STAR;
    let tau = T_STAR / t_k;
    let a = 7.1 - pi;
    let b = tau - 1.222;
    let (mut g_pi, mut g_tau, mut g_tautau) = (0.0, 0.0, 0.0);
    for &(i, j, n) in COEFFS.iter() {
        let (fi, fj) = (f64::from(i), f64::from(j));
        g_pi += -n * fi * a.powi(i - 1) * b.powi(j);
        g_tau += n * a.powi(i) * fj * b.powi(j - 1);
        g_tautau += n * a.powi(i) * fj * (fj - 1.0) * b.powi(j - 2);
    }
    let v = R * t_k / p_mpa * pi * g_pi * 1e-3;
    let h = R * t_k * tau * g_tau;
    let cp = -R * tau * tau * g_tautau;
    (v, h, cp)
}

fn p_ref_mpa() -> f64 {
    units::psia_to_mpa(P_REF_PSIA)
}

fn check_range(t_f: f64) -> Result<(), OutOfRange> {
    if (T_MIN_F..=T_MAX_F).contains(&t_f) {
        Ok(())
    } else {
        Err(OutOfRange) // also catches NaN
    }
}

fn h_at(t_f: f64) -> f64 {
    units::kj_kg_to_btu_lb(region1_si(units::f_to_k(t_f), p_ref_mpa()).1)
}

/// Specific enthalpy in BTU/lb at 50 psia.
pub fn enthalpy_btu_lb(t_f: f64) -> Result<f64, OutOfRange> {
    check_range(t_f)?;
    Ok(h_at(t_f))
}

/// Specific heat in BTU/(lb·F) at 50 psia.
pub fn cp_btu_lb_f(t_f: f64) -> Result<f64, OutOfRange> {
    check_range(t_f)?;
    Ok(units::kj_kg_k_to_btu_lb_f(
        region1_si(units::f_to_k(t_f), p_ref_mpa()).2,
    ))
}

/// Density in lb/ft³ at 50 psia.
pub fn density_lb_ft3(t_f: f64) -> Result<f64, OutOfRange> {
    check_range(t_f)?;
    let v = region1_si(units::f_to_k(t_f), p_ref_mpa()).0;
    Ok(units::kg_m3_to_lb_ft3(1.0 / v))
}

/// Temperature in F for a specific enthalpy in BTU/lb (inverse of
/// [`enthalpy_btu_lb`]), by Newton iteration. `Err(OutOfRange)` outside
/// `[h(32 F), h(250 F)]` and for NaN.
pub fn temperature_from_enthalpy_f(h_btu_lb: f64) -> Result<f64, OutOfRange> {
    let h_lo = h_at(T_MIN_F);
    let h_hi = h_at(T_MAX_F);
    if !(h_lo..=h_hi).contains(&h_btu_lb) {
        return Err(OutOfRange);
    }
    // Linear starting guess between the end points.
    let mut t = T_MIN_F + (h_btu_lb - h_lo) / (h_hi - h_lo) * (T_MAX_F - T_MIN_F);
    for _ in 0..50 {
        let cp = units::kj_kg_k_to_btu_lb_f(region1_si(units::f_to_k(t), p_ref_mpa()).2);
        let dt = (h_at(t) - h_btu_lb) / cp;
        t -= dt;
        if dt.abs() < 1e-11 {
            break;
        }
    }
    Ok(t.clamp(T_MIN_F, T_MAX_F))
}
