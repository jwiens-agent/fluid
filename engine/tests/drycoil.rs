//! V2.1-T3 acceptance tests for `drycoil` (plan 57, 62.4).
//!
//! Every expected value is copied from `docs/reference/airside_ref.out.txt` or
//! `docs/reference/airside_ref_extra.out.txt` (an independent hand calculation
//! of the Modelica Buildings v14.0.0 equations). The unit tests of the
//! `pub(crate)` regularization and eps-NTU functions (AC1, AC2) are in
//! `engine/src/drycoil.rs`.

use fluid_engine::drycoil::{
    Configuration, DEFAULT_MAX_WATER_FLOW_RATIO, Nominal, NominalError, Rated, RatedCoil,
};
use fluid_engine::water;

const CP_A: f64 = 0.240278972; // RC-P

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

fn close(label: &str, got: f64, want: f64, tol: f64) {
    assert!(rel(got, want) < tol, "{label}: got {got}, want {want}");
}

/// Coil C of RC-C: 100,000 BTU/hr, 10 GPM, 2,000 CFM, EWT 180, EAT 60, heating.
/// Flows are the lb/hr values of `airside_ref.out.txt` ("C nominal").
fn nominal_c(configuration: Configuration) -> Nominal {
    Nominal {
        capacity_btu_hr: 100_000.0,
        water_lb_hr: 4859.599123,
        air_lb_hr: 9159.261859,
        entering_water_f: 180.0,
        entering_air_f: 60.0,
        cp_water_btu_lb_f: 1.00241519, // water 180 F, RC-P
        cp_air_btu_lb_f: CP_A,
        configuration,
        r_nominal: 2.0 / 3.0,
        n_w: 0.85,
        n_a: 0.8,
        max_water_lb_hr: None,
    }
}

/// Coil X of RC-X: 60,000 BTU/hr, 12 GPM, 2,500 CFM, EWT 44, EAT 80, cooling.
fn nominal_x() -> Nominal {
    Nominal {
        capacity_btu_hr: 60_000.0,
        water_lb_hr: 6008.914055,
        air_lb_hr: 11024.77813,
        entering_water_f: 44.0,
        entering_air_f: 80.0,
        cp_water_btu_lb_f: 1.00323307, // water 44 F, RC-P
        cp_air_btu_lb_f: CP_A,
        configuration: Configuration::CrossFlowUnmixed,
        r_nominal: 2.0 / 3.0,
        n_w: 0.85,
        n_a: 0.8,
        max_water_lb_hr: None,
    }
}

const CP_W_170: f64 = 1.001308405; // RC-P
const CP_W_180: f64 = 1.00241519;
const CP_W_44: f64 = 1.00323307;

/// One expected operating row of `airside_ref.out.txt`.
struct Row {
    m_w: f64,
    m_a: f64,
    cp_w: f64,
    t_w_in: f64,
    t_a_in: f64,
    q: f64,
    eps: f64,
    ua: f64,
    t_air_out: f64,
    t_w_out: f64,
}

fn check_row(label: &str, coil: &RatedCoil, r: &Row) {
    let op = coil.operate(r.m_w, r.m_a, r.cp_w, r.t_w_in, r.t_a_in);
    close(&format!("{label} Q"), op.q_btu_hr, r.q, 1e-6);
    close(&format!("{label} eps"), op.effectiveness, r.eps, 1e-6);
    close(&format!("{label} UA"), op.ua_btu_hr_f, r.ua, 1e-6);
    // Outlet temperatures as the plan 57.4 gives them.
    let sign = if r.t_w_in > r.t_a_in { 1.0 } else { -1.0 };
    let t_air_out = r.t_a_in + sign * op.q_btu_hr / (r.m_a * CP_A);
    close(&format!("{label} T_air_out"), t_air_out, r.t_air_out, 1e-6);
    let h_out = water::enthalpy_btu_lb(r.t_w_in).unwrap() - sign * op.q_btu_hr / r.m_w;
    let t_w_out = water::temperature_from_enthalpy_f(h_out).unwrap();
    close(&format!("{label} T_w_out"), t_w_out, r.t_w_out, 1e-6);
}

