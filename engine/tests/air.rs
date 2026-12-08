//! V2.1-T2 acceptance tests: air properties, `Medium`, CFM.
//! Reference values: `docs/reference/airside_ref.out.txt`.

use fluid_engine::air::{self, OutOfRange};
use fluid_engine::medium::Medium;
use fluid_engine::{units, water};

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

/// Small deterministic generator (no external crates).
struct Lcg(u64);
impl Lcg {
    fn next(&mut self) -> f64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((self.0 >> 11) as f64) / ((1u64 << 53) as f64)
    }
    fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.next()
    }
}

// AC1: RC-P air values.
#[test]
fn rc_p_air_reference_values() {
    assert!(rel(air::CP_BTU_LB_F, 0.240278972) < 1e-9);
    assert!(rel(air::R_J_KG_K, 287.0525369) < 1e-9);
    for (t, rho) in [
        (55.0, 0.0770686979),
        (60.0, 0.07632718215),
        (68.0, 0.07516998645),
        (75.0, 0.07418584688),
    ] {
        let got = air::density_lb_ft3(t).unwrap();
        assert!(rel(got, rho) < 1e-9, "rho({t}) {got} vs {rho}");
    }
    for (t, h) in [(55.0, 5.526416356), (75.0, 10.3319958)] {
        let got = air::enthalpy_btu_lb(t).unwrap();
        assert!(rel(got, h) < 1e-9, "h({t}) {got} vs {h}");
    }
    assert!(rel(air::cp_btu_lb_f(60.0).unwrap(), 0.240278972) < 1e-9);
}

#[test]
fn constants_match_plan() {
    assert_eq!(air::CP_J_KG_K, 1006.0);
    assert_eq!(air::P_PA, 101_325.0);
    assert_eq!(air::T_REF_K, 273.15);
    assert_eq!(air::T_MIN_F, -99.67);
    assert_eq!(air::T_MAX_F, 302.0);
    // 200 K and 423.15 K.
    assert!((units::f_to_k(air::T_MIN_F) - 200.0).abs() < 1e-9);
    assert!((units::f_to_k(air::T_MAX_F) - 423.15).abs() < 1e-9);
    assert_eq!(air::enthalpy_btu_lb(32.0).unwrap(), 0.0);
}

// AC1: round trip.
#[test]
fn enthalpy_round_trip() {
    let mut g = Lcg(12345);
    for _ in 0..1000 {
        let t = g.range(air::T_MIN_F, air::T_MAX_F);
        let h = air::enthalpy_btu_lb(t).unwrap();
        let back = air::temperature_from_enthalpy_f(h).unwrap();
        assert!((back - t).abs() < 1e-12, "{t} -> {h} -> {back}");
    }
}

// AC2: range edges for every function.
#[test]
fn range_edges() {
    type AirFn = fn(f64) -> Result<f64, OutOfRange>;
    let fns: [(&str, AirFn); 3] = [
        ("h", air::enthalpy_btu_lb),
        ("cp", air::cp_btu_lb_f),
        ("rho", air::density_lb_ft3),
    ];
    for (name, f) in fns {
        assert!(f(-99.67).is_ok(), "{name} -99.67");
        assert!(f(302.0).is_ok(), "{name} 302");
        assert_eq!(f(-99.68), Err(OutOfRange), "{name} -99.68");
        assert_eq!(f(302.01), Err(OutOfRange), "{name} 302.01");
        assert_eq!(f(f64::NAN), Err(OutOfRange), "{name} NaN");
    }
    // T(h): the enthalpies of the end points, and just outside them.
    let h_lo = air::enthalpy_btu_lb(-99.67).unwrap();
    let h_hi = air::enthalpy_btu_lb(302.0).unwrap();
    assert!(air::temperature_from_enthalpy_f(h_lo).is_ok());
    assert!(air::temperature_from_enthalpy_f(h_hi).is_ok());
    assert_eq!(
        air::temperature_from_enthalpy_f(h_lo - 1e-6),
        Err(OutOfRange)
    );
    assert_eq!(
        air::temperature_from_enthalpy_f(h_hi + 1e-6),
        Err(OutOfRange)
    );
    assert_eq!(air::temperature_from_enthalpy_f(f64::NAN), Err(OutOfRange));
    // The same through Medium::Air.
    assert_eq!(Medium::Air.enthalpy_btu_lb(302.01), Err(OutOfRange));
    assert_eq!(Medium::Air.density_lb_ft3(f64::NAN), Err(OutOfRange));
}

