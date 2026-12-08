//! Tester (independent) checks for V2.1-T3: eps-NTU recomputed by hand from the
//! Modelica equations, not through the engine's own helper functions.
use fluid_engine::drycoil::{Configuration, Nominal, Rated, RatedCoil};

fn coil_c() -> Nominal {
    Nominal {
        capacity_btu_hr: 100_000.0,
        water_lb_hr: 4859.599123,
        air_lb_hr: 9159.261859,
        entering_water_f: 180.0,
        entering_air_f: 60.0,
        cp_water_btu_lb_f: 1.00241519,
        cp_air_btu_lb_f: 0.240278972,
        configuration: Configuration::CounterFlow,
        heating: true,
        r_nominal: 2.0 / 3.0,
        n_w: 0.85,
        n_a: 0.8,
        max_water_lb_hr: None,
    }
}

fn counter_eps(ntu: f64, z: f64) -> f64 {
    (1.0 - (-ntu * (1.0 - z)).exp()) / (1.0 - z * (-ntu * (1.0 - z)).exp())
}

#[test]
fn hand_nominal_derivation_counterflow() {
    let c1: f64 = 4859.599123 * 1.00241519;
    let c2: f64 = 9159.261859 * 0.240278972;
    let (cmin, cmax) = (c1.min(c2), c1.max(c2));
    let z = cmin / cmax;
    let eps: f64 = 100_000.0 / (cmin * 120.0);
    let ntu = ((1.0 - eps) / (1.0 - eps * z)).ln() / (z - 1.0);
    let coil = RatedCoil::new(&coil_c()).unwrap();
    assert!((coil.z_nominal() / z - 1.0).abs() < 1e-6);
    assert!((coil.ntu_nominal() / ntu - 1.0).abs() < 1e-6);
    assert!((coil.ua_nominal_btu_hr_f() / (ntu * cmin) - 1.0).abs() < 1e-6);
    // forward formula reproduces eps (round trip)
    assert!((counter_eps(ntu, z) - eps).abs() < 1e-12);
}

#[test]
fn hand_part_load_point() {
    let coil = RatedCoil::new(&coil_c()).unwrap();
    let ua0 = coil.ua_nominal_btu_hr_f();
    let r = 2.0 / 3.0;
    let haw0 = ua0 * (1.0 + 1.0 / r);
    let haa0 = r * haw0;
    let (mw, ma) = (2429.799561_f64, 6411.483301_f64);
    let haw = haw0 * (mw / 4859.599123).powf(0.85);
    let haa = haa0 * (ma / 9159.261859).powf(0.8);
    let ua = 1.0 / (1.0 / haw + 1.0 / haa);
    let c1 = mw * 1.0; // cp water 170F ~ reference value used below
    let cp_w = 1.00186; // arbitrary-but-fixed; test compares engine to the same formula
    let c1 = c1 * cp_w;
    let c2 = ma * 0.240278972;
    let (cmin, cmax) = (c1.min(c2), c1.max(c2));
    let z = cmin / cmax;
    let eps = counter_eps(ua / cmin, z);
    let q = eps * cmin * (170.0 - 65.0);
    let op = coil.operate(mw, ma, cp_w, 170.0, 65.0);
    assert!(
        (op.q_btu_hr / q - 1.0).abs() < 1e-6,
        "{} vs {}",
        op.q_btu_hr,
        q
    );
    assert!((op.ua_btu_hr_f / ua - 1.0).abs() < 1e-6);
    // and vs the reference-file row (ua 761.720486)
    assert!((op.ua_btu_hr_f / 761.720486 - 1.0).abs() < 1e-6);
}

#[test]
fn max_water_cases_and_monotone_grid() {
    let coil = RatedCoil::new(&coil_c()).unwrap();
    let mmax = coil.max_water_lb_hr();
    assert!((mmax / (2.0 * 4859.599123) - 1.0).abs() < 1e-12);
    let mut prev = -1.0;
    for i in 0..=2000 {
        let m = mmax * i as f64 / 2000.0;
        let q = coil.operate(m, 7000.0, 1.0, 170.0, 65.0).q_btu_hr;
        assert!(q.is_finite() && q >= prev - 1e-9, "non-monotone at {i}");
        prev = q;
    }
    match coil.water_flow_for(1.0e9, 9159.261859, 1.0, 170.0, 65.0, 120.0) {
        Rated::CapacityExceeded { q_max_btu_hr } => {
            let q = coil.operate(mmax, 9159.261859, 1.0, 170.0, 65.0).q_btu_hr;
            assert!((q_max_btu_hr / q - 1.0).abs() < 1e-12);
        }
        o => panic!("{o:?}"),
    }
    let mut n = coil_c();
    n.max_water_lb_hr = Some(3.0 * 4859.599123);
    let c3 = RatedCoil::new(&n).unwrap();
    assert!((c3.max_water_lb_hr() / (3.0 * 4859.599123) - 1.0).abs() < 1e-12);
    assert!(
        c3.operate(c3.max_water_lb_hr(), 9159.261859, 1.0, 170.0, 65.0)
            .q_btu_hr
            >= coil.operate(mmax, 9159.261859, 1.0, 170.0, 65.0).q_btu_hr
    );
}
