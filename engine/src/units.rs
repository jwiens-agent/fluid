//! Unit conversion constants and F/K helpers (section 2.2 of `docs/PLAN.md`).
//! The engine works internally in SI for the property equations and
//! converts at the edges here.

/// Kelvin offset: 0 degC in K.
pub const K_AT_0_C: f64 = 273.15;
/// Fahrenheit value of the freezing point.
pub const F_AT_FREEZING: f64 = 32.0;
/// 1 BTU/lb (International Table) in kJ/kg.
pub const KJ_PER_KG_PER_BTU_LB: f64 = 2.326;
/// 1 BTU/(lb·F) in kJ/(kg·K).
pub const KJ_PER_KG_K_PER_BTU_LB_F: f64 = 4.1868;
/// 1 kg/m³ in lb/ft³.
pub const LB_FT3_PER_KG_M3: f64 = 0.062427960576145;
/// US gallons per cubic foot.
pub const GAL_PER_FT3: f64 = 7.480519480519;
/// 1 psia in MPa.
pub const MPA_PER_PSIA: f64 = 0.00689475729;

/// Fahrenheit to Kelvin: (T[F] − 32) × 5/9 + 273.15.
pub fn f_to_k(t_f: f64) -> f64 {
    (t_f - F_AT_FREEZING) * 5.0 / 9.0 + K_AT_0_C
}

/// Kelvin to Fahrenheit (inverse of [`f_to_k`]).
pub fn k_to_f(t_k: f64) -> f64 {
    (t_k - K_AT_0_C) * 9.0 / 5.0 + F_AT_FREEZING
}

/// kJ/kg to BTU/lb.
pub fn kj_kg_to_btu_lb(h: f64) -> f64 {
    h / KJ_PER_KG_PER_BTU_LB
}

/// BTU/lb to kJ/kg.
pub fn btu_lb_to_kj_kg(h: f64) -> f64 {
    h * KJ_PER_KG_PER_BTU_LB
}

/// kJ/(kg·K) to BTU/(lb·F).
pub fn kj_kg_k_to_btu_lb_f(cp: f64) -> f64 {
    cp / KJ_PER_KG_K_PER_BTU_LB_F
}

/// kg/m³ to lb/ft³.
pub fn kg_m3_to_lb_ft3(rho: f64) -> f64 {
    rho * LB_FT3_PER_KG_M3
}

/// psia to MPa.
pub fn psia_to_mpa(p: f64) -> f64 {
    p * MPA_PER_PSIA
}

/// Volumetric flow in GPM from mass flow (lb/hr) and density (lb/ft³).
pub fn gpm_from_mass_flow(m_lb_hr: f64, rho_lb_ft3: f64) -> f64 {
    m_lb_hr / rho_lb_ft3 * GAL_PER_FT3 / 60.0
}

/// Volumetric flow in CFM from mass flow (lb/hr) and density (lb/ft³).
pub fn cfm_from_mass_flow(m_lb_hr: f64, rho_lb_ft3: f64) -> f64 {
    m_lb_hr / rho_lb_ft3 / 60.0
}

/// Mass flow in lb/hr from a volumetric flow in CFM and density (lb/ft³).
pub fn mass_flow_from_cfm(cfm: f64, rho_lb_ft3: f64) -> f64 {
    cfm * rho_lb_ft3 * 60.0
}