/// AC3, RC-C: coil C, counter flow.
#[test]
fn rc_c_nominal_and_part_load() {
    let coil = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    close("C Z", coil.z_nominal(), 0.4517812019, 1e-6);
    close("C NTU", coil.ntu_nominal(), 0.5257920461, 1e-6);
    close("C UA", coil.ua_nominal_btu_hr_f(), 1157.15158, 1e-6);
    // At nominal flows and temperatures Q = Q_nom within 1e-9.
    let op = coil.operate(4859.599123, 9159.261859, CP_W_180, 180.0, 60.0);
    close("C nominal Q", op.q_btu_hr, 100_000.0, 1e-9);
    check_row(
        "C @nominal",
        &coil,
        &Row {
            m_w: 4859.599123,
            m_a: 9159.261859,
            cp_w: CP_W_180,
            t_w_in: 180.0,
            t_a_in: 60.0,
            q: 100_000.0,
            eps: 0.3786539689,
            ua: 1157.15158,
            t_air_out: 105.4384763,
            t_w_out: 159.4490302,
        },
    );
    check_row(
        "C @part 50%w 70%a",
        &coil,
        &Row {
            m_w: 2429.799561,
            m_a: 6411.483301,
            cp_w: CP_W_170,
            t_w_in: 170.0,
            t_a_in: 65.0,
            q: 56864.82571,
            eps: 0.3515443583,
            ua: 761.720486,
            t_air_out: 101.9121576,
            t_w_out: 146.6025799,
        },
    );
    check_row(
        "C @low 5%w 70%a",
        &coil,
        &Row {
            m_w: 242.9799561,
            m_a: 6411.483301,
            cp_w: CP_W_170,
            t_w_in: 170.0,
            t_a_in: 65.0,
            q: 14431.29941,
            eps: 0.564908133,
            ua: 213.445387,
            t_air_out: 74.3676608,
            t_w_out: 110.5565998,
        },
    );
}

/// AC3, RC-X: coil X, cross flow unmixed, cooling.
#[test]
fn rc_x_nominal_and_part_load() {
    let coil = RatedCoil::new(&nominal_x()).unwrap();
    close("X Z", coil.z_nominal(), 0.439428066, 1e-6);
    close("X NTU", coil.ntu_nominal(), 1.279479693, 1e-6);
    close("X UA", coil.ua_nominal_btu_hr_f(), 3389.370309, 1e-6);
    let op = coil.operate(6008.914055, 11024.77813, CP_W_44, 44.0, 80.0);
    close("X nominal Q", op.q_btu_hr, 60_000.0, 1e-9);
    check_row(
        "X @nominal",
        &coil,
        &Row {
            m_w: 6008.914055,
            m_a: 11024.77813,
            cp_w: CP_W_44,
            t_w_in: 44.0,
            t_a_in: 80.0,
            q: 60_000.0,
            eps: 0.62916293,
            ua: 3389.370309,
            t_air_out: 57.35013452,
            t_w_out: 53.96429948,
        },
    );
    check_row(
        "X @part 60%w 60%a",
        &coil,
        &Row {
            m_w: 3605.348433,
            m_a: 6614.866877,
            cp_w: CP_W_44,
            t_w_in: 44.0,
            t_a_in: 78.0,
            q: 35468.18998,
            eps: 0.6563314802,
            ua: 2229.302439,
            t_air_out: 55.68472967,
            t_w_out: 53.81695947,
        },
    );
}

