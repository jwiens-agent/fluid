//! V2.1-T7 acceptance tests (`docs/PLAN.md` 58.3 to 58.5, 62.4): the coupled
//! solve of the air and water networks, and the results of an Air side coil.
//!
//! Every expected value is copied from the reference table of 62.4
//! (`docs/reference/airside_ref*.out.txt`, `series_rooms_ref.out.txt`) and the
//! engine is compared against it at 1e-6 relative unless a test says
//! otherwise. Everything goes through the public API: `calculate_json` on the
//! fixtures of `schema/examples/v3`, changed in memory where a test needs a
//! variant. The golden files and `golden.rs` are not touched.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::drawing::{CoilParams, Component, parse_drawing};
use fluid_engine::drycoil::{Configuration, Nominal, Rated, RatedCoil};
use fluid_engine::result::{
    AirSideCoilResult, CalculationResult, ComponentResult, Direction, Issue, IssueCode,
    ObjectResult, RoomResult, Severity, Status,
};
use fluid_engine::{air, calculate_json, system, water};
use jsonschema::Validator;
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn read(path: &Path) -> String {
    // Source-text and fixture reads normalise CRLF (a Windows checkout).
    fs::read_to_string(path)
        .unwrap_or_else(|e| panic!("{}: {e}", path.display()))
        .replace("\r\n", "\n")
}

fn fixture(dir: &str, name: &str) -> Value {
    let path = schema_dir().join("examples/v3").join(dir).join(name);
    serde_json::from_str(&read(&path)).unwrap_or_else(|e| panic!("{name}: {e}"))
}

fn valid(name: &str) -> Value {
    fixture("valid", name)
}

fn engine_invalid(name: &str) -> Value {
    fixture("engine-invalid", name)
}

fn run(v: &Value) -> CalculationResult {
    calculate_json(&v.to_string())
}

fn solved(v: &Value) -> CalculationResult {
    let r = run(v);
    assert_eq!((r.status, r.version), (Status::Ok, 3), "{:#?}", r.errors);
    r
}

fn errors_of(v: &Value) -> Vec<Issue> {
    let r = run(v);
    assert_eq!(
        (r.status, r.version),
        (Status::Invalid, 3),
        "{:#?}",
        r.errors
    );
    assert!(r.results.is_empty(), "no numbers next to errors");
    r.errors
}

fn result_schema() -> Validator {
    let text = read(&schema_dir().join("calculation-result.v3.schema.json"));
    let schema: Value = serde_json::from_str(&text).unwrap();
    jsonschema::draft202012::new(&schema).unwrap()
}

#[track_caller]
fn near(got: f64, want: f64, rel: f64) {
    assert!(
        (got - want).abs() <= rel * want.abs().max(1e-300),
        "got {got}, want {want} (relative tolerance {rel})"
    );
}

#[track_caller]
fn near_abs(got: f64, want: f64, abs: f64) {
    assert!((got - want).abs() <= abs, "got {got}, want {want} (±{abs})");
}

fn coil<'a>(r: &'a CalculationResult, id: &str) -> &'a AirSideCoilResult {
    match &r.results[id] {
        ObjectResult::AirSideCoil(c) => c,
        other => panic!("{id}: {other:?}"),
    }
}

fn source<'a>(r: &'a CalculationResult, id: &str) -> &'a ComponentResult {
    match &r.results[id] {
        ObjectResult::Boiler(c) | ObjectResult::Chiller(c) | ObjectResult::Coil(c) => c,
        other => panic!("{id}: {other:?}"),
    }
}

fn room(r: &CalculationResult, id: &str) -> RoomResult {
    match &r.results[id] {
        ObjectResult::Room(x) => x.clone(),
        other => panic!("{id}: {other:?}"),
    }
}