// AC3: Medium::Water is bit-identical to water::.
#[test]
fn water_delegation_bit_identical() {
    let mut g = Lcg(777);
    for _ in 0..200 {
        let t = g.range(32.0, 250.0);
        let m = Medium::Water;
        assert_eq!(
            m.enthalpy_btu_lb(t).unwrap().to_bits(),
            water::enthalpy_btu_lb(t).unwrap().to_bits()
        );
        assert_eq!(
            m.cp_btu_lb_f(t).unwrap().to_bits(),
            water::cp_btu_lb_f(t).unwrap().to_bits()
        );
        assert_eq!(
            m.density_lb_ft3(t).unwrap().to_bits(),
            water::density_lb_ft3(t).unwrap().to_bits()
        );
        let h = water::enthalpy_btu_lb(t).unwrap();
        assert_eq!(
            m.temperature_from_enthalpy_f(h).unwrap().to_bits(),
            water::temperature_from_enthalpy_f(h).unwrap().to_bits()
        );
    }
    assert_eq!(Medium::Water.range_text(), "32 to 250 F");
    assert_eq!(Medium::Water.t_min_f(), 32.0);
    assert_eq!(Medium::Water.t_max_f(), 250.0);
    assert_eq!(Medium::Water.enthalpy_btu_lb(31.99), Err(OutOfRange));
    assert_eq!(Medium::Water.enthalpy_btu_lb(250.01), Err(OutOfRange));
    assert_eq!(
        Medium::Water.volumetric_flow(5000.0, 62.0).to_bits(),
        units::gpm_from_mass_flow(5000.0, 62.0).to_bits()
    );
}

#[test]
fn air_medium_delegates() {
    let m = Medium::Air;
    assert_eq!(m.range_text(), "-99.67 to 302 F");
    assert_eq!(m.t_min_f(), -99.67);
    assert_eq!(m.t_max_f(), 302.0);
    assert_eq!(m.enthalpy_btu_lb(55.0), air::enthalpy_btu_lb(55.0));
    assert_eq!(m.cp_btu_lb_f(55.0), air::cp_btu_lb_f(55.0));
    assert_eq!(m.density_lb_ft3(55.0), air::density_lb_ft3(55.0));
    let h = air::enthalpy_btu_lb(55.0).unwrap();
    assert_eq!(
        m.temperature_from_enthalpy_f(h),
        air::temperature_from_enthalpy_f(h)
    );
}

// AC4: CFM.
#[test]
fn cfm_example() {
    let rho = air::density_lb_ft3(55.0).unwrap();
    let cfm = units::cfm_from_mass_flow(4994.194831, rho);
    assert!((cfm - 1080.03097).abs() < 1e-6, "cfm {cfm}");
    assert_eq!(Medium::Air.volumetric_flow(4994.194831, rho), cfm);
}

// Round-off at the bounds: T(h) of an end-point enthalpy is the end point
// itself, the other functions accept it, and h -/+ 1e-9 is still rejected.
#[test]
fn inverse_endpoints_round_trip_and_compose() {
    type Prop = fn(f64) -> Result<f64, OutOfRange>;
    let props: [Prop; 6] = [
        air::enthalpy_btu_lb,
        air::cp_btu_lb_f,
        air::density_lb_ft3,
        |t| Medium::Air.enthalpy_btu_lb(t),
        |t| Medium::Air.cp_btu_lb_f(t),
        |t| Medium::Air.density_lb_ft3(t),
    ];
    let m = Medium::Air;
    for end in [-99.67, 302.0] {
        let h = air::enthalpy_btu_lb(end).unwrap();
        assert_eq!(air::temperature_from_enthalpy_f(h), Ok(end), "air:: {end}");
        assert_eq!(
            m.temperature_from_enthalpy_f(m.enthalpy_btu_lb(end).unwrap()),
            Ok(end),
            "Medium::Air {end}"
        );
        for f in props {
            assert!(f(air::temperature_from_enthalpy_f(h).unwrap()).is_ok());
        }
    }
    let h_lo = air::enthalpy_btu_lb(-99.67).unwrap();
    let h_hi = air::enthalpy_btu_lb(302.0).unwrap();
    for h in [h_lo - 1e-9, h_hi + 1e-9] {
        assert_eq!(air::temperature_from_enthalpy_f(h), Err(OutOfRange));
        assert_eq!(m.temperature_from_enthalpy_f(h), Err(OutOfRange));
    }
}