/// AC3, RC-M, RC-P2, RC-U: coil C as water-mixed, parallel, air-mixed. Each
/// also reproduces Q_nom at its nominal point (V2.1-5).
#[test]
fn rc_m_p2_u_configurations() {
    let nominal_flows = (4859.599123, 9159.261859);
    for (conf, ntu, ua) in [
        (
            Configuration::CrossFlowWaterMixedAirUnmixed,
            0.5366310944,
            1181.005919,
        ),
        (Configuration::ParallelFlow, 0.5495950037, 1209.536606),
        (
            Configuration::CrossFlowWaterUnmixedAirMixed,
            0.5357815974,
            1179.136365,
        ),
        (Configuration::CounterFlow, 0.5257920461, 1157.15158),
        (Configuration::CrossFlowUnmixed, f64::NAN, f64::NAN),
    ] {
        let coil = RatedCoil::new(&nominal_c(conf)).unwrap();
        if ntu.is_finite() {
            close(&format!("{conf:?} NTU"), coil.ntu_nominal(), ntu, 1e-6);
            close(
                &format!("{conf:?} UA"),
                coil.ua_nominal_btu_hr_f(),
                ua,
                1e-6,
            );
        }
        let op = coil.operate(nominal_flows.0, nominal_flows.1, CP_W_180, 180.0, 60.0);
        close(
            &format!("{conf:?} Q at nominal"),
            op.q_btu_hr,
            100_000.0,
            1e-9,
        );
    }
    // RC-M part load.
    let m = RatedCoil::new(&nominal_c(Configuration::CrossFlowWaterMixedAirUnmixed)).unwrap();
    check_row(
        "M @part 50%w 70%a",
        &m,
        &Row {
            m_w: 2429.799561,
            m_a: 6411.483301,
            cp_w: CP_W_170,
            t_w_in: 170.0,
            t_a_in: 65.0,
            q: 56691.21544,
            eps: 0.3504710812,
            ua: 777.4231296,
            t_air_out: 101.7994635,
            t_w_out: 146.6740791,
        },
    );
    // Coil X (cooling) at nominal as well.
    let x = RatedCoil::new(&nominal_x()).unwrap();
    let op = x.operate(6008.914055, 11024.77813, CP_W_44, 44.0, 80.0);
    close("X Q at nominal", op.q_btu_hr, 60_000.0, 1e-9);
}

const M_A_1600_CFM_65F: f64 = 7257.580742; // "C inverse": m_a

/// AC4, RC-I: coil C, 1,600 CFM at 65 F to 95 F, EWT 170.
#[test]
fn rc_i_inverse() {
    let coil = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    let q_req = M_A_1600_CFM_65F * CP_A * (95.0 - 65.0);
    close("Q_req", q_req, 52315.3212, 1e-9);
    let Rated::Flow(m_w) =
        coil.water_flow_for(q_req, M_A_1600_CFM_65F, CP_W_170, 170.0, 65.0, 95.0)
    else {
        panic!("expected Flow");
    };
    close("m_w", m_w, 1772.927027, 1e-6);
    let op = coil.operate(m_w, M_A_1600_CFM_65F, CP_W_170, 170.0, 65.0);
    close("Q = q_req", op.q_btu_hr, q_req, 1e-9);
    close("eps", op.effectiveness, 0.2857142857, 1e-6);
    close("UA", op.ua_btu_hr_f, 694.8674658, 1e-6);
    let h_out = water::enthalpy_btu_lb(170.0).unwrap() - q_req / m_w;
    close(
        "T_w_out",
        water::temperature_from_enthalpy_f(h_out).unwrap(),
        140.4924183,
        1e-6,
    );
    close(
        "ratio",
        m_w / coil.nominal_water_lb_hr(),
        0.3648298927,
        1e-6,
    );
}

// RC-K: room 96,000 BTU/hr at 65 F, coil C, EWT 170.
const M_A_K_120: f64 = 7264.283391;
const M_A_K_110: f64 = 8878.568588;