fn set(v: &mut Value, id: &str, path: &[&str], value: Value) {
    let comp = v["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == id)
        .unwrap_or_else(|| panic!("no component {id}"));
    let mut at = &mut comp["parameters"];
    for key in &path[..path.len() - 1] {
        at = &mut at[*key];
    }
    at[path[path.len() - 1]] = value;
}

#[track_caller]
fn assert_issue(
    i: &Issue,
    code: IssueCode,
    object: &str,
    field: Option<&str>,
    related: &[&str],
    message: &str,
) {
    assert_eq!(i.code, code, "{i:?}");
    assert_eq!(i.object_id.as_deref(), Some(object), "{i:?}");
    assert_eq!(i.field.as_deref(), field, "{i:?}");
    assert_eq!(i.related_ids, related, "{i:?}");
    assert_eq!(i.message, message, "{i:?}");
}

/// The rating of the Air side coil with parameters `p`, built here from the
/// fixture's numbers with the public property functions (the same arithmetic
/// as `docs/PLAN.md` 57.3, written again so the result block is checked
/// against an independent construction).
fn rated(p: &Value) -> RatedCoil {
    let n = &p["nominal"];
    let f = |v: &Value| v.as_f64().unwrap();
    let (ewt, eat) = (f(&n["entering_water_temp_f"]), f(&n["entering_air_temp_f"]));
    let rho_w = water::density_lb_ft3(ewt).unwrap();
    let rho_a = air::density_lb_ft3(eat).unwrap();
    let lb_hr_from_gpm = |gpm: f64| gpm * 60.0 / 7.480519480519 * rho_w;
    RatedCoil::new(&Nominal {
        capacity_btu_hr: f(&n["capacity_btu_hr"]),
        water_lb_hr: lb_hr_from_gpm(f(&n["water_gpm"])),
        air_lb_hr: f(&n["air_cfm"]) * rho_a * 60.0,
        entering_water_f: ewt,
        entering_air_f: eat,
        cp_water_btu_lb_f: water::cp_btu_lb_f(ewt).unwrap(),
        cp_air_btu_lb_f: air::cp_btu_lb_f(eat).unwrap(),
        configuration: match p["configuration"].as_str().unwrap() {
            "parallel_flow" => Configuration::ParallelFlow,
            "counter_flow" => Configuration::CounterFlow,
            "cross_flow_unmixed" => Configuration::CrossFlowUnmixed,
            "cross_flow_water_mixed_air_unmixed" => Configuration::CrossFlowWaterMixedAirUnmixed,
            _ => Configuration::CrossFlowWaterUnmixedAirMixed,
        },
        heating: p["mode"] == "heating",
        r_nominal: f(&p["r_nominal"]),
        n_w: f(&p["n_w"]),
        n_a: f(&p["n_a"]),
        max_water_lb_hr: p.get("max_water_gpm").map(|g| lb_hr_from_gpm(f(g))),
    })
    .unwrap()
}

/// The checks every coupled `ok` result must pass (AC1, AC5 and AC8):
///
/// - each Air side coil's leaving air is its setpoint (1e-9 F), its `operate`
///   at the converged flows gives its load (1e-9 relative) and the block's
///   effectiveness and UA, and `water_dt_f` is |in - out|;
/// - the water mass balance holds at every junction (1e-9 relative);
/// - the heat the sources move equals the heat of the coils (1e-9 relative),
///   and each coil's water side balances `m (h_in - h_out)` against its load.
fn assert_coupled_balances(v: &Value, r: &CalculationResult) {
    let mut coil_loads = 0.0;
    for c in v["components"].as_array().unwrap() {
        if c["type"] != "coil" {
            continue;
        }
        let id = c["id"].as_str().unwrap();
        let (w, load) = match &r.results[id] {
            ObjectResult::AirSideCoil(k) => {
                let p = &c["parameters"];
                let setpoint = p["leaving_air_temp_f"].as_f64().unwrap();
                near_abs(k.air_side.leaving_air_temp_f, setpoint, 1e-9);
                let model = rated(p);
                let cp = water::cp_btu_lb_f(k.water.inlet_temp_f).unwrap();
                let op = model.operate(
                    k.water.mass_flow_lb_hr,
                    k.air_side.air_mass_flow_lb_hr,
                    cp,
                    k.water.inlet_temp_f,
                    k.air_side.entering_air_temp_f,
                );
                near(op.q_btu_hr, k.water.load_btu_hr, 1e-9);
                near(op.effectiveness, k.air_side.effectiveness, 1e-9);
                near(op.ua_btu_hr_f, k.air_side.ua_btu_hr_f, 1e-9);
                near(
                    k.air_side.water_dt_f,
                    (k.water.inlet_temp_f - k.water.outlet_temp_f).abs(),
                    1e-12,
                );
                (&k.water, k.water.load_btu_hr)
            }
            ObjectResult::Coil(k) => (k, k.load_btu_hr),
            other => panic!("{id}: {other:?}"),
        };
        let h = |t: f64| water::enthalpy_btu_lb(t).unwrap();
        near(
            w.mass_flow_lb_hr * (h(w.inlet_temp_f) - h(w.outlet_temp_f)).abs(),
            load,
            1e-9,
        );
        coil_loads += load;
    }
    // Junction mass balance, from the pipes: a pipe enters its junction at
    // the end its direction points to.
    for n in v["nodes"].as_array().unwrap() {
        let id = n["id"].as_str().unwrap();
        let ObjectResult::Junction(j) = &r.results[id] else {
            panic!("{id}")
        };
        let (mut into, mut out) = (0.0, 0.0);
        for p in v["pipes"].as_array().unwrap() {
            let ObjectResult::Pipe(pr) = &r.results[p["id"].as_str().unwrap()] else {
                panic!()
            };
            let (a, b) = (p["a"]["id"] == id, p["b"]["id"] == id);
            let a_to_b = pr.direction == Direction::AToB;
            if (b && a_to_b) || (a && !a_to_b) {
                into += pr.mass_flow_lb_hr;
            }
            if (a && a_to_b) || (b && !a_to_b) {
                out += pr.mass_flow_lb_hr;
            }
        }
        near(into, out, 1e-9);
        near(into, j.mass_flow_lb_hr, 1e-9);
    }
    let sources: f64 = v["components"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["type"] == "chiller" || c["type"] == "boiler")
        .map(|c| source(r, c["id"].as_str().unwrap()).load_btu_hr)
        .sum();
    near(sources, coil_loads, 1e-9);
}

// ---------------------------------------------------------------------------
// AC1: RC-S (V2.1-6)
// ---------------------------------------------------------------------------

#[test]
fn rc_s_matches_the_reference_table() {
    let v = valid("rc-s.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    // Rooms (RC-N and the lab).
    near(room(&r, "R1").mass_flow_lb_hr, 4994.194831, 1e-6);
    near(room(&r, "R2").mass_flow_lb_hr, 2937.761665, 1e-6);
    near(room(&r, "R3").mass_flow_lb_hr, 4624.254473, 1e-6);
    // C1.
    let c1 = coil(&r, "C1");
    near(c1.water.mass_flow_lb_hr, 3334.001759, 1e-6);
    near(c1.water.gpm, 6.658111723, 1e-6);
    near(c1.air_side.effectiveness, 0.6319702602, 1e-6);
    near(c1.air_side.ua_btu_hr_f, 2450.603788, 1e-6);
    near(c1.water.outlet_temp_f, 54.77612021, 1e-6);
    near(c1.water.load_btu_hr, 36000.0, 1e-9);
    near(c1.air_side.air_mass_flow_lb_hr, 7931.956496, 1e-6);
    near(c1.air_side.air_cfm, 1778.29807, 1e-6);
    near(c1.air_side.entering_air_temp_f, 73.88888889, 1e-6);
    // C2.
    let c2 = coil(&r, "C2");
    near(c2.air_side.air_mass_flow_lb_hr, 4624.254473, 1e-6);
    near(c2.water.mass_flow_lb_hr, 1895.448777, 1e-6);
    near(c2.water.gpm, 3.785273864, 1e-6);
    near(c2.air_side.effectiveness, 0.6, 1e-6);
    near(c2.water.outlet_temp_f, 54.53012201, 1e-6);
    near(c2.water.load_btu_hr, 20000.0, 1e-9);
    // The chiller.
    let ch = source(&r, "CH1");
    near(ch.mass_flow_lb_hr, 5229.450536, 1e-6);
    near(ch.inlet_temp_f, 54.6869554, 1e-6);
    near(ch.load_btu_hr, 56000.0, 1e-6);
    near(ch.outlet_temp_f, 44.0, 1e-9);
}

#[test]
fn rc_s_setpoints_and_balances_hold() {
    let v = valid("rc-s.json");
    let r = solved(&v);
    // Every room's return temperature is its setpoint, and every coil's
    // leaving air is its setpoint (1e-9 F).
    for (id, setpoint) in [("R1", 75.0), ("R2", 72.0), ("R3", 74.0)] {
        near_abs(room(&r, id).return_temp_f, setpoint, 1e-9);
    }
    near_abs(coil(&r, "C1").air_side.leaving_air_temp_f, 55.0, 1e-9);
    near_abs(coil(&r, "C2").air_side.leaving_air_temp_f, 56.0, 1e-9);
    // The air leaves each coil at its setpoint in the ducts too.
    for (duct, t) in [("D1", 55.0), ("D7", 56.0)] {
        let ObjectResult::Duct(d) = &r.results[duct] else {
            panic!("{duct}")
        };
        near_abs(d.temp_f, t, 1e-9);
    }
    // Water mass balance at J1 and J2, and chiller load = sum of coil loads.
    let flow = |id: &str| match &r.results[id] {
        ObjectResult::Pipe(p) => p.mass_flow_lb_hr,
        other => panic!("{id}: {other:?}"),
    };
    near(flow("P1"), flow("P2") + flow("P3"), 1e-9);
    near(flow("P4") + flow("P5"), flow("P6"), 1e-9);
    near(
        source(&r, "CH1").load_btu_hr,
        coil(&r, "C1").water.load_btu_hr + coil(&r, "C2").water.load_btu_hr,
        1e-9,
    );
    assert_coupled_balances(&v, &r);
}

#[test]
fn rc_s_gives_the_result_fixture_and_it_validates() {
    let r = solved(&valid("rc-s.json"));
    let got = as_parsed(&r);
    let want = fixture("results", "rc-s.result.json");
    assert!(json_eq(&got, &want), "results/rc-s.result.json differs");
    assert!(result_schema().is_valid(&want));
    // The coils serialise with `kind: coil` and an `air_side` block.
    assert_eq!(want["results"]["C1"]["kind"], "coil");
    assert!(want["results"]["C1"]["air_side"].is_object());
    assert!(want["results"]["CH1"].get("air_side").is_none());
}

/// The result as a fixture file holds it: written as text and read back, so
/// that both sides of a comparison went through the same number parser
/// (serde_json's default float parser is not exactly round-trip).
fn as_parsed(r: &CalculationResult) -> Value {
    serde_json::from_str(&serde_json::to_string(r).unwrap()).unwrap()
}

/// Relative tolerance for numbers on Windows only, the same rule and value as
/// `golden.rs` and `contract_v3.rs` (the Windows C runtime rounds the last
/// bits of `exp` and `powf` differently).
const WINDOWS_TOLERANCE_REL: f64 = 1e-12;

fn numbers_eq(x: f64, y: f64) -> bool {
    if cfg!(windows) {
        (y - x).abs() <= WINDOWS_TOLERANCE_REL * x.abs().max(y.abs()).max(1.0)
    } else {
        x == y
    }
}

/// JSON equality that treats `100` and `100.0` as the same number.
fn json_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(p), Some(q)) => numbers_eq(p, q),
            _ => x == y,
        },
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| json_eq(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .all(|(k, v)| y.get(k).is_some_and(|w| json_eq(v, w)))
        }
        _ => a == b,
    }
}

#[test]
fn the_order_of_the_records_changes_no_number() {
    let v = valid("rc-s.json");
    let want = as_parsed(&solved(&v));
    for how in 0..3 {
        let mut w = v.clone();
        for key in [
            "components",
            "nodes",
            "pipes",
            "rooms",
            "duct_nodes",
            "ducts",
        ] {
            let a = w[key].as_array_mut().unwrap();
            let one = 1.min(a.len());
            match how {
                0 => a.reverse(),
                1 => a.rotate_left(one),
                _ => a.rotate_right(one),
            }
        }
        let got = as_parsed(&solved(&w));
        assert!(json_eq(&got, &want), "order {how}");
    }
}

// ---------------------------------------------------------------------------
// AC2 and AC3: RC-K, RC-K-max (the maximum water flow, 57.5)
// ---------------------------------------------------------------------------

const RC_K_CAPACITY: &str = "Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) \
    it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the \
    supply water temperature, increase the nominal capacity or the maximum water flow, or lower \
    the setpoint.";

