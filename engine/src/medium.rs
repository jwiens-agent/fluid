//! The two media of the network core (section 55.2 of `docs/PLAN.md`).
//! These property functions are the only medium-specific code in the
//! engine. `Water` delegates to `water.rs` (unchanged), `Air` to `air.rs`.
//! Nothing calls `Medium` yet.

pub use crate::water::OutOfRange;
use crate::{air, units, water};

/// Working fluid of a network.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Medium {
    Water,
    Air,
}

impl Medium {
    /// Lowest valid temperature, F (Water 32, Air -99.67).
    pub fn t_min_f(self) -> f64 {
        match self {
            Medium::Water => water::T_MIN_F,
            Medium::Air => air::T_MIN_F,
        }
    }

    /// Highest valid temperature, F (Water 250, Air 302).
    pub fn t_max_f(self) -> f64 {
        match self {
            Medium::Water => water::T_MAX_F,
            Medium::Air => air::T_MAX_F,
        }
    }

    /// Valid range as text for messages.
    pub fn range_text(self) -> &'static str {
        match self {
            Medium::Water => "32 to 250 F",
            Medium::Air => "-99.67 to 302 F",
        }
    }

    /// Specific enthalpy, BTU/lb.
    pub fn enthalpy_btu_lb(self, t_f: f64) -> Result<f64, OutOfRange> {
        match self {
            Medium::Water => water::enthalpy_btu_lb(t_f),
            Medium::Air => air::enthalpy_btu_lb(t_f),
        }
    }

    /// Temperature, F, from specific enthalpy, BTU/lb.
    pub fn temperature_from_enthalpy_f(self, h: f64) -> Result<f64, OutOfRange> {
        match self {
            Medium::Water => water::temperature_from_enthalpy_f(h),
            Medium::Air => air::temperature_from_enthalpy_f(h),
        }
    }

    /// Specific heat, BTU/(lb·F).
    pub fn cp_btu_lb_f(self, t_f: f64) -> Result<f64, OutOfRange> {
        match self {
            Medium::Water => water::cp_btu_lb_f(t_f),
            Medium::Air => air::cp_btu_lb_f(t_f),
        }
    }

    /// Density, lb/ft³.
    pub fn density_lb_ft3(self, t_f: f64) -> Result<f64, OutOfRange> {
        match self {
            Medium::Water => water::density_lb_ft3(t_f),
            Medium::Air => air::density_lb_ft3(t_f),
        }
    }

    /// Volumetric flow from mass flow (lb/hr) and density (lb/ft³):
    /// Water in GPM, Air in CFM.
    pub fn volumetric_flow(self, m_lb_hr: f64, rho_lb_ft3: f64) -> f64 {
        match self {
            Medium::Water => units::gpm_from_mass_flow(m_lb_hr, rho_lb_ft3),
            Medium::Air => units::cfm_from_mass_flow(m_lb_hr, rho_lb_ft3),
        }
    }
}