/// AC5, RC-K: capacity exceeded at the 120 F setpoint, solved at 110 F.
#[test]
fn rc_k_capacity_limits() {
    let coil = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    match coil.water_flow_for(96_000.0, M_A_K_120, CP_W_170, 170.0, 65.0, 120.0) {
        Rated::CapacityExceeded { q_max_btu_hr } => {
            close("q_max", q_max_btu_hr, 89268.7724, 1e-6);
            let at_max = coil.operate(coil.max_water_lb_hr(), M_A_K_120, CP_W_170, 170.0, 65.0);
            assert_eq!(q_max_btu_hr, at_max.q_btu_hr);
            // Maximum leaving air temperature of the plan: 116.1435675 F.
            close(
                "T_air_max",
                65.0 + q_max_btu_hr / (M_A_K_120 * CP_A),
                116.1435675,
                1e-6,
            );
        }
        other => panic!("expected CapacityExceeded, got {other:?}"),
    }
    let Rated::Flow(m_w) = coil.water_flow_for(96_000.0, M_A_K_110, CP_W_170, 170.0, 65.0, 110.0)
    else {
        panic!("expected Flow at 110 F");
    };
    close("ratio", m_w / coil.nominal_water_lb_hr(), 1.485318567, 1e-6);
    close("m_w", m_w, 7218.052805, 1e-6);
    let op = coil.operate(m_w, M_A_K_110, CP_W_170, 170.0, 65.0);
    close("Q = 96,000", op.q_btu_hr, 96_000.0, 1e-9);
    close("eps", op.effectiveness, 0.4285714286, 1e-6);
    close("UA", op.ua_btu_hr_f, 1284.445959, 1e-6);
    // The 2x maximum capacity at 1,600 CFM, from the plan's 57.5.
    let at_2x = coil.operate(2.0 * 4859.599123, M_A_1600_CFM_65F, CP_W_170, 170.0, 65.0);
    close("Q(2x) at 1600 CFM", at_2x.q_btu_hr, 89210.87403, 1e-6);
}

/// AC5: the entering water on the wrong side of the setpoint.
#[test]
fn water_temp_unusable() {
    let heat = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    // Heating: water 100 F cannot give a 120 F leaving air; equal is also unusable.
    for t_w in [100.0, 120.0] {
        assert_eq!(
            heat.water_flow_for(10_000.0, 7000.0, CP_W_170, t_w, 65.0, 120.0),
            Rated::WaterTempUnusable
        );
    }
    let cool = RatedCoil::new(&nominal_x()).unwrap();
    // Cooling: water 58 F cannot give a 55 F leaving air.
    for t_w in [58.0, 55.0] {
        assert_eq!(
            cool.water_flow_for(10_000.0, 7000.0, CP_W_44, t_w, 75.0, 55.0),
            Rated::WaterTempUnusable
        );
    }
    // 44 F water for a 55 F setpoint is usable.
    assert!(matches!(
        cool.water_flow_for(10_000.0, 7000.0, CP_W_44, 44.0, 75.0, 55.0),
        Rated::Flow(_)
    ));
}

/// AC5, RC-B: parallel flow at 200,000 BTU/hr is above what the coil can give.
#[test]
fn rc_b_effectiveness_too_high() {
    let mut n = nominal_c(Configuration::ParallelFlow);
    n.capacity_btu_hr = 200_000.0;
    match RatedCoil::new(&n) {
        Err(NominalError::EffectivenessTooHigh {
            max_capacity_btu_hr,
        }) => close("max capacity", max_capacity_btu_hr, 181909.8928, 1e-6),
        other => panic!("expected EffectivenessTooHigh, got {other:?}"),
    }
    // 181,000 is below the limit and builds.
    n.capacity_btu_hr = 181_000.0;
    assert!(RatedCoil::new(&n).is_ok());
}

