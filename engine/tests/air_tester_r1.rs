//! Tester checks for V2.1-T2 fix round 1: the T(h) clamp at the bounds.
//! Endpoint enthalpies are recomputed here with the same binary64 operation
//! order as the architect's reproduction, not read from air.rs.
use fluid_engine::air;
use fluid_engine::medium::Medium;

const CP: f64 = 1006.0 / (4.1868 * 1000.0);

#[test]
fn r1_endpoints_recomputed_independently() {
    for end in [-99.67_f64, 302.0] {
        let h = CP * (end - 32.0);
        // the unclamped formula is what produced -99.67000000000002 before
        let raw = 32.0 + h / CP;
        assert!((raw - end).abs() < 1e-12);
        assert_eq!(air::temperature_from_enthalpy_f(h), Ok(end));
        assert_eq!(Medium::Air.temperature_from_enthalpy_f(h), Ok(end));
        assert!(air::enthalpy_btu_lb(end).is_ok());
        assert!(air::cp_btu_lb_f(end).is_ok());
        assert!(air::density_lb_ft3(end).is_ok());
    }
}

#[test]
fn r1_just_outside_still_rejected_and_inside_not_clamped() {
    let lo = CP * (-99.67 - 32.0);
    let hi = CP * (302.0 - 32.0);
    for h in [lo - 1e-9, hi + 1e-9, lo - 1.0, hi + 1.0] {
        assert!(air::temperature_from_enthalpy_f(h).is_err(), "{h}");
        assert!(Medium::Air.temperature_from_enthalpy_f(h).is_err(), "{h}");
    }
    // interior values are untouched by the clamp
    let t = air::temperature_from_enthalpy_f(CP * (55.0 - 32.0)).unwrap();
    assert!((t - 55.0).abs() < 1e-12);
    assert!(air::temperature_from_enthalpy_f(f64::NAN).is_err());
}
