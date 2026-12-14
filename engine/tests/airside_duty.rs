//! V2.1.1-T3: an Air side coil's duty comes from its temperatures
//! (`docs/PLAN.md` 70.4.2, L79-L81, acceptance criteria 2-6).
//!
//! Criterion 1 (byte-identical output except the listed drawings) is covered
//! by `golden.rs`, the contract tests and the PR's before/after run;
//! criterion 7 by `no_coil_mode_outside_the_legacy_serde_types`.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::drycoil::{Configuration, Nominal, RatedCoil};
use fluid_engine::graph::{ComponentData, Duty, Graph, RatedLoad};
use fluid_engine::medium::Medium;
use fluid_engine::model::Port;
use fluid_engine::net::{NetEnd, Network};
use fluid_engine::result::{CalculationResult, IssueCode, ObjectResult, Status};
use fluid_engine::{air, calculate_json, flow, solve, thermal, validate, water};
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn valid(name: &str) -> Value {
    let path: PathBuf = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/v3/valid")
        .join(name);
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

fn set(v: &mut Value, id: &str, path: &[&str], value: Value) {
    let key = if v["rooms"].as_array().unwrap().iter().any(|c| c["id"] == id) {
        "rooms"
    } else {
        "components"
    };
    let comp = v[key]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == id)
        .unwrap_or_else(|| panic!("no object {id}"));
    let mut at = &mut comp["parameters"];
    for key in &path[..path.len() - 1] {
        at = &mut at[*key];
    }
    at[path[path.len() - 1]] = value;
}

fn run(v: &Value) -> CalculationResult {
    calculate_json(&v.to_string())
}

fn solved(v: &Value) -> CalculationResult {
    let r = run(v);
    assert_eq!(r.status, Status::Ok, "{:#?}", r.errors);
    r
}

fn text(r: &CalculationResult) -> String {
    serde_json::to_string(r).unwrap()
}