/// AC5 (V2.1.1-T3, L81): the nominal check has no direction. Equal nominal
/// water and air temperatures are refused; either side may be warmer.
#[test]
fn equal_nominal_temperatures_are_refused_and_either_direction_is_rated() {
    let mut e = nominal_c(Configuration::CounterFlow);
    e.entering_air_f = e.entering_water_f;
    assert_eq!(
        RatedCoil::new(&e).err(),
        Some(NominalError::EqualTemperatures)
    );
    // A cooling rating (water 180 F, air 60 F was a heating rating; swap them).
    let mut n = nominal_c(Configuration::CounterFlow);
    std::mem::swap(&mut n.entering_water_f, &mut n.entering_air_f);
    assert!(RatedCoil::new(&n).is_ok());
    // A heating rating on the cooling coil X (water 44 F, air 80 F).
    let mut x = nominal_x();
    std::mem::swap(&mut x.entering_water_f, &mut x.entering_air_f);
    assert!(RatedCoil::new(&x).is_ok());
}

/// Inputs that are not finite or not positive.
#[test]
fn not_finite_inputs() {
    let base = nominal_c(Configuration::CounterFlow);
    let bad: [fn(&mut Nominal); 8] = [
        |n| n.capacity_btu_hr = f64::NAN,
        |n| n.capacity_btu_hr = 0.0,
        |n| n.water_lb_hr = f64::INFINITY,
        |n| n.air_lb_hr = -1.0,
        |n| n.entering_water_f = f64::NAN,
        |n| n.r_nominal = 0.0,
        |n| n.r_nominal = 1.5,
        |n| n.max_water_lb_hr = Some(f64::NAN),
    ];
    for f in bad {
        let mut n = base;
        f(&mut n);
        assert_eq!(RatedCoil::new(&n).err(), Some(NominalError::NotFinite));
    }
}

/// AC6: `max_water_lb_hr` None and Some(2 x nominal) are bit-identical; the
/// documented constant is 2.
#[test]
fn max_water_default_is_twice_nominal() {
    assert_eq!(DEFAULT_MAX_WATER_FLOW_RATIO, 2.0);
    let none = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    let mut n = nominal_c(Configuration::CounterFlow);
    n.max_water_lb_hr = Some(2.0 * n.water_lb_hr);
    let some = RatedCoil::new(&n).unwrap();
    assert_eq!(none.max_water_lb_hr(), some.max_water_lb_hr());
    assert_eq!(none.max_water_lb_hr(), 2.0 * 4859.599123);
    assert_eq!(none.nominal_water_lb_hr(), 4859.599123);
    // RC-I and RC-K cases, bit for bit.
    let q_req = M_A_1600_CFM_65F * CP_A * 30.0;
    for (q, ma, t_set) in [
        (q_req, M_A_1600_CFM_65F, 95.0),
        (96_000.0, M_A_K_120, 120.0),
        (96_000.0, M_A_K_110, 110.0),
    ] {
        let a = none.water_flow_for(q, ma, CP_W_170, 170.0, 65.0, t_set);
        let b = some.water_flow_for(q, ma, CP_W_170, 170.0, 65.0, t_set);
        assert_eq!(a, b);
        if let (Rated::Flow(x), Rated::Flow(y)) = (a, b) {
            assert_eq!(x.to_bits(), y.to_bits());
        }
    }
}

