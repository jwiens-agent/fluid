//! Tester (independent) checks for V2.1-T3 fix round 1 (architect changes 1-3).
//! Expected values are recomputed here from the closed-form equations.
use fluid_engine::drycoil::{Configuration, Nominal, NominalError, RatedCoil};

const CPW: f64 = 1.00241519;
const CPA: f64 = 0.240278972;

fn nominal(cfg: Configuration, w: f64, a: f64, cpw: f64, cpa: f64, q: f64) -> Nominal {
    Nominal {
        capacity_btu_hr: q,
        water_lb_hr: w,
        air_lb_hr: a,
        entering_water_f: 180.0,
        entering_air_f: 60.0,
        cp_water_btu_lb_f: cpw,
        cp_air_btu_lb_f: cpa,
        configuration: cfg,
        heating: true,
        r_nominal: 2.0 / 3.0,
        n_w: 0.85,
        n_a: 0.8,
        max_water_lb_hr: None,
    }
}

// Regime 5: water mixed / air unmixed, air is CMin, Z = 0.015
fn r5(q: f64) -> Nominal {
    nominal(
        Configuration::CrossFlowWaterMixedAirUnmixed,
        10_000.0,
        625.782095072,
        CPW,
        CPA,
        q,
    )
}
fn r5_cmin() -> f64 {
    625.782095072 * CPA
}
fn r5_z() -> f64 {
    r5_cmin() / (10_000.0 * CPW)
}

fn q_at_nominal(c: &RatedCoil, n: &Nominal) -> f64 {
    c.operate(
        n.water_lb_hr,
        n.air_lb_hr,
        n.cp_water_btu_lb_f,
        n.entering_water_f,
        n.entering_air_f,
    )
    .q_btu_hr
}

#[test]
fn r5_z_is_in_guard_band() {
    let z = r5_z();
    assert!((z - 0.015).abs() < 1e-6, "{z}");
}

#[test]
fn r5_eps_08_reproduces_nominal() {
    let q = 0.8 * r5_cmin() * 120.0;
    let n = r5(q);
    let c = RatedCoil::new(&n).expect("Ok");
    assert!(c.ua_nominal_btu_hr_f().is_finite() && c.ua_nominal_btu_hr_f() > 0.0);
    // hand NTU from the exact raw-Z inverse
    let z = r5_z();
    let ntu = -((-0.8 * z).ln_1p() / z).ln_1p();
    assert!((c.ntu_nominal() / ntu - 1.0).abs() < 1e-9);
    let got = q_at_nominal(&c, &n);
    assert!((got / q - 1.0).abs() < 1e-9, "{got} vs {q}");
}

#[test]
fn r5_eps_09923_reproduces_nominal_probe_was_nan() {
    let q = 0.9923 * r5_cmin() * 120.0;
    let n = r5(q);
    let c = RatedCoil::new(&n).expect("Ok (reviewer probe previously gave NaN UA)");
    let ua = c.ua_nominal_btu_hr_f();
    assert!(ua.is_finite() && ua > 0.0, "{ua}");
    let got = q_at_nominal(&c, &n);
    assert!((got / q - 1.0).abs() < 1e-9, "{got} vs {q}");
}

#[test]
fn r5_above_raw_z_bound_is_too_high() {
    let z = r5_z();
    let bound = (1.0 - (-z).exp()) / z * r5_cmin() * 120.0;
    match RatedCoil::new(&r5(1.0001 * bound)) {
        Err(NominalError::EffectivenessTooHigh {
            max_capacity_btu_hr,
        }) => {
            assert!((max_capacity_btu_hr / bound - 1.0).abs() < 1e-9);
        }
        o => panic!("{o:?}"),
    }
    // just below the bound is Ok and finite
    let c = RatedCoil::new(&r5(0.9999 * bound)).expect("Ok");
    assert!(c.ua_nominal_btu_hr_f().is_finite());
}

// Z = 1 exactly: water 1000 lb/hr cp 1.0, air 4000 lb/hr cp 0.25; CMin*dT = 120000
fn z1(eps: f64) -> Nominal {
    nominal(
        Configuration::CrossFlowUnmixed,
        1000.0,
        4000.0,
        1.0,
        0.25,
        eps * 120_000.0,
    )
}