/// Coil C at its nominal water flow, lb/hr (RC-C, `airside_ref.out.txt`).
const COIL_C_NOMINAL_LB_HR: f64 = 4859.599123;

#[test]
fn rc_k_capacity_exceeded_names_the_limit_and_the_best_the_coil_can_do() {
    let errors = errors_of(&engine_invalid("rc-k-capacity-exceeded.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::CoilCapacityExceeded,
        "C1",
        Some("parameters.leaving_air_temp_f"),
        &[],
        RC_K_CAPACITY,
    );
    assert_eq!(errors[0].code.severity(), Severity::Error);
    // The limit is the default 2 x nominal: the coil has no `max_water_gpm`.
    assert!(
        valid("rc-k-110.json")["components"][1]["parameters"]
            .get("max_water_gpm")
            .is_none()
    );
}

#[test]
fn rc_k_at_110_f_solves_with_the_reference_ratio() {
    let v = valid("rc-k-110.json");
    let r = solved(&v);
    let c = coil(&r, "C1");
    near(c.water.mass_flow_lb_hr, 7218.052805, 1e-6);
    near(
        c.water.mass_flow_lb_hr / COIL_C_NOMINAL_LB_HR,
        1.485318567,
        1e-6,
    );
    near(c.water.gpm, 14.80061423, 1e-6);
    near(c.air_side.effectiveness, 0.4285714286, 1e-6);
    near(c.air_side.ua_btu_hr_f, 1284.445959, 1e-6);
    near(c.water.outlet_temp_f, 156.7089011, 1e-6);
    near(c.water.load_btu_hr, 96000.0, 1e-9);
    near(c.air_side.air_mass_flow_lb_hr, 8878.568588, 1e-6);
    assert_coupled_balances(&v, &r);
}

#[test]
fn rc_k_max_at_14_5_gpm_is_capacity_exceeded_set_on_the_coil() {
    let errors = errors_of(&engine_invalid("rc-k-max-14-5.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    let e = &errors[0];
    assert_eq!(e.code, IssueCode::CoilCapacityExceeded);
    assert_eq!(e.object_id.as_deref(), Some("C1"));
    assert_eq!(e.field.as_deref(), Some("parameters.leaving_air_temp_f"));
    assert!(
        e.message
            .starts_with("Coil C1: even at its maximum water flow of 14.50 GPM (set on the coil) "),
        "{}",
        e.message
    );
    // The leaving air it quotes is `operate` at the maximum flow, to the
    // printed decimal, and is below the 110 F setpoint.
    let v = engine_invalid("rc-k-max-14-5.json");
    let coil_c = rated(&v["components"][1]["parameters"]);
    let max_lb_hr = coil_c.max_water_lb_hr();
    near(max_lb_hr / COIL_C_NOMINAL_LB_HR, 1.45, 1e-6);
    let cp_a = air::cp_btu_lb_f(65.0).unwrap();
    let m_a = 8878.568588;
    let cp_w = water::cp_btu_lb_f(170.0).unwrap();
    let q = coil_c.operate(max_lb_hr, m_a, cp_w, 170.0, 65.0).q_btu_hr;
    let t_best = 65.0 + q / (m_a * cp_a);
    assert!(t_best < 110.0, "{t_best}");
    assert!(
        e.message.contains(&format!(
            "it can only heat the air to {t_best:.1} F, short of its 110.0 F"
        )),
        "{} (expected {t_best:.1})",
        e.message
    );
}

#[test]
fn rc_k_max_at_15_gpm_solves_with_the_same_ratio() {
    let r = solved(&valid("rc-k-max-15.json"));
    let c = coil(&r, "C1");
    near(
        c.water.mass_flow_lb_hr / COIL_C_NOMINAL_LB_HR,
        1.485318567,
        1e-6,
    );
    near(c.water.gpm, 14.80061423, 1e-6);
}

#[test]
fn rc_k_max_at_20_gpm_is_bit_identical_to_the_field_being_absent() {
    let absent = valid("rc-k-110.json");
    let mut twenty = absent.clone();
    set(&mut twenty, "C1", &["max_water_gpm"], json!(20));
    let (a, b) = (solved(&absent), solved(&twenty));
    assert_eq!(
        serde_json::to_string(&a).unwrap(),
        serde_json::to_string(&b).unwrap()
    );
    // And the capacity-exceeded message of the default limit equals the one
    // of an explicit 20 GPM, but for where the limit came from.
    let mut hot = engine_invalid("rc-k-capacity-exceeded.json");
    set(&mut hot, "C1", &["max_water_gpm"], json!(20));
    let errors = errors_of(&hot);
    assert_eq!(
        errors[0].message,
        RC_K_CAPACITY.replace("(2 × nominal)", "(set on the coil)")
    );
}

#[test]
fn rc_k_max_below_nominal_is_an_input_error_and_the_nominal_flow_is_accepted() {
    let errors = errors_of(&engine_invalid("rc-k-max-9-99.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::InvalidParameter,
        "C1",
        Some("parameters.max_water_gpm"),
        &[],
        "Coil C1: its maximum water flow of 9.99 GPM is below its nominal water flow of 10.00 \
         GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal.",
    );
    // Equal to the nominal flow is allowed: the 110 F case then needs 1.485x
    // the nominal flow and reports the capacity limit instead.
    let mut ten = engine_invalid("rc-k-max-9-99.json");
    set(&mut ten, "C1", &["max_water_gpm"], json!(10));
    let errors = errors_of(&ten);
    assert_eq!(errors[0].code, IssueCode::CoilCapacityExceeded);
    assert!(errors[0].message.contains("10.00 GPM (set on the coil)"));
    // At a setpoint the nominal flow can reach, 10 GPM solves.
    let mut easy = valid("rc-k-110.json");
    set(&mut easy, "C1", &["max_water_gpm"], json!(10));
    set(&mut easy, "C1", &["leaving_air_temp_f"], json!(100));
    solved(&easy);
}

// ---------------------------------------------------------------------------
// AC4: the other errors
// ---------------------------------------------------------------------------

#[test]
fn a_chiller_too_warm_for_the_setpoint_is_coil_water_temp_unusable() {
    let errors = errors_of(&engine_invalid("coil-water-temp-unusable.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::CoilWaterTempUnusable,
        "C1",
        None,
        &["CH1"],
        "Coil C1: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving \
         air temperature. Lower the chilled water temperature or raise the leaving air \
         temperature.",
    );
}

#[test]
fn a_boiler_too_cool_for_the_setpoint_is_coil_water_temp_unusable_for_heating() {
    let mut v = valid("rc-k-110.json");
    set(&mut v, "B1", &["supply_temp_f"], json!(105));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::CoilWaterTempUnusable,
        "C1",
        None,
        &["B1"],
        "Coil C1: its entering water is 105.0 F, which cannot heat the air to its 110.0 F \
         leaving air temperature. Raise the hot water temperature or lower the leaving air \
         temperature.",
    );
}

const IN_SERIES: &str = "it is in series with Air side coil {} on the water side. Air side \
    coils in series are not supported yet; put them in parallel.";

#[test]
fn two_air_side_coils_in_series_give_the_error_on_both_and_no_iteration_runs() {
    let v = engine_invalid("airside-coils-in-series.json");
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::AirsideCoilsInSeries,
        "C1",
        None,
        &["C2"],
        &format!("Coil C1: {}", IN_SERIES.replace("{}", "C2")),
    );
    assert_issue(
        &errors[1],
        IssueCode::AirsideCoilsInSeries,
        "C2",
        None,
        &["C1"],
        &format!("Coil C2: {}", IN_SERIES.replace("{}", "C1")),
    );
    // A structural error: it is the answer even when the iteration limit
    // would stop every solve, and it comes with the other structural errors.
    let d = parse_drawing(&v.to_string()).unwrap();
    let r = system::calculate_with_max_iter(&d, 0);
    assert_eq!(r.errors, errors);
    let mut both = v.clone();
    both["rooms"][0]["parameters"]["setpoint_f"] = json!(400);
    let codes: Vec<IssueCode> = errors_of(&both).iter().map(|e| e.code).collect();
    assert!(
        codes.contains(&IssueCode::AirsideCoilsInSeries),
        "{codes:?}"
    );
    assert!(codes.contains(&IssueCode::InvalidParameter), "{codes:?}");
}

#[test]
fn three_air_side_coils_in_series_name_the_two_others() {
    let mut v = engine_invalid("airside-coils-in-series.json");
    // C1 -> C2 -> C3 -> chiller: add a third coil C3 (RC-S's C2 again).
    let c3 = {
        let mut c = v["components"][2].clone();
        c["id"] = json!("C3");
        c
    };
    v["components"].as_array_mut().unwrap().push(c3);
    v["pipes"] = json!([
        pipe("P1", "CH1", "out", "C1", "in"),
        pipe("P2", "C1", "out", "C2", "in"),
        pipe("P3", "C2", "out", "C3", "in"),
        pipe("P4", "C3", "out", "CH1", "in"),
    ]);
    let errors = errors_of(&v);
    let c2 = errors
        .iter()
        .find(|e| e.object_id.as_deref() == Some("C2"))
        .unwrap();
    assert_eq!(c2.code, IssueCode::AirsideCoilsInSeries);
    assert_eq!(c2.related_ids, ["C1", "C3"]);
    assert!(
        c2.message
            .contains("in series with Air side coils C1 and C3 on the water side"),
        "{}",
        c2.message
    );
}

fn pipe(id: &str, a: &str, a_port: &str, b: &str, b_port: &str) -> Value {
    let end = |id: &str, port: &str| {
        if port.is_empty() {
            json!({ "id": id })
        } else {
            json!({ "id": id, "port": port })
        }
    };
    json!({
        "id": id,
        "a": end(a, a_port),
        "b": end(b, b_port),
        "route": [{ "x": 0, "y": 0 }, { "x": 2, "y": 0 }]
    })
}

fn direct_coil(id: &str, load: f64, dt: f64) -> Value {
    json!({
        "id": id, "type": "coil", "position": { "x": 30, "y": 20 },
        "airside": { "position": { "x": 30, "y": 20 } },
        "parameters": { "coil_type": "direct_load", "load_btu_hr": load, "dt_f": dt,
                        "mode": "cooling" }
    })
}

#[test]
fn a_direct_load_and_an_air_side_coil_in_series_is_the_v1_flow_conflict() {
    let mut v = valid("rc-r1.json");
    v["components"]
        .as_array_mut()
        .unwrap()
        .push(direct_coil("C3", 10000.0, 20.0));
    v["pipes"] = json!([
        pipe("P1", "CH1", "out", "C3", "in"),
        pipe("P2", "C3", "out", "C1", "in"),
        pipe("P3", "C1", "out", "CH1", "in"),
    ]);
    let errors = errors_of(&v);
    assert!(!errors.is_empty());
    for e in &errors {
        assert_eq!(e.code, IssueCode::FlowConflict, "{e:?}");
        assert!(matches!(e.object_id.as_deref(), Some("C1" | "C3")), "{e:?}");
    }
}

/// RC-S with a bypass: C1 takes the water that leaves C2 together with water
/// from the supply header, so the water entering C1 depends on the flows (a
/// mixing loop through Air side coils, 58.3).
fn mixing_loop() -> Value {
    let mut v = valid("rc-s.json");
    v["nodes"] = json!([
        { "id": "J1", "position": { "x": 12, "y": 8 } },
        { "id": "J2", "position": { "x": 28, "y": 8 } },
    ]);
    v["pipes"] = json!([
        pipe("P1", "CH1", "out", "J1", ""),
        pipe("P2", "J1", "", "C2", "in"),
        pipe("P3", "J1", "", "J2", ""),
        pipe("P4", "C2", "out", "J2", ""),
        pipe("P5", "J2", "", "C1", "in"),
        pipe("P6", "C1", "out", "CH1", "in"),
    ]);
    v
}

#[test]
fn a_mixing_loop_through_air_side_coils_solves_and_balances() {
    // The loop settles slowly (the water entering C1 depends on how much
    // water C1 takes), so it needs more than the 50 passes of a calculation.
    let v = mixing_loop();
    let d = parse_drawing(&v.to_string()).unwrap();
    let r = system::calculate_with_max_iter(&d, 200);
    assert_eq!((r.status, r.version), (Status::Ok, 3), "{:#?}", r.errors);
    assert_coupled_balances(&v, &r);
    // C1 is fed by mixed water, warmer than the chiller's 44 F, and C2 by the
    // chiller's. The same drawing gives the same numbers at 100 and 200 passes.
    near(coil(&r, "C1").water.inlet_temp_f, 47.69590115627551, 1e-9);
    near_abs(coil(&r, "C2").water.inlet_temp_f, 44.0, 1e-9);
    let at_100 = system::calculate_with_max_iter(&d, 100);
    assert_eq!(at_100.status, Status::Ok);
    near(
        coil(&at_100, "C1").water.mass_flow_lb_hr,
        coil(&r, "C1").water.mass_flow_lb_hr,
        1e-9,
    );
    // At the 50 passes of `calculate`, it has not settled: the coil is named.
    let at_50 = run(&v);
    assert_eq!(at_50.status, Status::Invalid);
    assert_eq!(at_50.errors[0].code, IssueCode::NotConverged);
    assert_eq!(at_50.errors[0].object_id.as_deref(), Some("C1"));
}

#[test]
fn not_converged_with_air_side_coils_names_the_coil_with_the_largest_change() {
    let v = mixing_loop();
    let d = parse_drawing(&v.to_string()).unwrap();
    let r = system::calculate_with_max_iter(&d, 1);
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert_eq!(r.errors.len(), 1, "{:#?}", r.errors);
    let e = &r.errors[0];
    assert_eq!(e.code, IssueCode::NotConverged);
    let id = e.object_id.as_deref().expect("an Air side coil");
    assert!(id == "C1" || id == "C2", "{id}");
    assert_eq!(
        e.message,
        format!(
            "Coil {id}: its water flow did not settle after 1 iterations. Check for loops where \
             mixed water feeds back into Air side coils, and simplify the arrangement."
        )
    );
    assert!(
        e.related_ids.iter().all(|o| o != id),
        "the others, not the coil itself: {:?}",
        e.related_ids
    );
}

#[test]
fn every_field_rule_of_an_air_side_coil_is_an_invalid_parameter_on_its_field() {
    let cases: Vec<(&[&str], Value, &str)> = vec![
        (
            &["leaving_air_temp_f"],
            json!(400),
            "parameters.leaving_air_temp_f",
        ),
        (
            &["leaving_air_temp_f"],
            json!(-120),
            "parameters.leaving_air_temp_f",
        ),
        (
            &["nominal", "capacity_btu_hr"],
            json!(0),
            "parameters.nominal.capacity_btu_hr",
        ),
        (
            &["nominal", "capacity_btu_hr"],
            json!(-5),
            "parameters.nominal.capacity_btu_hr",
        ),
        (
            &["nominal", "water_gpm"],
            json!(0),
            "parameters.nominal.water_gpm",
        ),
        (
            &["nominal", "air_cfm"],
            json!(0),
            "parameters.nominal.air_cfm",
        ),
        (
            &["nominal", "entering_water_temp_f"],
            json!(251),
            "parameters.nominal.entering_water_temp_f",
        ),
        (
            &["nominal", "entering_water_temp_f"],
            json!(31),
            "parameters.nominal.entering_water_temp_f",
        ),
        (
            &["nominal", "entering_air_temp_f"],
            json!(303),
            "parameters.nominal.entering_air_temp_f",
        ),
        (&["r_nominal"], json!(0), "parameters.r_nominal"),
        (&["r_nominal"], json!(1.5), "parameters.r_nominal"),
        (&["n_w"], json!(0), "parameters.n_w"),
        (&["n_w"], json!(1.2), "parameters.n_w"),
        (&["n_a"], json!(0), "parameters.n_a"),
        (&["n_a"], json!(1.2), "parameters.n_a"),
        (&["max_water_gpm"], json!(0), "parameters.max_water_gpm"),
        (&["max_water_gpm"], json!(-3), "parameters.max_water_gpm"),
        // The cross-field rules.
        (&["max_water_gpm"], json!(11), "parameters.max_water_gpm"),
        (
            &["nominal", "entering_water_temp_f"],
            json!(80),
            "parameters.nominal",
        ),
    ];
    for (path, value, field) in cases {
        // RC-S's C1: cooling, 44 F water, 78 F air, 12 GPM nominal.
        let mut v = valid("rc-s.json");
        set(&mut v, "C1", path, value.clone());
        let errors = errors_of(&v);
        assert!(
            errors.iter().any(|e| e.code == IssueCode::InvalidParameter
                && e.object_id.as_deref() == Some("C1")
                && e.field.as_deref() == Some(field)),
            "{path:?} = {value}: {errors:#?}"
        );
    }
    // Heating needs the nominal water warmer than the nominal air.
    let mut v = valid("rc-k-110.json");
    set(
        &mut v,
        "C1",
        &["nominal", "entering_water_temp_f"],
        json!(50),
    );
    let errors = errors_of(&v);
    assert!(
        errors
            .iter()
            .any(|e| e.field.as_deref() == Some("parameters.nominal"))
    );
}

#[test]
fn a_nominal_capacity_the_configuration_cannot_give_is_rc_b() {
    // RC-B: coil C as parallel flow at 200,000 BTU/hr.
    let mut v = valid("rc-k-110.json");
    set(&mut v, "C1", &["configuration"], json!("parallel_flow"));
    set(&mut v, "C1", &["nominal", "capacity_btu_hr"], json!(200000));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::InvalidParameter,
        "C1",
        Some("parameters.nominal.capacity_btu_hr"),
        &[],
        "Coil C1: its nominal capacity of 200,000 BTU/hr is more than a parallel flow coil can \
         give at its nominal flows, at most 181,910 BTU/hr. Lower the nominal capacity, raise \
         the nominal flows, or change the configuration.",
    );
}

#[test]
fn a_coil_setpoint_on_the_wrong_side_of_the_entering_air_is_setpoint_wrong_side() {
    // A heating coil whose setpoint (55 F) is below the 75 F return air, on
    // a cooling room: the room is fine, the coil is on the wrong side.
    let mut v = valid("rc-r1.json");
    set(&mut v, "C1", &["mode"], json!("heating"));
    set(
        &mut v,
        "C1",
        &["nominal", "entering_water_temp_f"],
        json!(180),
    );
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::SetpointWrongSide,
        "C1",
        Some("parameters.leaving_air_temp_f"),
        &[],
        "Coil C1: it is set to heating with a leaving air temperature of 55.0 F, but the air \
         entering it is already 75.0 F. Raise the leaving air temperature above the entering \
         air temperature, or set the coil to cooling.",
    );
}

// ---------------------------------------------------------------------------
// AC5: the shape of a result
// ---------------------------------------------------------------------------

#[test]
fn an_air_side_coil_has_the_v2_fields_and_an_air_side_block_and_a_direct_coil_has_none() {
    let mut v = valid("rc-s.json");
    v["components"]
        .as_array_mut()
        .unwrap()
        .push(direct_coil("C3", 10000.0, 10.0));
    let pipes = v["pipes"].as_array_mut().unwrap();
    pipes.push(pipe("P7", "J1", "", "C3", "in"));
    pipes.push(pipe("P8", "C3", "out", "J2", ""));
    let r = solved(&v);
    let json = serde_json::to_value(&r).unwrap();
    assert!(result_schema().is_valid(&json), "{json}");
    for id in ["C1", "C2"] {
        let c = &json["results"][id];
        assert_eq!(c["kind"], "coil");
        for key in [
            "mass_flow_lb_hr",
            "gpm",
            "inlet_temp_f",
            "outlet_temp_f",
            "load_btu_hr",
        ] {
            assert!(c[key].is_number(), "{id}.{key}");
        }
        let a = &c["air_side"];
        for key in [
            "air_mass_flow_lb_hr",
            "air_cfm",
            "entering_air_temp_f",
            "leaving_air_temp_f",
            "water_dt_f",
            "effectiveness",
            "ua_btu_hr_f",
        ] {
            assert!(a[key].is_number(), "{id}.air_side.{key}");
        }
    }
    assert_eq!(json["results"]["C3"]["kind"], "coil");
    assert!(json["results"]["C3"].get("air_side").is_none());
    assert!(matches!(r.results["C3"], ObjectResult::Coil(_)));
    near(source(&r, "C3").load_btu_hr, 10000.0, 1e-9);
    // The air_cfm is at the entering air temperature, as the water GPM is at
    // the water inlet.
    let c1 = coil(&r, "C1");
    let rho = air::density_lb_ft3(c1.air_side.entering_air_temp_f).unwrap();
    near(
        c1.air_side.air_cfm,
        c1.air_side.air_mass_flow_lb_hr / rho / 60.0,
        1e-12,
    );
    let rho_w = water::density_lb_ft3(c1.water.inlet_temp_f).unwrap();
    near(
        c1.water.gpm,
        c1.water.mass_flow_lb_hr / rho_w * 7.480519480519 / 60.0,
        1e-9,
    );
    assert_coupled_balances(&v, &r);
}

#[test]
fn a_water_only_v3_drawing_is_unchanged() {
    let w = valid("water-only.json");
    let r = solved(&w);
    for o in r.results.values() {
        assert!(!matches!(o, ObjectResult::AirSideCoil(_)));
    }
    let expected = fixture("results", "water-only.result.json");
    assert!(json_eq(&as_parsed(&r), &expected));
}

// ---------------------------------------------------------------------------
// AC8: rooms in series, end to end (67, V2.1-10)
// ---------------------------------------------------------------------------

#[test]
fn the_series_fixtures_calculate_ok_with_the_67_6_room_values() {
    // RC-V1: a matching Calculated + User pair.
    let v = valid("rc-v1-series-pair.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    let m = 5875.523331;
    near(room(&r, "R1").mass_flow_lb_hr, m, 1e-6);
    near(room(&r, "R2").mass_flow_lb_hr, m, 1e-6);
    near(room(&r, "R1").cfm, 1270.62467, 1e-6);
    near(room(&r, "R2").cfm, 1312.594514, 1e-6);
    near(room(&r, "R2").return_temp_f, 74.83333333, 1e-6);
    near(coil(&r, "C1").water.load_btu_hr, 28000.0, 1e-6);
    near(
        coil(&r, "C1").air_side.entering_air_temp_f,
        74.83333333,
        1e-6,
    );
    assert_coupled_balances(&v, &r);

    // RC-V4: R2's airflow misses its setpoint; the warning is in the envelope.
    let v = valid("rc-v4-setpoint-miss.json");
    let r = solved(&v);
    near(room(&r, "R2").return_temp_f, 76.32083333, 1e-6);
    near(coil(&r, "C1").water.load_btu_hr, 30100.0, 1e-6);
    assert_eq!(r.warnings.len(), 1, "{:?}", r.warnings);
    assert_issue(
        &r.warnings[0],
        IssueCode::RoomSetpointMissed,
        "R2",
        Some("parameters.airflow_cfm"),
        &[],
        "Room R2: with its airflow of 1313.0 CFM it reaches 76.3 F, not its 75.0 F setpoint. \
         To reach the setpoint, raise its airflow or lower the supply air temperature.",
    );
    assert_coupled_balances(&v, &r);

    // RC-V5: a User airflow room in a parallel branch.
    let v = valid("rc-v5-parallel-user.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    near(room(&r, "R1").mass_flow_lb_hr, 4994.194831, 1e-6);
    near(room(&r, "R2").mass_flow_lb_hr, 3005.679218, 1e-6);
    near(room(&r, "R2").cfm, 650.0, 1e-9);
    near(room(&r, "R2").return_temp_f, 71.61586107, 1e-6);
    let c = coil(&r, "C1");
    near(c.air_side.air_mass_flow_lb_hr, 7999.874049, 1e-6);
    near(c.air_side.entering_air_temp_f, 73.72852548, 1e-6);
    near(c.water.load_btu_hr, 36000.0, 1e-6);
    near(c.air_side.air_cfm, 1792.985735, 1e-6);
    assert_coupled_balances(&v, &r);

    // RC-V8: two Calculated rooms that match at their real inlets.
    let v = valid("rc-v8-series-calculated-match.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty());
    near(room(&r, "R1").mass_flow_lb_hr, 4161.829026, 1e-6);
    near(room(&r, "R2").mass_flow_lb_hr, 4161.829026, 1e-6);
    near_abs(room(&r, "R1").return_temp_f, 72.0, 1e-9);
    near_abs(room(&r, "R2").return_temp_f, 75.0, 1e-9);
    near(coil(&r, "C1").water.load_btu_hr, 20000.0, 1e-6);
    assert_coupled_balances(&v, &r);

    // RC-V9: a Transfer room after the governor.
    let v = valid("rc-v9-series-transfer.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    near(room(&r, "R2").mass_flow_lb_hr, 5875.523331, 1e-6);
    near(room(&r, "R2").cfm, 1312.594514, 1e-6);
    near(room(&r, "R2").return_temp_f, 74.83333333, 1e-6);
    near(coil(&r, "C1").water.load_btu_hr, 28000.0, 1e-6);
    assert_coupled_balances(&v, &r);

    // RC-V10: a Transfer room before a Calculated governor (lead-in).
    let v = valid("rc-v10-transfer-lead-in.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    near(room(&r, "R1").mass_flow_lb_hr, 5826.560636, 1e-6);
    near(room(&r, "R1").cfm, 1260.036131, 1e-6);
    near(room(&r, "R1").return_temp_f, 72.14285714, 1e-6);
    near(room(&r, "R2").supply_temp_f, 72.14285714, 1e-6);
    near(room(&r, "R2").cfm, 1302.005975, 1e-6);
    near_abs(room(&r, "R2").return_temp_f, 75.0, 1e-9);
    near(coil(&r, "C1").water.load_btu_hr, 28000.0, 1e-6);
    assert_coupled_balances(&v, &r);

    // RC-V13: a Transfer room on the common return.
    let v = valid("rc-v13-transfer-return-main.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    near(room(&r, "R1").mass_flow_lb_hr, 4994.194831, 1e-6);
    near(room(&r, "R2").mass_flow_lb_hr, 2937.761665, 1e-6);
    near(room(&r, "R3").mass_flow_lb_hr, 7931.956496, 1e-6);
    near(room(&r, "R3").cfm, 1778.29807, 1e-6);
    near(room(&r, "R3").return_temp_f, 77.03703704, 1e-6);
    let c = coil(&r, "C1");
    near(c.air_side.entering_air_temp_f, 77.03703704, 1e-6);
    near(c.water.load_btu_hr, 42000.0, 1e-6);
    near(c.air_side.air_cfm, 1788.790531, 1e-6);
    assert_coupled_balances(&v, &r);

    // RC-V16: a Transfer branch the junction balance sets (forward, ok).
    let v = valid("rc-v16-transfer-branch-forward.json");
    let r = solved(&v);
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    near(room(&r, "R2").mass_flow_lb_hr, 3329.463221, 1e-6);
    near(room(&r, "R3").mass_flow_lb_hr, 1664.73161, 1e-6);
    near(room(&r, "R3").return_temp_f, 67.5, 1e-6);
    near(coil(&r, "C1").water.load_btu_hr, 29000.0, 1e-6);
    assert_coupled_balances(&v, &r);

    // RC-V20 (T17): equal room loads, one warning on R3.
    let v = valid("rc-v20-equal-room-loads.json");
    let r = solved(&v);
    near(room(&r, "R1").mass_flow_lb_hr, 4994.194831, 1e-6);
    near(room(&r, "R2").mass_flow_lb_hr, 2497.097416, 1e-6);
    near(room(&r, "R2").return_temp_f, 85.0, 1e-6);
    near(room(&r, "R3").mass_flow_lb_hr, 2497.097416, 1e-6);
    near(room(&r, "R3").cfm, 550.5079457, 1e-6);
    near(room(&r, "R3").return_temp_f, 66.66666667, 1e-6);
    let c = coil(&r, "C1");
    near(c.air_side.entering_air_temp_f, 75.83333333, 1e-6);
    near(c.water.load_btu_hr, 25000.0, 1e-6);
    near(c.air_side.air_cfm, 1123.749557, 1e-6);
    assert_eq!(r.warnings.len(), 1, "{:#?}", r.warnings);
    assert_eq!(r.warnings[0].code, IssueCode::RoomSetpointMissed);
    assert_eq!(r.warnings[0].object_id.as_deref(), Some("R3"));
    assert_eq!(
        r.warnings[0].field.as_deref(),
        Some("parameters.airflow_mode")
    );
    assert_coupled_balances(&v, &r);
}

type Expected = (IssueCode, &'static str, &'static str, Vec<&'static str>);

#[test]
fn the_series_engine_invalid_fixtures_give_exactly_their_errors_through_calculate_json() {
    let cases: Vec<(&str, Vec<Expected>)> = vec![
        (
            "rc-v2-series-calculated-mismatch.json",
            vec![
                (
                    IssueCode::FlowConflict,
                    "R1",
                    "parameters.airflow_mode",
                    vec!["R2"],
                ),
                (
                    IssueCode::FlowConflict,
                    "R2",
                    "parameters.airflow_mode",
                    vec!["R1"],
                ),
            ],
        ),
        (
            "rc-v3-series-user-mismatch.json",
            vec![
                (
                    IssueCode::FlowConflict,
                    "R1",
                    "parameters.airflow_mode",
                    vec!["R2"],
                ),
                (
                    IssueCode::FlowConflict,
                    "R2",
                    "parameters.airflow_cfm",
                    vec!["R1"],
                ),
            ],
        ),
        (
            "rc-v11-transfer-lead-in-wrong-side.json",
            vec![(
                IssueCode::SetpointWrongSide,
                "R2",
                "parameters.setpoint_f",
                vec!["R1"],
            )],
        ),
        (
            "rc-v12-all-transfer-ring.json",
            vec![
                (
                    IssueCode::FlowUndetermined,
                    "R1",
                    "parameters.airflow_mode",
                    vec!["D1", "D2", "D3"],
                ),
                (
                    IssueCode::FlowUndetermined,
                    "R2",
                    "parameters.airflow_mode",
                    vec!["D1", "D2", "D3"],
                ),
            ],
        ),
        (
            "rc-v14-transfer-branch.json",
            vec![(
                IssueCode::FlowUndetermined,
                "R2",
                "parameters.airflow_mode",
                vec!["D3", "D5"],
            )],
        ),
    ];
    for (name, expect) in cases {
        let v = engine_invalid(name);
        let errors = errors_of(&v);
        let got: Vec<Expected> = errors
            .iter()
            .map(|e| {
                (
                    e.code,
                    e.object_id.as_deref().unwrap().to_owned().leak() as &str,
                    e.field.as_deref().unwrap().to_owned().leak() as &str,
                    e.related_ids
                        .iter()
                        .map(|s| s.clone().leak() as &str)
                        .collect(),
                )
            })
            .collect();
        assert_eq!(got, expect, "{name}");
        // The very same list the air solve alone gives (the messages are
        // pinned by `series_rooms.rs`), and no warning next to errors.
        let d = parse_drawing(&v.to_string()).unwrap();
        assert_eq!(system::solve_air(&d).unwrap_err(), errors, "{name}");
        assert!(run(&v).warnings.is_empty(), "{name}");
    }
}

#[test]
fn the_envelope_warnings_are_the_air_warnings_then_the_water_warnings() {
    // A heating room on User airflow that misses its setpoint (an air
    // warning), fed by a coil on a chiller: the water side adds
    // `mode_conflict` (heating, no boiler) and `source_load_reversed` (the
    // chiller's return is cooler than its supply).
    let mut v = valid("rc-r2.json");
    v["components"][0]["type"] = json!("chiller");
    v["rooms"][0]["parameters"]["airflow_mode"] = json!("user");
    v["rooms"][0]["parameters"]["airflow_cfm"] = json!(1000);
    let r = solved(&v);
    let codes: Vec<IssueCode> = r.warnings.iter().map(|w| w.code).collect();
    assert_eq!(
        codes,
        [
            IssueCode::RoomSetpointMissed,
            IssueCode::SourceLoadReversed,
            IssueCode::ModeConflict
        ],
        "{:#?}",
        r.warnings
    );
    assert_eq!(r.warnings[0].object_id.as_deref(), Some("R1"));
    assert_eq!(r.warnings[2].object_id.as_deref(), Some("C1"));
    assert_eq!(r.warnings[2].field.as_deref(), Some("parameters.mode"));
}

#[test]
fn the_result_fixtures_of_the_series_cases_match_the_engine_and_validate() {
    for (fixture_name, result_name) in [
        ("rc-v1-series-pair.json", "rc-v1-series-pair.result.json"),
        (
            "rc-v4-setpoint-miss.json",
            "rc-v4-setpoint-miss.result.json",
        ),
        (
            "rc-v9-series-transfer.json",
            "rc-v9-series-transfer.result.json",
        ),
    ] {
        let r = solved(&valid(fixture_name));
        let want = fixture("results", result_name);
        assert!(result_schema().is_valid(&want), "{result_name}");
        assert!(
            json_eq(&as_parsed(&r), &want),
            "{result_name} differs from the engine"
        );
        assert_eq!(want["version"], 3);
        assert_eq!(want["status"], "ok");
    }
    // RC-V4's warning is in its result fixture.
    let want = fixture("results", "rc-v4-setpoint-miss.result.json");
    assert_eq!(want["warnings"][0]["code"], "room_setpoint_missed");
}

// ---------------------------------------------------------------------------
// R19.4: the coupling adds no case by kind (audit, as source-text tests)
// ---------------------------------------------------------------------------

fn src(file: &str) -> String {
    read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join(file))
}

/// The code lines of a source file: comments left out.
fn code_of(file: &str) -> String {
    src(file)
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn the_loop_code_does_not_name_the_rated_coil() {
    // Stage 3, the flow and thermal solves and the stage-4 loop treat a rated
    // coil through its roles (`is_load`, `series_rule`, `heat_load_btu_hr`),
    // never by name. Comments may mention it; code may not.
    for file in ["orient.rs", "flow.rs", "validate.rs", "thermal.rs"] {
        let code = code_of(file);
        assert!(!code.contains("RatedCoil"), "{file} names the rated coil");
        assert!(!code.contains("RatedLoad"), "{file} names the rated load");
    }
}

#[test]
fn the_rated_flow_rule_lives_once_in_the_flow_rule_and_stage_3_uses_the_seed_function() {
    // `water_flow_for` is called in exactly one place of the engine, the
    // rated rule that `required_flow` (and so the seed step, the iteration
    // and stage 3) all go through.
    let mut calls = 0;
    for file in [
        "air.rs",
        "drawing.rs",
        "flow.rs",
        "graph.rs",
        "lib.rs",
        "net.rs",
        "orient.rs",
        "solve.rs",
        "system.rs",
        "thermal.rs",
        "validate.rs",
    ] {
        calls += code_of(file).matches(".water_flow_for(").count();
    }
    assert_eq!(calls, 1);
    assert!(code_of("solve.rs").contains(".water_flow_for("));
    // Stage 3 gets its proxy from the seed-flow function, as T17 made it.
    let orient = src("orient.rs");
    assert!(orient.contains("solve::seed_flow("));
    // T7 adds no proxy formula: no per-kind constant or kind match in
    // `proxy_flows`.
    let proxy = &orient[orient.find("fn proxy_flows").unwrap()..];
    let proxy = &proxy[..proxy.find("fn flow_order").unwrap()];
    assert!(!proxy.contains("ComponentData::"));
    assert!(!proxy.contains("RatedCoil") && !proxy.contains("RatedLoad"));
    assert!(!proxy.contains("CoilMode") && !proxy.contains("Airflow"));
}

#[test]
fn the_water_solve_of_a_drawing_runs_through_the_shared_network_loop() {
    // The coupled water stage is `solve_network`, the loop the air network
    // runs through, with `solve::build` for the water results; there is no
    // second copy of the iteration, the flow solve or the thermal solve.
    let system = code_of("system.rs");
    assert!(system.contains("solve_network(&topo, max_iter)"));
    assert!(system.contains("solve::build("));
    assert_eq!(system.matches("flow::solve_flows(").count(), 0);
    assert_eq!(system.matches("thermal::solve_thermal(").count(), 0);
    // And the rated table is the single new input of the network.
    assert!(src("net.rs").contains("pub rated: Vec<RatedLoad>"));
}

#[test]
fn the_interim_error_is_gone() {
    for file in ["drawing.rs", "system.rs", "lib.rs"] {
        let text = src(file);
        assert!(!text.contains("not available in this build yet"), "{file}");
        assert!(!text.contains("interim_coil_issues"), "{file}");
    }
}

#[test]
fn the_rule_finds_the_flow_that_gives_the_load() {
    let v = valid("rc-s.json");
    let d = parse_drawing(&v.to_string()).unwrap();
    let air_side = d
        .components
        .iter()
        .filter(
            |c| matches!(c, Component::Coil(k) if matches!(k.parameters, CoilParams::AirSide(_))),
        )
        .count();
    assert_eq!(air_side, 2);
    // `operate` agrees with `water_flow_for`: the flow the rule finds gives
    // the load it was asked for.
    let coil = rated(&v["components"][1]["parameters"]);
    let cp = water::cp_btu_lb_f(44.0).unwrap();
    let Rated::Flow(m) = coil.water_flow_for(36000.0, 7931.956496, cp, 44.0, 73.88888889, 55.0)
    else {
        panic!("a flow")
    };
    near(
        coil.operate(m, 7931.956496, cp, 44.0, 73.88888889).q_btu_hr,
        36000.0,
        1e-6,
    );
}

// ---------------------------------------------------------------------------
// Fix round 1: the rated coil governs its stream, a saturated coil keeps its
// own error, and the coil rating is part of the preflight
// ---------------------------------------------------------------------------

fn heating_direct_coil(id: &str, load: f64, dt: f64) -> Value {
    let mut c = direct_coil(id, load, dt);
    c["parameters"]["mode"] = json!("heating");
    c
}

/// `rc-k-110` with a Direct load heating coil C0 in series with the Air side
/// coil C1, C0 before C1 or after it, and an optional maximum water flow.
fn shared_stream(c0_first: bool, load: f64, dt: f64, max_gpm: Option<f64>) -> Value {
    let mut v = valid("rc-k-110.json");
    v["components"]
        .as_array_mut()
        .unwrap()
        .push(heating_direct_coil("C0", load, dt));
    if let Some(g) = max_gpm {
        set(&mut v, "C1", &["max_water_gpm"], json!(g));
    }
    v["pipes"] = if c0_first {
        json!([
            pipe("P1", "B1", "out", "C0", "in"),
            pipe("P2", "C0", "out", "C1", "in"),
            pipe("P3", "C1", "out", "B1", "in"),
        ])
    } else {
        json!([
            pipe("P1", "B1", "out", "C1", "in"),
            pipe("P2", "C1", "out", "C0", "in"),
            pipe("P3", "C0", "out", "B1", "in"),
        ])
    };
    v
}

/// The Direct load coil of the reviewer's reproduction asks for about 7253
/// lb/hr with C0 before C1 and a little more with C0 after, against C1's own
/// 7218 to 7221 lb/hr. 72.4 BTU/hr at 0.01 F asks for about 7234 lb/hr, inside
/// the 0.5 % of the v1 rule; 73.5 BTU/hr asks for about 1.2 % more than C1.
const C0_WITHIN_TOLERANCE_BTU_HR: f64 = 72.4;
const C0_BEYOND_TOLERANCE_BTU_HR: f64 = 73.5;
/// The reviewer's own value.
const C0_REVIEWER_BTU_HR: f64 = 72.61361121605006;

#[test]
fn the_reviewers_shared_stream_reproduction_never_exceeds_the_cap() {
    // `rc-k-110`, `max_water_gpm` 14.86, C0 72.61361121605006 BTU/hr at 0.01 F
    // on either side of C1: whatever the v1 rule decides for C0, C1 never
    // runs over the cap, and when the drawing solves every coil balances.
    for c0_first in [true, false] {
        let v = shared_stream(c0_first, C0_REVIEWER_BTU_HR, 0.01, Some(14.86));
        let r = run(&v);
        match r.status {
            Status::Ok => {
                let cap = rated(&v["components"][1]["parameters"]).max_water_lb_hr();
                assert!(coil(&r, "C1").water.mass_flow_lb_hr <= cap);
                assert_coupled_balances(&v, &r);
            }
            _ => {
                assert_eq!(r.errors.len(), 1, "{:#?}", r.errors);
                assert_eq!(r.errors[0].code, IssueCode::FlowConflict);
                assert_eq!(r.errors[0].object_id.as_deref(), Some("C0"));
                assert_eq!(r.errors[0].related_ids, ["C1"]);
            }
        }
    }
}

#[test]
fn a_rated_coil_governs_a_shared_stream_so_the_maximum_flow_is_a_limit() {
    // Reviewer finding 1: the rated coil must run at the flow that gives its
    // load, never at the flow of a Direct load coil up to 0.5 % away, so the
    // maximum water flow holds on the actual flow, on either side of C1.
    for c0_first in [true, false] {
        let v = shared_stream(c0_first, C0_WITHIN_TOLERANCE_BTU_HR, 0.01, Some(14.86));
        let r = solved(&v);
        let c1 = coil(&r, "C1");
        let cap = rated(&v["components"][1]["parameters"]).max_water_lb_hr();
        assert!(c1.water.mass_flow_lb_hr <= cap, "{c0_first}: over the cap");
        assert!(c1.water.gpm <= 14.86, "{c0_first}: {} GPM", c1.water.gpm);
        // C1 runs at its own flow: the reference value of RC-K-110.
        near(c1.water.mass_flow_lb_hr, 7218.052805, 1e-3);
        near(c1.water.load_btu_hr, 96000.0, 1e-9);
        // `operate` at the reported flow gives the load (also checks C0).
        assert_coupled_balances(&v, &r);
        // The Direct load coil follows C1's flow.
        near(
            source(&r, "C0").mass_flow_lb_hr,
            c1.water.mass_flow_lb_hr,
            1e-12,
        );
    }
}

#[test]
fn a_direct_load_coil_beyond_the_tolerance_of_the_rated_coil_is_the_flow_conflict() {
    // The control: past 0.5 % the Direct load coil is the one in conflict,
    // with C1 as the related object, whichever side of C1 it sits on, with or
    // without a maximum flow.
    for c0_first in [true, false] {
        for max in [None, Some(14.86)] {
            let v = shared_stream(c0_first, C0_BEYOND_TOLERANCE_BTU_HR, 0.01, max);
            let r = run(&v);
            assert_eq!(
                r.status,
                Status::Invalid,
                "{c0_first} {max:?}: {:#?}",
                r.results.get("C0")
            );
            let errors = r.errors;
            assert_eq!(errors.len(), 1, "{c0_first} {max:?}: {errors:#?}");
            assert_eq!(errors[0].code, IssueCode::FlowConflict, "{errors:#?}");
            assert_eq!(errors[0].object_id.as_deref(), Some("C0"));
            assert_eq!(errors[0].related_ids, ["C1"]);
        }
    }
}

#[test]
fn a_saturated_coil_gives_its_own_error_and_never_a_range_error() {
    // Reviewer finding 2, first case: 0.5 GPM / 15,000 BTU/hr nominal means a
    // maximum of 1.00 GPM, far below what RC-K needs.
    let mut v = engine_invalid("rc-k-capacity-exceeded.json");
    set(&mut v, "C1", &["nominal", "water_gpm"], json!(0.5));
    set(&mut v, "C1", &["nominal", "capacity_btu_hr"], json!(15000));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_eq!(errors[0].code, IssueCode::CoilCapacityExceeded);
    assert_eq!(errors[0].object_id.as_deref(), Some("C1"));
    assert_eq!(
        errors[0].field.as_deref(),
        Some("parameters.leaving_air_temp_f")
    );
    assert!(
        errors[0].message.contains("1.00 GPM (2 × nominal)"),
        "{}",
        errors[0].message
    );

    // Second case: the chilled water at 58, 200 and 249 F is on the wrong
    // side of the setpoint every time, and never a range error.
    for t in [58, 200, 249] {
        let mut v = engine_invalid("coil-water-temp-unusable.json");
        set(&mut v, "CH1", &["supply_temp_f"], json!(t));
        let errors = errors_of(&v);
        assert_eq!(errors.len(), 1, "{t}: {errors:#?}");
        assert_eq!(errors[0].code, IssueCode::CoilWaterTempUnusable, "{t}");
        assert_eq!(errors[0].object_id.as_deref(), Some("C1"));
        assert_eq!(errors[0].related_ids, ["CH1"]);
    }
}

#[test]
fn a_genuine_range_error_of_a_direct_load_coil_is_kept_next_to_an_air_side_coil() {
    // The Direct load coil's own dT of 150 F takes 170 F water to 20 F.
    let v = shared_stream(true, 7218.0 * 150.0, 150.0, None);
    let errors = errors_of(&v);
    assert!(
        errors
            .iter()
            .any(|e| e.code == IssueCode::TemperatureOutOfRange),
        "{errors:#?}"
    );
    assert!(
        errors
            .iter()
            .all(|e| e.code != IssueCode::CoilCapacityExceeded
                && e.code != IssueCode::CoilWaterTempUnusable),
        "{errors:#?}"
    );
}

#[test]
fn a_coil_rating_error_is_reported_with_the_structural_errors_of_the_air_side() {
    // RC-B (a nominal capacity parallel flow cannot give) in a drawing whose
    // room has no ducts: both are reported together, and no solve runs.
    let mut v = valid("rc-k-110.json");
    set(&mut v, "C1", &["configuration"], json!("parallel_flow"));
    set(&mut v, "C1", &["nominal", "capacity_btu_hr"], json!(200000));
    v["ducts"] = json!([]);
    let errors = errors_of(&v);
    assert!(
        errors.iter().any(|e| e.code == IssueCode::InvalidParameter
            && e.field.as_deref() == Some("parameters.nominal.capacity_btu_hr")),
        "{errors:#?}"
    );
    assert!(
        errors.iter().any(|e| e.code != IssueCode::InvalidParameter),
        "the structural error is missing: {errors:#?}"
    );
}

// ---------------------------------------------------------------------------
// Fix round 2: the rating stops the solve before stage 3, and a coil that
// saturates inside a pass uses the flow of that pass
// ---------------------------------------------------------------------------

const RATING_FIELD: &str = "parameters.nominal.capacity_btu_hr";

fn rc_b_in_rc_k() -> Value {
    let mut v = valid("rc-k-110.json");
    set(&mut v, "C1", &["configuration"], json!("parallel_flow"));
    set(&mut v, "C1", &["nominal", "capacity_btu_hr"], json!(200000));
    v
}

#[test]
fn a_bad_rating_is_never_masked_by_an_air_solve_error() {
    // (a) RC-B alone, then with R1's setpoint 0.05 F from the 110 F supply air
    // (a valid structure that fails only in the air solve): the same one error.
    let alone = errors_of(&rc_b_in_rc_k());
    assert_eq!(alone.len(), 1, "{alone:#?}");
    assert_eq!(alone[0].code, IssueCode::InvalidParameter);
    assert_eq!(alone[0].object_id.as_deref(), Some("C1"));
    assert_eq!(alone[0].field.as_deref(), Some(RATING_FIELD));

    let mut v = rc_b_in_rc_k();
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(109.95);
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_eq!(errors[0].code, IssueCode::InvalidParameter);
    assert_eq!(errors[0].object_id.as_deref(), Some("C1"));
    assert_eq!(errors[0].field.as_deref(), Some(RATING_FIELD));
    assert_eq!(errors[0].message, alone[0].message);

    // (b) Control: a valid rating still gives the air error.
    let mut v = valid("rc-k-110.json");
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(109.95);
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_eq!(errors[0].code, IssueCode::RoomDtTooSmall);
    assert_eq!(errors[0].object_id.as_deref(), Some("R1"));
}

/// The reviewer's second reproduction: boiler at 249 F, C1 nominal 175,000,
/// a heating Direct load C0 before C1.
fn first_saturation_in_a_pass(c0_load: f64) -> Value {
    let mut v = shared_stream(true, c0_load, 140.0, None);
    set(&mut v, "B1", &["supply_temp_f"], json!(249));
    set(&mut v, "C1", &["nominal", "capacity_btu_hr"], json!(175000));
    v
}

#[test]
fn a_coil_that_first_saturates_inside_a_pass_gives_no_range_error() {
    for load in [99562.24, 100000.0] {
        let errors = errors_of(&first_saturation_in_a_pass(load));
        assert!(
            errors
                .iter()
                .all(|e| e.code != IssueCode::TemperatureOutOfRange),
            "{load}: {errors:#?}"
        );
        assert_eq!(errors.len(), 1, "{load}: {errors:#?}");
        assert_eq!(errors[0].code, IssueCode::FlowConflict, "{load}");
        assert_eq!(errors[0].object_id.as_deref(), Some("C0"), "{load}");
        assert_eq!(errors[0].related_ids, ["C1"], "{load}");
    }
}