/// AC6, RC-K-max: a settable maximum at the 110 F point (ratio 1.485318567).
#[test]
fn max_water_settable() {
    let with_max = |ratio: f64| {
        let mut n = nominal_c(Configuration::CounterFlow);
        n.max_water_lb_hr = Some(ratio * n.water_lb_hr);
        RatedCoil::new(&n)
    };
    // 1.45 x nominal is below the 1.485 needed: capacity exceeded, with
    // q_max = Q(m_w,max) from `operate`.
    let low = with_max(1.45).unwrap();
    close("max flow", low.max_water_lb_hr(), 1.45 * 4859.599123, 1e-12);
    match low.water_flow_for(96_000.0, M_A_K_110, CP_W_170, 170.0, 65.0, 110.0) {
        Rated::CapacityExceeded { q_max_btu_hr } => {
            let op = low.operate(low.max_water_lb_hr(), M_A_K_110, CP_W_170, 170.0, 65.0);
            assert_eq!(q_max_btu_hr, op.q_btu_hr);
            assert!(q_max_btu_hr < 96_000.0);
            // The leaving air temperature it reaches is below the 110 F setpoint.
            assert!(65.0 + q_max_btu_hr / (M_A_K_110 * CP_A) < 110.0);
        }
        other => panic!("expected CapacityExceeded, got {other:?}"),
    }
    // 1.5 x nominal solves at the same flow as the default.
    let high = with_max(1.5).unwrap();
    let Rated::Flow(m_w) = high.water_flow_for(96_000.0, M_A_K_110, CP_W_170, 170.0, 65.0, 110.0)
    else {
        panic!("expected Flow");
    };
    close("ratio", m_w / high.nominal_water_lb_hr(), 1.485318567, 1e-6);
    // 0.999 x nominal is refused, 1.0 x nominal is accepted, zero and negative
    // are refused.
    assert_eq!(
        with_max(0.999).err(),
        Some(NominalError::MaxWaterBelowNominal)
    );
    assert_eq!(
        with_max(0.0).err(),
        Some(NominalError::MaxWaterBelowNominal)
    );
    assert_eq!(
        with_max(-1.0).err(),
        Some(NominalError::MaxWaterBelowNominal)
    );
    let equal = with_max(1.0).unwrap();
    assert_eq!(equal.max_water_lb_hr(), equal.nominal_water_lb_hr());
}

/// AC7: Q(m_w) non-decreasing on 20,000 grid points of [0, 2 m_nom], and
/// Q(0) = 0, for coil C (1,600 CFM, 170/65) and coil X (60 % air, 44/78).
#[test]
fn q_is_monotone_in_water_flow() {
    let c = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    let x = RatedCoil::new(&nominal_x()).unwrap();
    let cases = [
        ("C", &c, M_A_1600_CFM_65F, CP_W_170, 170.0, 65.0),
        ("X", &x, 0.6 * 11024.77813, CP_W_44, 44.0, 78.0),
    ];
    for (name, coil, m_a, cp_w, t_w, t_a) in cases {
        let m_nom = coil.nominal_water_lb_hr();
        assert_eq!(
            coil.operate(0.0, m_a, cp_w, t_w, t_a).q_btu_hr,
            0.0,
            "{name} Q(0)"
        );
        let n = 20_000;
        let mut prev = 0.0;
        for i in 0..=n {
            let q = coil
                .operate(2.0 * m_nom * i as f64 / n as f64, m_a, cp_w, t_w, t_a)
                .q_btu_hr;
            assert!(q.is_finite() && q >= prev, "{name} step {i}: {q} < {prev}");
            prev = q;
        }
        assert!(prev > 0.0);
    }
}

/// Robustness: zero air flow and zero water flow give zero load and no NaN;
/// `water_flow_for` with no load asks for no water.
#[test]
fn zero_flows_and_zero_load() {
    let c = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    for (mw, ma) in [(0.0, 7000.0), (3000.0, 0.0), (0.0, 0.0)] {
        let op = c.operate(mw, ma, CP_W_170, 170.0, 65.0);
        assert_eq!(op.q_btu_hr, 0.0);
        assert!(op.ua_btu_hr_f.is_finite() && op.effectiveness == 0.0);
    }
    assert_eq!(
        c.water_flow_for(0.0, 7000.0, CP_W_170, 170.0, 65.0, 95.0),
        Rated::Flow(0.0)
    );
}

/// The solved flow reproduces the load for a spread of loads (bisection check).
#[test]
fn bisection_reproduces_load() {
    let c = RatedCoil::new(&nominal_c(Configuration::CounterFlow)).unwrap();
    for q_req in [500.0, 5000.0, 25000.0, 52315.3212, 80000.0] {
        let Rated::Flow(m) = c.water_flow_for(q_req, M_A_1600_CFM_65F, CP_W_170, 170.0, 65.0, 95.0)
        else {
            panic!("no flow for {q_req}");
        };
        let q = c
            .operate(m, M_A_1600_CFM_65F, CP_W_170, 170.0, 65.0)
            .q_btu_hr;
        close(&format!("Q for {q_req}"), q, q_req, 1e-9);
    }
}

