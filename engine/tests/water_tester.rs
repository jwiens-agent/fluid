//! Independent tester verification for T3 water-property acceptance criteria.

use fluid_engine::units;
use fluid_engine::water::{self, OutOfRange};

fn relative_error(actual: f64, expected: f64) -> f64 {
    ((actual - expected) / expected).abs()
}

#[test]
fn tester_ac1_reproduces_all_if97_table5_oracle_values() {
    let cases = [
        (300.0, 3.0, 0.100215168e-2, 115.331273, 4.17301218),
        (300.0, 80.0, 0.971180894e-3, 184.142828, 4.01008987),
        (500.0, 3.0, 0.120241800e-2, 975.542239, 4.65580682),
    ];

    for (temperature_k, pressure_mpa, expected_v, expected_h, expected_cp) in cases {
        let (v, h, cp) = water::region1_si(temperature_k, pressure_mpa);
        assert!(relative_error(v, expected_v) < 1e-8);
        assert!(relative_error(h, expected_h) < 1e-8);
        assert!(relative_error(cp, expected_cp) < 1e-8);
    }
}

#[test]
fn tester_ac2_matches_iapws95_density_and_cp_reference_table() {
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

    for (temperature_f, expected_density, expected_cp) in rows {
        assert!(
            relative_error(
                water::density_lb_ft3(temperature_f).unwrap(),
                expected_density
            ) < 1e-4
        );
        assert!(relative_error(water::cp_btu_lb_f(temperature_f).unwrap(), expected_cp) < 1e-3);
    }
}

#[test]
fn tester_ac3_inverts_enthalpy_at_off_grid_temperatures() {
    for step in 0..=217 {
        let temperature_f = 32.0 + f64::from(step) * 0.997;
        let enthalpy = water::enthalpy_btu_lb(temperature_f).unwrap();
        let inverted = water::temperature_from_enthalpy_f(enthalpy).unwrap();
        assert!(
            (inverted - temperature_f).abs() < 1e-9,
            "{temperature_f} F round-tripped to {inverted} F"
        );
    }
}

#[test]
fn tester_ac4_enthalpy_is_strictly_increasing_across_fine_grid() {
    let mut prior = water::enthalpy_btu_lb(32.0).unwrap();
    for step in 1..=4360 {
        let temperature_f = 32.0 + f64::from(step) * 0.05;
        let current = water::enthalpy_btu_lb(temperature_f).unwrap();
        assert!(
            current > prior,
            "enthalpy did not increase at {temperature_f} F"
        );
        prior = current;
    }
}

#[test]
fn tester_ac5_rejects_all_nonfinite_and_outside_inputs_but_accepts_boundaries() {
    for temperature_f in [
        f64::NEG_INFINITY,
        -10.0,
        31.999_999,
        250.000_001,
        400.0,
        f64::INFINITY,
        f64::NAN,
    ] {
        assert_eq!(water::enthalpy_btu_lb(temperature_f), Err(OutOfRange));
        assert_eq!(water::cp_btu_lb_f(temperature_f), Err(OutOfRange));
        assert_eq!(water::density_lb_ft3(temperature_f), Err(OutOfRange));
    }

    let min_enthalpy = water::enthalpy_btu_lb(water::T_MIN_F).unwrap();
    let max_enthalpy = water::enthalpy_btu_lb(water::T_MAX_F).unwrap();
    for enthalpy in [
        f64::NEG_INFINITY,
        min_enthalpy - 1e-9,
        max_enthalpy + 1e-9,
        f64::INFINITY,
        f64::NAN,
    ] {
        assert_eq!(
            water::temperature_from_enthalpy_f(enthalpy),
            Err(OutOfRange)
        );
    }
    assert_eq!(
        water::temperature_from_enthalpy_f(min_enthalpy).unwrap(),
        32.0
    );
    assert_eq!(
        water::temperature_from_enthalpy_f(max_enthalpy).unwrap(),
        250.0
    );
}

#[test]
fn tester_units_follow_plan_constants_and_round_trip_conversions() {
    assert_eq!(units::K_AT_0_C, 273.15);
    assert_eq!(units::F_AT_FREEZING, 32.0);
    assert_eq!(units::KJ_PER_KG_PER_BTU_LB, 2.326);
    assert_eq!(units::KJ_PER_KG_K_PER_BTU_LB_F, 4.1868);
    assert_eq!(units::LB_FT3_PER_KG_M3, 0.062427960576145);
    assert_eq!(units::GAL_PER_FT3, 7.480519480519);
    assert_eq!(units::MPA_PER_PSIA, 0.00689475729);

    for temperature_f in [-40.0, 32.0, 212.0, 250.0] {
        assert!((units::k_to_f(units::f_to_k(temperature_f)) - temperature_f).abs() < 1e-12);
    }
    assert!((units::gpm_from_mass_flow(62.4, 62.4) - 7.480519480519 / 60.0).abs() < 1e-12);
}