fn coil_result<'a>(
    r: &'a CalculationResult,
    id: &str,
) -> &'a fluid_engine::result::AirSideCoilResult {
    match &r.results[id] {
        ObjectResult::AirSideCoil(c) => c,
        other => panic!("{id}: {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// Criterion 2: the temperatures decide, the v3 mode field does not.
// ---------------------------------------------------------------------------

/// RC-R1: a 55 F setpoint, 75 F entering air (the room), 44 F water.
#[test]
fn a_55_f_setpoint_with_75_f_air_and_44_f_water_cools() {
    let r = solved(&valid("rc-r1.json"));
    let c = coil_result(&r, "C1");
    assert!((c.air_side.entering_air_temp_f - 75.0).abs() < 1e-9);
    assert!((c.air_side.leaving_air_temp_f - 55.0).abs() < 1e-9);
    // Cooling the air warms the water.
    assert!(c.water.outlet_temp_f > c.water.inlet_temp_f);
    assert!((c.water.inlet_temp_f - 44.0).abs() < 1e-9);
}

#[test]
fn swapping_the_v3_mode_gives_byte_identical_results_on_a_cooling_coil() {
    let base = valid("rc-r1.json");
    let mut flipped = base.clone();
    set(&mut flipped, "C1", &["mode"], json!("heating"));
    assert_eq!(text(&run(&base)), text(&run(&flipped)));
    assert_eq!(run(&flipped).status, Status::Ok);
}

/// RC-K-110 with its room at 95 F: the coil takes 95 F air to 115 F with 180 F
/// water, so it heats.
fn heating_95() -> Value {
    let mut v = valid("rc-k-110.json");
    set(&mut v, "B1", &["supply_temp_f"], json!(180));
    set(&mut v, "R1", &["setpoint_f"], json!(95));
    set(&mut v, "C1", &["leaving_air_temp_f"], json!(115));
    v
}

#[test]
fn a_115_f_setpoint_with_95_f_air_and_180_f_water_heats() {
    let r = solved(&heating_95());
    let c = coil_result(&r, "C1");
    assert!((c.air_side.entering_air_temp_f - 95.0).abs() < 1e-9);
    assert!((c.air_side.leaving_air_temp_f - 115.0).abs() < 1e-9);
    // Heating the air cools the water.
    assert!(c.water.outlet_temp_f < c.water.inlet_temp_f);
    assert!((c.water.inlet_temp_f - 180.0).abs() < 1e-9);
}

#[test]
fn swapping_the_v3_mode_gives_byte_identical_results_on_a_heating_coil() {
    let base = heating_95();
    let mut flipped = base.clone();
    set(&mut flipped, "C1", &["mode"], json!("cooling"));
    assert_eq!(text(&run(&base)), text(&run(&flipped)));
    // The shipped RC-K-110 too.
    let base = valid("rc-k-110.json");
    let mut flipped = base.clone();
    set(&mut flipped, "C1", &["mode"], json!("cooling"));
    assert_eq!(text(&run(&base)), text(&run(&flipped)));
}

// ---------------------------------------------------------------------------
// Criterion 3: water on the wrong side of the setpoint.
// ---------------------------------------------------------------------------

#[test]
fn cooling_needed_with_water_warmer_than_the_setpoint_is_coil_water_temp_unusable() {
    // 60 F water, 55 F setpoint, 75 F air.
    let mut v = valid("rc-r1.json");
    set(&mut v, "CH1", &["supply_temp_f"], json!(60));
    for mode in ["cooling", "heating"] {
        set(&mut v, "C1", &["mode"], json!(mode));
        let r = run(&v);
        assert_eq!(r.status, Status::Invalid);
        assert_eq!(r.errors.len(), 1, "{:#?}", r.errors);
        let e = &r.errors[0];
        assert_eq!(e.code, IssueCode::CoilWaterTempUnusable);
        assert_eq!(e.object_id.as_deref(), Some("C1"));
        assert_eq!(
            e.message,
            "Coil C1: the entering water (60.0 F) cannot move the air towards the setpoint \
             (55.0 F). Lower the chilled water temperature or raise the leaving air temperature."
        );
        assert!(!e.message.to_lowercase().contains("mode"), "{}", e.message);
    }
}

#[test]
fn heating_needed_with_water_cooler_than_the_setpoint_is_coil_water_temp_unusable() {
    let mut v = valid("rc-k-110.json");
    set(&mut v, "B1", &["supply_temp_f"], json!(105));
    let r = run(&v);
    assert_eq!(r.errors.len(), 1, "{:#?}", r.errors);
    let e = &r.errors[0];
    assert_eq!(e.code, IssueCode::CoilWaterTempUnusable);
    assert!(
        e.message
            .contains("cannot move the air towards the setpoint (110.0 F)")
    );
    assert!(!e.message.to_lowercase().contains("mode"));
}

// ---------------------------------------------------------------------------
// Criterion 4: zero duty is off.
// ---------------------------------------------------------------------------

/// The rating of RC-R1's coil C1 (counter flow, 60,000 BTU/hr, 12 GPM,
/// 2,500 CFM, 44 F water, 78 F air), as the engine derives it.
fn rated_c1() -> (RatedCoil, f64, f64) {
    let (ewt, eat) = (44.0, 78.0);
    let rho_w = water::density_lb_ft3(ewt).unwrap();
    let rho_a = air::density_lb_ft3(eat).unwrap();
    let water_lb_hr = 12.0 * 60.0 / 7.480519480519 * rho_w;
    let air_lb_hr = 2500.0 * rho_a * 60.0;
    let model = RatedCoil::new(&Nominal {
        capacity_btu_hr: 60_000.0,
        water_lb_hr,
        air_lb_hr,
        entering_water_f: ewt,
        entering_air_f: eat,
        cp_water_btu_lb_f: water::cp_btu_lb_f(ewt).unwrap(),
        cp_air_btu_lb_f: air::cp_btu_lb_f(eat).unwrap(),
        configuration: Configuration::CounterFlow,
        r_nominal: 2.0 / 3.0,
        n_w: 0.85,
        n_a: 0.8,
        max_water_lb_hr: None,
    })
    .unwrap();
    (model, air_lb_hr, 2500.0)
}

/// `source -> C1 -> source` on water, with one rated coil whose air enters at
/// `t_in` and is to leave at `t_set`, the source at `supply_f`.
fn rated_ring(source: ComponentData, t_in: f64, t_set: f64) -> Network {
    let (model, m_a, cfm) = rated_c1();
    let q = (m_a
        * (Medium::Air.enthalpy_btu_lb(t_in).unwrap()
            - Medium::Air.enthalpy_btu_lb(t_set).unwrap()))
    .abs();
    let mut net = Network::new(Medium::Water);
    net.add_component("S1", source)
        .add_component("C1", ComponentData::rated_coil(0))
        .add_link(
            "P1",
            NetEnd::port("S1", Port::Out),
            NetEnd::port("C1", Port::In),
        )
        .add_link(
            "P2",
            NetEnd::port("C1", Port::Out),
            NetEnd::port("S1", Port::In),
        );
    net.rated.push(RatedLoad {
        model,
        m_a_lb_hr: m_a,
        air_cfm: cfm,
        t_a_in_f: t_in,
        t_set_f: t_set,
        q_btu_hr: q,
        limit_gpm: 24.0,
        limit_set_on_coil: false,
    });
    net
}

fn chiller(t: f64) -> ComponentData {
    ComponentData::Chiller { supply_temp_f: t }
}

fn boiler(t: f64) -> ComponentData {
    ComponentData::Boiler { supply_temp_f: t }
}

#[test]
fn entering_air_equal_to_the_setpoint_is_off() {
    let net = rated_ring(chiller(44.0), 60.0, 60.0);
    let g: Graph = validate::validate_network(&net).unwrap();
    assert_eq!(g.duty(g.component_index("C1").unwrap()), Some(Duty::None));
    let r = solve::solve(&g, solve::MAX_ITERATIONS);
    // No coil issue, no matter what the water temperature is.
    assert!(
        r.errors
            .iter()
            .all(|e| e.object_id.as_deref() != Some("C1") || e.code == IssueCode::ZeroFlow),
        "{:#?}",
        r.errors
    );
    if r.status == Status::Ok {
        let c = coil_result(&r, "C1");
        assert_eq!(c.water.mass_flow_lb_hr, 0.0);
        assert_eq!(c.water.load_btu_hr, 0.0);
        assert_eq!(
            c.air_side.entering_air_temp_f,
            c.air_side.leaving_air_temp_f
        );
    }
}

/// What the water solve does with a coil that demands no flow, recorded for
/// the PR (risk 72.1-2): the result is stable and names no coil issue.
#[test]
fn a_coil_that_is_off_does_not_report_a_coil_issue_in_any_water_temperature() {
    for supply in [44.0, 60.0, 120.0, 180.0] {
        let src = if supply < 60.0 {
            chiller(supply)
        } else {
            boiler(supply)
        };
        let net = rated_ring(src, 60.0, 60.0);
        let g = validate::validate_network(&net).unwrap();
        let r = solve::solve(&g, solve::MAX_ITERATIONS);
        for e in &r.errors {
            assert!(
                !matches!(
                    e.code,
                    IssueCode::CoilWaterTempUnusable | IssueCode::CoilCapacityExceeded
                ),
                "{supply}: {e:?}"
            );
        }
    }
}

#[test]
fn duty_of_temps_follows_the_setpoint_and_has_a_zero() {
    assert_eq!(Duty::of_temps(75.0, 55.0), Duty::Cooling);
    assert_eq!(Duty::of_temps(60.0, 110.0), Duty::Heating);
    assert_eq!(Duty::of_temps(60.0, 60.0), Duty::None);
    assert_eq!(Duty::of_temps(60.0, 60.0 + 1e-12), Duty::None);
    assert_eq!(Duty::of_temps(60.0, 60.001), Duty::Heating);
    assert_eq!(Duty::of_temps(60.0, 59.999), Duty::Cooling);
}

// ---------------------------------------------------------------------------
// Criterion 5: the nominal check has no direction.
// ---------------------------------------------------------------------------

#[test]
fn equal_nominal_water_and_air_temperatures_are_refused() {
    for (file, id, t) in [("rc-r1.json", "C1", 78), ("rc-k-110.json", "C1", 60)] {
        let mut v = valid(file);
        set(&mut v, id, &["nominal", "entering_water_temp_f"], json!(t));
        set(&mut v, id, &["nominal", "entering_air_temp_f"], json!(t));
        let r = run(&v);
        assert_eq!(r.status, Status::Invalid);
        assert!(
            r.errors
                .iter()
                .any(|e| e.code == IssueCode::InvalidParameter
                    && e.object_id.as_deref() == Some(id)
                    && e.field.as_deref() == Some("parameters.nominal")
                    && e.message.contains("must differ")
                    && !e.message.to_lowercase().contains("mode")),
            "{:#?}",
            r.errors
        );
    }
}

#[test]
fn a_cooling_rating_on_a_heating_coil_and_the_reverse_are_accepted() {
    // RC-K-110's heating coil, rated as a cooling coil (44 F water, 78 F air).
    let mut v = valid("rc-k-110.json");
    set(
        &mut v,
        "C1",
        &["nominal", "entering_water_temp_f"],
        json!(44),
    );
    set(&mut v, "C1", &["nominal", "entering_air_temp_f"], json!(78));
    set(&mut v, "C1", &["nominal", "capacity_btu_hr"], json!(40_000));
    assert_eq!(run(&v).status, Status::Ok, "{:#?}", run(&v).errors);
    // RC-R1's cooling coil, rated as a heating coil (180 F water, 60 F air).
    let mut v = valid("rc-r1.json");
    set(
        &mut v,
        "C1",
        &["nominal", "entering_water_temp_f"],
        json!(180),
    );
    set(&mut v, "C1", &["nominal", "entering_air_temp_f"], json!(60));
    set(
        &mut v,
        "C1",
        &["nominal", "capacity_btu_hr"],
        json!(200_000),
    );
    assert_eq!(run(&v).status, Status::Ok, "{:#?}", run(&v).errors);
}

// ---------------------------------------------------------------------------
// Criterion 6 / risk 72.1-1: entering air that crosses the setpoint.
// ---------------------------------------------------------------------------

#[test]
fn entering_air_that_crosses_the_setpoint_ends_settled_or_not_converged_never_a_panic() {
    // RC-R1's entering air is the room's 75 F; sweep the coil's setpoint
    // across it and through the equal-temperature point.
    for delta in [
        -1.0, -1e-3, -1e-6, -1e-9, -1e-12, 0.0, 1e-12, 1e-9, 1e-6, 1e-3, 1.0,
    ] {
        for max_iter in [1, 2, 100] {
            let mut v = valid("rc-r1.json");
            set(&mut v, "C1", &["leaving_air_temp_f"], json!(75.0 + delta));
            let d = fluid_engine::drawing::parse_drawing(&v.to_string()).unwrap();
            let r = fluid_engine::system::calculate_with_max_iter(&d, max_iter);
            // Settled (ok), refused by an input or room rule (invalid), or
            // `not_converged` (an invalid result carrying that one error).
            assert!(
                r.status == Status::Ok || !r.errors.is_empty(),
                "{delta} {max_iter}: {:?}",
                r.status
            );
            if r.status == Status::Ok {
                let c = coil_result(&r, "C1");
                assert!(c.water.mass_flow_lb_hr.is_finite() && c.water.mass_flow_lb_hr >= 0.0);
            }
        }
    }
    // The same on the heating coil, whose room is at 65 F.
    for delta in [-1.0, -1e-6, -1e-12, 0.0, 1e-12, 1e-6, 1.0] {
        let mut v = valid("rc-k-110.json");
        set(&mut v, "C1", &["leaving_air_temp_f"], json!(65.0 + delta));
        let r = run(&v);
        assert!(r.status == Status::Ok || !r.errors.is_empty());
    }
}

// ---------------------------------------------------------------------------
// Review item from T2 (mutant m1 of PR 98): a saturated coil keeps the sign
// of its water-side load.
// ---------------------------------------------------------------------------

/// The temperature of the water leaving the rated coil `C1`, with the water
/// forced to the flow `m`: a flow at which the coil cannot reach its setpoint
/// (it is saturated), so the heat is what the coil gives, not what the air
/// needs.
fn saturated_outlet(source: ComponentData, t_in: f64, t_set: f64, m: f64) -> (f64, f64) {
    let net = rated_ring(source, t_in, t_set);
    let g = validate::validate_network(&net).unwrap();
    let mut flows = vec![0.0; g.components.len()];
    flows[g.component_index("C1").unwrap()] = m;
    flows[g.component_index("S1").unwrap()] = m;
    let f = flow::solve_flows(&g, &flows).unwrap();
    let th = thermal::solve_thermal(&g, &f).unwrap();
    (
        th.pipe_temp[g.pipe_index("P1").unwrap()],
        th.pipe_temp[g.pipe_index("P2").unwrap()],
    )
}

#[test]
fn a_saturated_heating_coil_cools_its_water_and_a_saturated_cooling_coil_warms_it() {
    let m = 3000.0; // lb/hr: well below what the air side asks for.
    // Heating: 60 F air to 140 F is far beyond what the coil gives at this flow.
    let (t_in, t_out) = saturated_outlet(boiler(180.0), 60.0, 140.0, m);
    assert!((t_in - 180.0).abs() < 1e-9);
    assert!(
        t_out < t_in,
        "heating must cool the water: {t_in} -> {t_out}"
    );
    assert!(
        t_out >= 60.0,
        "the water cannot leave colder than the air: {t_out}"
    );
    // Cooling: 78 F air to 40 F, with 44 F water.
    let (t_in, t_out) = saturated_outlet(chiller(44.0), 78.0, 40.0 + 10.0, m);
    assert!((t_in - 44.0).abs() < 1e-9);
    assert!(
        t_out > t_in,
        "cooling must warm the water: {t_in} -> {t_out}"
    );
    assert!(
        t_out <= 78.0,
        "the water cannot leave warmer than the air: {t_out}"
    );
}

// ---------------------------------------------------------------------------
// Criterion 7: no mode left in the working types.
// ---------------------------------------------------------------------------

#[test]
fn no_coil_mode_outside_the_legacy_serde_types() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    for f in [
        "graph.rs",
        "net.rs",
        "solve.rs",
        "thermal.rs",
        "system.rs",
        "drycoil.rs",
    ] {
        let t = fs::read_to_string(src.join(f)).unwrap();
        assert!(!t.contains("CoilMode"), "{f} names CoilMode");
    }
}