// ---------------------------------------------------------------------------
// Fix round 1 (architect review of PR #71)
// ---------------------------------------------------------------------------

/// Regime 5 (water mixed, air unmixed, water is CMax) with Z = 0.015, which is
/// in the 0.01 < Z <= 0.03 band where Modelica's guard would break the nominal.
fn nominal_regime5(capacity_btu_hr: f64) -> Nominal {
    Nominal {
        capacity_btu_hr,
        water_lb_hr: 10_000.0,
        air_lb_hr: 625.782095072,
        cp_water_btu_lb_f: CP_W_180,
        configuration: Configuration::CrossFlowWaterMixedAirUnmixed,
        ..nominal_c(Configuration::CounterFlow)
    }
}

/// Q at the nominal flows and temperatures of `n`.
fn q_at_nominal(coil: &RatedCoil, n: &Nominal) -> f64 {
    coil.operate(
        n.water_lb_hr,
        n.air_lb_hr,
        n.cp_water_btu_lb_f,
        n.entering_water_f,
        n.entering_air_f,
    )
    .q_btu_hr
}

const R5_Z: f64 = 0.015;
const R5_Q_AT_EPS_1: f64 = 625.782095072 * CP_A * 120.0; // CMin * dT, BTU/hr

/// Change 1(a): nominal reproduced exactly at eps = 0.8 in the Z band.
#[test]
fn regime5_nominal_exact_eps_08() {
    let q_nom = 0.8 * R5_Q_AT_EPS_1;
    close("Q_nom", q_nom, 14_434.778736, 1e-6);
    let n = nominal_regime5(q_nom);
    let coil = RatedCoil::new(&n).expect("builds");
    close("Q at nominal", q_at_nominal(&coil, &n), q_nom, 1e-9);
}

/// Change 1(b): eps = 0.9923, above the guarded inverse's domain (0.99215).
#[test]
fn regime5_nominal_exact_eps_09923() {
    let q_nom = 0.9923 * R5_Q_AT_EPS_1;
    close("Q_nom", q_nom, 17_904.538675, 1e-6);
    let n = nominal_regime5(q_nom);
    let coil = RatedCoil::new(&n).expect("builds");
    assert!(coil.ua_nominal_btu_hr_f().is_finite() && coil.ua_nominal_btu_hr_f() > 0.0);
    close("Q at nominal", q_at_nominal(&coil, &n), q_nom, 1e-9);
}

/// Change 1(c): 1.0001 x the raw-Z bound is too high; the limit is
/// (1 - e^-Z)/Z * CMin * dT.
#[test]
fn regime5_too_high_reports_raw_z_bound() {
    let bound = (1.0 - (-R5_Z).exp()) / R5_Z * R5_Q_AT_EPS_1;
    match RatedCoil::new(&nominal_regime5(1.0001 * bound)) {
        Err(NominalError::EffectivenessTooHigh {
            max_capacity_btu_hr,
        }) => close("max capacity", max_capacity_btu_hr, bound, 1e-9),
        other => panic!("expected EffectivenessTooHigh, got {other:?}"),
    }
}

fn below(x: f64) -> f64 {
    f64::from_bits(x.to_bits() - 1)
}