#[test]
fn z1_eps_1e11_rejected_not_finite() {
    assert_eq!(
        RatedCoil::new(&z1(1e-11)).err(),
        Some(NominalError::NotFinite)
    );
    assert_eq!(
        RatedCoil::new(&z1(1e-14)).err(),
        Some(NominalError::NotFinite)
    );
}

#[test]
fn z1_eps_near_one_rejected_too_high() {
    match RatedCoil::new(&z1(1.0 - 1e-10)) {
        Err(NominalError::EffectivenessTooHigh {
            max_capacity_btu_hr,
        }) => {
            assert!(max_capacity_btu_hr.is_finite() && max_capacity_btu_hr > 0.0);
            assert!(max_capacity_btu_hr <= 120_000.0 * (1.0 + 1e-12));
        }
        o => panic!("{o:?}"),
    }
}

#[test]
fn z1_control_builds_and_reproduces() {
    for eps in [3.0e-10, 1e-6, 1e-3, 0.5] {
        let n = z1(eps);
        let c = RatedCoil::new(&n).unwrap_or_else(|e| panic!("eps {eps}: {e:?}"));
        assert!(c.ua_nominal_btu_hr_f().is_finite() && c.ua_nominal_btu_hr_f() > 0.0);
        let got = q_at_nominal(&c, &n);
        let tol = if eps < 1e-8 { 1e-6 } else { 1e-9 };
        assert!(
            (got / n.capacity_btu_hr - 1.0).abs() < tol,
            "eps {eps}: {got}"
        );
    }
}

#[test]
fn z1_boundary_near_1p5e10_is_consistent() {
    // just below: NotFinite; just above (2x): Ok
    assert_eq!(
        RatedCoil::new(&z1(1.0e-10)).err(),
        Some(NominalError::NotFinite)
    );
    assert!(RatedCoil::new(&z1(3.0e-10)).is_ok());
}

#[test]
fn all_configs_near_limit_never_ok_with_bad_values() {
    let cfgs = [
        Configuration::ParallelFlow,
        Configuration::CounterFlow,
        Configuration::CrossFlowUnmixed,
        Configuration::CrossFlowWaterMixedAirUnmixed,
        Configuration::CrossFlowWaterUnmixedAirMixed,
    ];
    // coil C and a few Z values (water / air swap CMin)
    let flows = [
        (4859.599123, 9159.261859),
        (1000.0, 4000.0),
        (10_000.0, 625.782095072),
        (1000.0, 1000.0 / 0.25),
    ];
    for cfg in cfgs {
        for (w, a) in flows {
            let n0 = nominal(cfg, w, a, CPW, CPA, 1.0);
            let cmin = (w * CPW).min(a * CPA);
            // probe the limit by scanning eps toward 1 and 0
            for eps in [
                1e-14,
                1e-11,
                1e-9,
                1e-3,
                0.5,
                0.9,
                0.99,
                0.9999,
                0.999999,
                1.0 - 1e-10,
                1.0 - 1e-12,
                1.0 - 2f64.powi(-53),
            ] {
                let mut n = n0;
                n.capacity_btu_hr = eps * cmin * 120.0;
                match RatedCoil::new(&n) {
                    Ok(c) => {
                        let ua = c.ua_nominal_btu_hr_f();
                        assert!(ua.is_finite() && ua > 0.0, "{cfg:?} eps {eps} ua {ua}");
                        assert!(c.ntu_nominal().is_finite() && c.ntu_nominal() > 0.0);
                        let q = q_at_nominal(&c, &n);
                        assert!(q.is_finite() && q > 0.0, "{cfg:?} eps {eps} q {q}");
                    }
                    Err(NominalError::EffectivenessTooHigh {
                        max_capacity_btu_hr,
                    }) => {
                        assert!(
                            max_capacity_btu_hr.is_finite() && max_capacity_btu_hr > 0.0,
                            "{cfg:?} {eps}"
                        );
                    }
                    Err(NominalError::NotFinite) => {}
                    Err(e) => panic!("{cfg:?} eps {eps}: {e:?}"),
                }
            }
        }
    }
}
