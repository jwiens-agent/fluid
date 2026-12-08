//! Independent tester checks for V2.1-T2 (air medium). Values are recomputed
//! here from the Buildings.Media.Air constants, not from the engine's own
//! constants, and compared with docs/reference/airside_ref.out.txt.
use fluid_engine::medium::Medium;
use fluid_engine::{air, units, water};

fn close(a: f64, b: f64, rel: f64) -> bool {
    (a - b).abs() <= rel * b.abs().max(1e-30)
}

fn rho_hand(f: f64) -> f64 {
    let r = 8.314510 / 0.0289651159;
    let k = (f - 32.0) / 1.8 + 273.15;
    101325.0 / (r * k) * 0.062427960576145
}

#[test]
fn t1_ref_values_hand_computed() {
    let cp = 1006.0 / 4186.8;
    assert!(close(cp, 0.240278972, 1e-9));
    assert!(close(air::cp_btu_lb_f(60.0).unwrap(), 0.240278972, 1e-9));
    for (f, want) in [
        (55.0, 0.0770686979),
        (60.0, 0.07632718215),
        (68.0, 0.07516998645),
        (75.0, 0.07418584688),
    ] {
        assert!(close(rho_hand(f), want, 1e-8), "hand rho {f}");
        assert!(
            close(air::density_lb_ft3(f).unwrap(), want, 1e-8),
            "rho {f}"
        );
    }
    assert!(close(
        air::enthalpy_btu_lb(55.0).unwrap(),
        5.526416356,
        1e-9
    ));
    assert!(close(air::enthalpy_btu_lb(75.0).unwrap(), 10.3319958, 1e-9));
    assert!(close(
        air::enthalpy_btu_lb(32.0).unwrap().abs() + 1.0,
        1.0,
        1e-12
    ));
}

#[test]
fn t2_round_trip_grid() {
    let mut t = -99.67;
    while t <= 302.0 {
        let h = air::enthalpy_btu_lb(t).unwrap();
        let back = air::temperature_from_enthalpy_f(h).unwrap();
        assert!((back - t).abs() < 1e-10, "{t} -> {back}");
        t += 0.37;
    }
}

#[test]
fn t3_range_edges_and_nan() {
    for t in [-99.67, 302.0, 0.0] {
        assert!(air::enthalpy_btu_lb(t).is_ok());
        assert!(air::cp_btu_lb_f(t).is_ok());
        assert!(air::density_lb_ft3(t).is_ok());
    }
    for t in [-99.671, 302.001, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert!(air::enthalpy_btu_lb(t).is_err(), "h {t}");
        assert!(air::cp_btu_lb_f(t).is_err(), "cp {t}");
        assert!(air::density_lb_ft3(t).is_err(), "rho {t}");
    }
    assert!(air::temperature_from_enthalpy_f(f64::NAN).is_err());
    assert!(air::temperature_from_enthalpy_f(1e6).is_err());
    assert!(air::temperature_from_enthalpy_f(-1e6).is_err());
    // Water range unchanged: 32..250
    assert!(water::enthalpy_btu_lb(31.9).is_err());
    assert!(water::enthalpy_btu_lb(250.1).is_err());
    assert!(Medium::Water.density_lb_ft3(-50.0).is_err());
    assert!(Medium::Air.density_lb_ft3(-50.0).is_ok());
}

#[test]
fn t4_water_bit_identical() {
    let mut t = 32.0;
    while t <= 250.0 {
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
        t += 0.731;
    }
    assert_eq!(Medium::Water.t_min_f(), 32.0);
    assert_eq!(Medium::Water.t_max_f(), 250.0);
    assert_eq!(Medium::Air.t_min_f(), -99.67);
    assert_eq!(Medium::Air.t_max_f(), 302.0);
}

#[test]
fn t5_cfm_example() {
    let cfm = units::cfm_from_mass_flow(4994.194831, rho_hand(55.0));
    assert!(close(cfm, 1080.03097, 1e-7), "{cfm}");
    let cfm2 = Medium::Air.volumetric_flow(2937.761665, air::density_lb_ft3(55.0).unwrap());
    assert!(close(cfm2, 635.312335, 1e-7), "{cfm2}");
}