/// Change 2: eps_nom just below eps_max never gives an Ok coil with
/// non-finite or non-positive derived values.
#[test]
fn no_ok_coil_with_bad_derived_values_near_eps_max() {
    // Coil C: water CMax (4871 vs 2201 BTU/hr/F), so Z = 0.4518.
    let z = 0.4517812019;
    let cmin = 9159.261859 * CP_A;
    let cases = [
        (Configuration::ParallelFlow, 1.0 / (1.0 + z)),
        (Configuration::CounterFlow, 1.0 - f64::EPSILON / 2.0),
        (Configuration::CrossFlowUnmixed, 1.0 - f64::EPSILON / 2.0),
        (
            Configuration::CrossFlowWaterMixedAirUnmixed,
            (1.0 - (-z).exp()) / z,
        ),
        (
            Configuration::CrossFlowWaterUnmixedAirMixed,
            1.0 - (-1.0 / z).exp(),
        ),
    ];
    for (configuration, eps_max) in cases {
        let eps = if eps_max >= 1.0 {
            1.0 - f64::EPSILON / 2.0
        } else {
            below(eps_max)
        };
        let mut n = nominal_c(configuration);
        n.capacity_btu_hr = eps * cmin * 120.0;
        match RatedCoil::new(&n) {
            Err(NominalError::EffectivenessTooHigh { .. }) => {}
            Ok(coil) => {
                let ua = coil.ua_nominal_btu_hr_f();
                assert!(ua.is_finite() && ua > 0.0, "{configuration:?}: UA {ua}");
                assert!(coil.ntu_nominal().is_finite() && coil.ntu_nominal() > 0.0);
                let q = q_at_nominal(&coil, &n);
                assert!(q.is_finite(), "{configuration:?}: Q {q}");
            }
            other => panic!("{configuration:?}: unexpected {other:?}"),
        }
    }
}

/// Z = 1 exactly: water 1000 lb/hr x 1.0, air 4000 lb/hr x 0.25.
fn nominal_z1(eps: f64) -> Nominal {
    Nominal {
        capacity_btu_hr: eps * 1000.0 * 120.0,
        water_lb_hr: 1000.0,
        air_lb_hr: 4000.0,
        cp_water_btu_lb_f: 1.0,
        cp_air_btu_lb_f: 0.25,
        configuration: Configuration::CrossFlowUnmixed,
        ..nominal_c(Configuration::CounterFlow)
    }
}

/// `epsilon_ntuZ` for cross flow unmixed (the forward equation).
fn eps_cross_unmixed(ntu: f64, z: f64) -> f64 {
    let a = ntu.powf(-0.22);
    1.0 - (((-ntu * z * a).exp() - 1.0) / (z * a)).exp()
}

/// Change 3: a cross-flow-unmixed eps below the NTU range is `NotFinite`.
#[test]
fn cross_flow_unmixed_z1_eps_too_small() {
    assert_eq!(
        RatedCoil::new(&nominal_z1(1e-11)).err(),
        Some(NominalError::NotFinite)
    );
}

/// Change 3: eps = 1 - 1e-10 is above eps(1e6, 1) = 1 - 8.4e-10.
#[test]
fn cross_flow_unmixed_z1_eps_too_high() {
    match RatedCoil::new(&nominal_z1(1.0 - 1e-10)) {
        Err(NominalError::EffectivenessTooHigh {
            max_capacity_btu_hr,
        }) => close(
            "max capacity",
            max_capacity_btu_hr,
            eps_cross_unmixed(1e6, 1.0) * 1000.0 * 120.0,
            1e-9,
        ),
        other => panic!("expected EffectivenessTooHigh, got {other:?}"),
    }
}

/// Change 3 control: 2 x eps(1.5e-10, 1) is inside the range.
#[test]
fn cross_flow_unmixed_z1_control_builds() {
    let eps = 2.0 * eps_cross_unmixed(1.5e-10, 1.0);
    let n = nominal_z1(eps);
    let coil = RatedCoil::new(&n).expect("builds");
    close(
        "Q at nominal",
        q_at_nominal(&coil, &n),
        n.capacity_btu_hr,
        1e-6,
    );
    // At eps ~ 3e-10 the `1e-10 * deltaCMin` term that `epsilon_C` adds to Z
    // (a Modelica constant) shifts Z by 5e-9 relative, which moves eps by
    // about 4e-7 relative, so the bound there is 1e-6. 1e-9 holds from larger eps.
    let n = nominal_z1(1e-3);
    let coil = RatedCoil::new(&n).expect("builds");
    close(
        "Q at nominal 1e-3",
        q_at_nominal(&coil, &n),
        n.capacity_btu_hr,
        1e-9,
    );
}
