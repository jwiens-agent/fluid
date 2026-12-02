//! T3 acceptance tests: water properties and unit constants.

use fluid_engine::units;
use fluid_engine::water::{self, OutOfRange};

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

// AC1: IF97 Table 5 (SI internal function), relative 1e-8.
#[test]
fn if97_table5_points() {
    let cases = [
        (300.0, 3.0, 0.100215168e-2, 115.331273, 4.17301218),
        (300.0, 80.0, 0.971180894e-3, 184.142828, 4.01008987),
        (500.0, 3.0, 0.120241800e-2, 975.542239, 4.65580682),
    ];
    for (t, p, v0, h0, cp0) in cases {
        let (v, h, cp) = water::region1_si(t, p);
        assert!(rel(v, v0) < 1e-8, "v {v} vs {v0}");
        assert!(rel(h, h0) < 1e-8, "h {h} vs {h0}");
        assert!(rel(cp, cp0) < 1e-8, "cp {cp} vs {cp0}");
    }
}

// AC2: IAPWS-95 table at 50 psia.
#[test]
fn matches_iapws95_table() {
    let rows = [
        (32.0, 62.42589, 1.00751),
        (68.0, 62.32300, 0.99916),
        (104.0, 61.94871, 0.99809),
        (140.0, 61.38556, 0.99943),
        (176.0, 60.67371, 1.00225),
        (212.0, 59.83491, 1.00676),
        (248.0, 58.88079, 1.01346),
        (250.0, 58.82453, 1.01390),
    ];
    for (t, rho0, cp0) in rows {
        let rho = water::density_lb_ft3(t).unwrap();
        let cp = water::cp_btu_lb_f(t).unwrap();
        assert!(rel(rho, rho0) < 1e-4, "{t} F density {rho} vs {rho0}");
        assert!(rel(cp, cp0) < 1e-3, "{t} F cp {cp} vs {cp0}");
    }
}

// AC3: Newton round trip.
#[test]
fn enthalpy_round_trip() {
    let mut worst: f64 = 0.0;
    for k in 0..=436 {
        let t = 32.0 + 0.5 * f64::from(k);
        let h = water::enthalpy_btu_lb(t).unwrap();
        let back = water::temperature_from_enthalpy_f(h).unwrap();
        worst = worst.max((back - t).abs());
        assert!((back - t).abs() < 1e-9, "T {t} -> h {h} -> {back}");
    }
    println!("worst round-trip error: {worst:e} F");
}

// AC4: strictly increasing enthalpy.
#[test]
fn enthalpy_strictly_increasing() {
    let mut prev = water::enthalpy_btu_lb(32.0).unwrap();
    for k in 1..=2180 {
        let h = water::enthalpy_btu_lb(32.0 + 0.1 * f64::from(k)).unwrap();
        assert!(h > prev, "not increasing at step {k}");
        prev = h;
    }
}

// AC5: range handling.
#[test]
fn out_of_range_inputs() {
    for t in [31.999999, -10.0, 250.000001, 400.0, f64::NAN, f64::INFINITY] {
        assert_eq!(water::enthalpy_btu_lb(t), Err(OutOfRange), "h {t}");
        assert_eq!(water::cp_btu_lb_f(t), Err(OutOfRange), "cp {t}");
        assert_eq!(water::density_lb_ft3(t), Err(OutOfRange), "rho {t}");
    }
    for t in [32.0, 250.0] {
        assert!(water::enthalpy_btu_lb(t).is_ok());
        assert!(water::cp_btu_lb_f(t).is_ok());
        assert!(water::density_lb_ft3(t).is_ok());
    }
}

#[test]
fn enthalpy_out_of_range() {
    let lo = water::enthalpy_btu_lb(32.0).unwrap();
    let hi = water::enthalpy_btu_lb(250.0).unwrap();
    assert_eq!(
        water::temperature_from_enthalpy_f(lo - 1e-6),
        Err(OutOfRange)
    );
    assert_eq!(
        water::temperature_from_enthalpy_f(hi + 1e-6),
        Err(OutOfRange)
    );
    assert_eq!(
        water::temperature_from_enthalpy_f(f64::NAN),
        Err(OutOfRange)
    );
    assert_eq!(
        water::temperature_from_enthalpy_f(f64::INFINITY),
        Err(OutOfRange)
    );
    assert_eq!(water::temperature_from_enthalpy_f(lo).unwrap(), 32.0);
    assert_eq!(water::temperature_from_enthalpy_f(hi).unwrap(), 250.0);
}

#[test]
fn constants() {
    assert_eq!(water::T_MIN_F, 32.0);
    assert_eq!(water::T_MAX_F, 250.0);
    assert_eq!(water::P_REF_PSIA, 50.0);
}

// Units: one test per conversion constant.
#[test]
fn unit_constants() {
    assert_eq!(units::K_AT_0_C, 273.15);
    assert_eq!(units::KJ_PER_KG_PER_BTU_LB, 2.326);
    assert_eq!(units::KJ_PER_KG_K_PER_BTU_LB_F, 4.1868);
    assert_eq!(units::LB_FT3_PER_KG_M3, 0.062427960576145);
    assert_eq!(units::GAL_PER_FT3, 7.480519480519);
    assert_eq!(units::MPA_PER_PSIA, 0.00689475729);
}

#[test]
fn temperature_conversions() {
    assert!((units::f_to_k(32.0) - 273.15).abs() < 1e-12);
    assert!((units::f_to_k(212.0) - 373.15).abs() < 1e-12);
    assert!((units::f_to_k(-40.0) - 233.15).abs() < 1e-12);
    for t in [-40.0, 32.0, 100.0, 250.0] {
        assert!((units::k_to_f(units::f_to_k(t)) - t).abs() < 1e-12);
    }
}

#[test]
fn derived_conversions() {
    assert!((units::btu_lb_to_kj_kg(1.0) - 2.326).abs() < 1e-15);
    assert!((units::kj_kg_to_btu_lb(2.326) - 1.0).abs() < 1e-15);
    assert!((units::kj_kg_k_to_btu_lb_f(4.1868) - 1.0).abs() < 1e-15);
    assert!((units::kg_m3_to_lb_ft3(1000.0) - 62.427960576145).abs() < 1e-12);
    assert!((units::psia_to_mpa(50.0) - 0.3447378645).abs() < 1e-12);
    // 1 ft3/hr of 62.4 lb/ft3 water ~ 7.4805/60 gpm
    let gpm = units::gpm_from_mass_flow(62.4, 62.4);
    assert!((gpm - 7.480519480519 / 60.0).abs() < 1e-12);
}
