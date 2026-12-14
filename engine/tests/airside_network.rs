//! V2.1-T6 tests: the air network of a version 3 drawing (`docs/PLAN.md`
//! sections 56 and 58.2, acceptance criteria AC1 to AC5 of V2.1-T6).
//!
//! - AC1/AC2/AC3: the reference cases RC-R1, RC-R2 and RC-N, from the
//!   fixtures `schema/examples/v3/valid/rc-r1.json`, `rc-r2.json` and
//!   `rc-n.json`, against the literals of `docs/PLAN.md` 62.4 (1e-6 relative)
//!   and against an independent recomputation here (mass balance, energy
//!   balance, return air at the setpoint).
//! - AC4: one test per air error, with the exact code, object, field and
//!   message.
//! - AC5: the air solve is the same code as the water solve (it runs through
//!   `flow::solve_flows` and `thermal::solve_thermal`; no air-specific copy
//!   exists).
//!
//! Everything goes through the public engine API (`calculate_json`,
//! `system::solve_air`), with drawings read from the fixtures and changed in
//! memory.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use fluid_engine::drawing::{Drawing, parse_drawing};
use fluid_engine::flow::solve_flows;
use fluid_engine::graph::ComponentData;
use fluid_engine::medium::Medium;
use fluid_engine::model::Port;
use fluid_engine::net::{NetEnd, Network};
use fluid_engine::result::{
    CalculationResult, Direction, Issue, IssueCode, ObjectResult, RoomResult, Status,
};
use fluid_engine::system::{self, AirSolution};
use fluid_engine::thermal::solve_thermal;
use fluid_engine::validate::validate_network;
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn examples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3")
}

fn fixture(name: &str) -> Value {
    let path = examples().join("valid").join(name);
    serde_json::from_str(&fs::read_to_string(&path).unwrap_or_else(|e| panic!("{name}: {e}")))
        .unwrap()
}

fn drawing(v: &Value) -> Drawing {
    parse_drawing(&v.to_string()).unwrap_or_else(|i| panic!("{}", i.message))
}

fn solve(name: &str) -> AirSolution {
    system::solve_air(&drawing(&fixture(name))).unwrap_or_else(|e| panic!("{name}: {e:#?}"))
}

fn errors_of(v: &Value) -> Vec<Issue> {
    system::solve_air(&drawing(v)).expect_err("expected air errors")
}

/// The one error of a drawing, checked against the response of
/// `calculate_json` too (same issues, `invalid`, no numbers).
fn only_error(v: &Value) -> Issue {
    let errors = errors_of(v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    let r = calculate_json(&v.to_string());
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert!(r.results.is_empty());
    assert_eq!(r.errors, errors);
    errors.into_iter().next().unwrap()
}

#[track_caller]
fn assert_issue(i: &Issue, code: IssueCode, object: &str, field: Option<&str>, message: &str) {
    assert_eq!(i.code, code, "{i:?}");
    assert_eq!(i.object_id.as_deref(), Some(object), "{i:?}");
    assert_eq!(i.field.as_deref(), field, "{i:?}");
    assert_eq!(i.message, message, "{i:?}");
}

#[track_caller]
fn near(got: f64, want: f64, rel: f64) {
    assert!(
        (got - want).abs() <= rel * want.abs().max(1e-300),
        "got {got}, want {want} (relative tolerance {rel})"
    );
}

fn room(s: &AirSolution, id: &str) -> RoomResult {
    match &s.results[id] {
        ObjectResult::Room(r) => r.clone(),
        other => panic!("{id}: {other:?}"),
    }
}

fn duct(s: &AirSolution, id: &str) -> (f64, f64, f64, Direction) {
    match &s.results[id] {
        ObjectResult::Duct(d) => (d.mass_flow_lb_hr, d.cfm, d.temp_f, d.direction),
        other => panic!("{id}: {other:?}"),
    }
}

fn junction(s: &AirSolution, id: &str) -> (f64, f64) {
    match &s.results[id] {
        ObjectResult::DuctJunction(j) => (j.mass_flow_lb_hr, j.temp_f),
        other => panic!("{id}: {other:?}"),
    }
}

/// Independent air properties (the formulas of `docs/PLAN.md` 55.3, written
/// out here, not taken from the engine).
const CP: f64 = 1006.0 / 4186.8;
const LB_FT3_PER_KG_M3: f64 = 0.062_427_960_576_144_6;

fn rho(t_f: f64) -> f64 {
    let r = 8.314510 / 0.0289651159;
    let t_k = (t_f - 32.0) / 1.8 + 273.15;
    101_325.0 / (r * t_k) * LB_FT3_PER_KG_M3
}

fn cfm(m_lb_hr: f64, t_f: f64) -> f64 {
    m_lb_hr / rho(t_f) / 60.0
}

fn a_duct(id: &str, a: (&str, Option<&str>), b: (&str, Option<&str>)) -> Value {
    let end = |(id, port): (&str, Option<&str>)| match port {
        Some(p) => json!({"id": id, "port": p}),
        None => json!({"id": id}),
    };
    json!({"id": id, "a": end(a), "b": end(b),
        "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
}

fn a_room(id: &str, mode: &str, load: f64, setpoint: f64) -> Value {
    json!({"id": id, "position": {"x": 1, "y": 1},
        "parameters": {"mode": mode, "load_btu_hr": load, "setpoint_f": setpoint}})
}

fn push(v: &mut Value, array: &str, item: Value) {
    v[array].as_array_mut().unwrap().push(item);
}

const OUT: Option<&str> = Some("out");
const IN: Option<&str> = Some("in");

// ---------------------------------------------------------------------------
// AC1: RC-R1, one cooling room (V2.1-3)
// ---------------------------------------------------------------------------

#[test]
fn rc_r1_cooling_room_matches_the_reference() {
    let s = solve("rc-r1.json");
    let r = room(&s, "R1");
    // PLAN 62.4: m 4994.194831 lb/hr, 1080.03097 CFM at the 55 F supply.
    near(r.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r.cfm, 1080.03097, 1e-6);
    assert_eq!(r.load_btu_hr, 24000.0);
    assert!((r.supply_temp_f - 55.0).abs() < 1e-9);
    // R21.3: the return air leaves at the setpoint, within 1e-9 F.
    assert!((r.return_temp_f - 75.0).abs() < 1e-9, "{}", r.return_temp_f);
    // Independent recomputation: m = Q / (cp (T_room - T_supply)).
    near(r.mass_flow_lb_hr, 24000.0 / (CP * 20.0), 1e-9);
    near(r.cfm, cfm(r.mass_flow_lb_hr, 55.0), 1e-7);

    // The ducts: supply at 55 F, return at 75 F, each CFM at its own temperature.
    let (m1, c1, t1, d1) = duct(&s, "D1");
    let (m2, c2, t2, d2) = duct(&s, "D2");
    near(m1, 4994.194831, 1e-6);
    near(m2, 4994.194831, 1e-6);
    assert!((t1 - 55.0).abs() < 1e-9 && (t2 - 75.0).abs() < 1e-9);
    near(c1, 1080.03097, 1e-6);
    near(c2, cfm(m2, 75.0), 1e-7);
    assert_eq!((d1, d2), (Direction::AToB, Direction::AToB));

    // The coil's air side.
    let c = &s.coils["C1"];
    near(c.air_mass_flow_lb_hr, 4994.194831, 1e-6);
    assert!((c.entering_air_temp_f - 75.0).abs() < 1e-9);
    assert!((c.leaving_air_temp_f - 55.0).abs() < 1e-9);
    near(c.load_btu_hr, 24000.0, 1e-9);
    near(c.air_cfm, cfm(c.air_mass_flow_lb_hr, 75.0), 1e-7);
}

// ---------------------------------------------------------------------------
// AC2: RC-R2, one heating room
// ---------------------------------------------------------------------------

#[test]
fn rc_r2_heating_room_matches_the_reference() {
    let s = solve("rc-r2.json");
    let r = room(&s, "R1");
    // PLAN 62.4: m 4994.194831 lb/hr, 1163.970657 CFM at the 95 F supply.
    near(r.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r.cfm, 1163.970657, 1e-6);
    assert!((r.supply_temp_f - 95.0).abs() < 1e-9);
    assert!((r.return_temp_f - 70.0).abs() < 1e-9, "{}", r.return_temp_f);
    near(r.mass_flow_lb_hr, 30000.0 / (CP * 25.0), 1e-9);
    near(r.cfm, cfm(r.mass_flow_lb_hr, 95.0), 1e-7);
    let c = &s.coils["C1"];
    assert!((c.entering_air_temp_f - 70.0).abs() < 1e-9);
    assert!((c.leaving_air_temp_f - 95.0).abs() < 1e-9);
    near(c.load_btu_hr, 30000.0, 1e-9);
}

// ---------------------------------------------------------------------------
// AC3: RC-N, two cooling rooms on one coil, duct junctions (V2.1-4)
// ---------------------------------------------------------------------------

#[test]
fn rc_n_two_rooms_match_the_reference_and_the_balances_hold() {
    let s = solve("rc-n.json");
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r2.mass_flow_lb_hr, 2937.761665, 1e-6);
    let total = r1.mass_flow_lb_hr + r2.mass_flow_lb_hr;
    near(total, 7931.956496, 1e-6);

    // The mixed return air.
    let (dj2_m, dj2_t) = junction(&s, "DJ2");
    near(dj2_t, 73.88888889, 1e-6);
    near(dj2_m, 7931.956496, 1e-6);
    let (dj1_m, dj1_t) = junction(&s, "DJ1");
    near(dj1_m, 7931.956496, 1e-6);
    assert!((dj1_t - 55.0).abs() < 1e-9);

    // The coil: air flow and entering air temperature.
    let c = &s.coils["C1"];
    near(c.air_mass_flow_lb_hr, 7931.956496, 1e-6);
    near(c.entering_air_temp_f, 73.88888889, 1e-6);
    assert!((c.leaving_air_temp_f - 55.0).abs() < 1e-9);

    // The duct CFMs: the return duct is 1778.29807 CFM (PLAN 62.4); the others
    // follow from their mass flow and temperature.
    let (m6, c6, t6, _) = duct(&s, "D6");
    near(c6, 1778.29807, 1e-6);
    near(m6, 7931.956496, 1e-6);
    near(t6, 73.88888889, 1e-6);
    near(c.air_cfm, 1778.29807, 1e-6);
    for (id, m, t) in [
        ("D1", total, 55.0),
        ("D2", r1.mass_flow_lb_hr, 55.0),
        ("D3", r2.mass_flow_lb_hr, 55.0),
        ("D4", r1.mass_flow_lb_hr, 75.0),
        ("D5", r2.mass_flow_lb_hr, 72.0),
        ("D6", total, dj2_t),
    ] {
        let (dm, dc, dt, _) = duct(&s, id);
        near(dm, m, 1e-9);
        assert!((dt - t).abs() < 1e-9, "{id}: {dt}");
        near(dc, cfm(m, t), 1e-7);
    }
    near(r1.cfm, 1080.03097, 1e-6);
    near(r2.cfm, cfm(r2.mass_flow_lb_hr, 55.0), 1e-7);

    // Mass balance at every duct junction, 1e-9 relative: what flows in is
    // what flows out.
    let m = |id: &str| duct(&s, id).0;
    near(m("D1"), m("D2") + m("D3"), 1e-9);
    near(m("D4") + m("D5"), m("D6"), 1e-9);
    near(m("D1"), dj1_m, 1e-9);
    near(m("D6"), dj2_m, 1e-9);

    // Energy balance: the room loads are what the coil takes out of the air,
    // m_air cp (T_in - T_set), within 1e-9 relative.
    let q = r1.load_btu_hr + r2.load_btu_hr;
    assert_eq!(q, 36000.0);
    near(
        c.air_mass_flow_lb_hr * CP * (c.entering_air_temp_f - c.leaving_air_temp_f),
        q,
        1e-9,
    );
    near(c.load_btu_hr, q, 1e-9);

    // Each room returns its air at its own setpoint, within 1e-9 F.
    assert!((r1.return_temp_f - 75.0).abs() < 1e-9);
    assert!((r2.return_temp_f - 72.0).abs() < 1e-9);
}

#[test]
fn the_rc_s_air_network_matches_the_coupled_reference_air_flows() {
    // RC-S (PLAN 62.4): C1 serves RC-N's rooms; C2 serves a 20,000 BTU/hr room
    // at 74 F from a 56 F setpoint, so its air flow is 4624.254473 lb/hr.
    let s = solve("rc-s.json");
    near(s.coils["C1"].air_mass_flow_lb_hr, 7931.956496, 1e-6);
    near(s.coils["C2"].air_mass_flow_lb_hr, 4624.254473, 1e-6);
    near(s.coils["C2"].load_btu_hr, 20000.0, 1e-9);
    assert!((s.coils["C2"].entering_air_temp_f - 74.0).abs() < 1e-9);
    assert_eq!(s.results.len(), 3 + 2 + 8, "R1-R3, DJ1-DJ2, D1-D8");
}

#[test]
fn the_air_solve_does_not_depend_on_the_order_of_the_records() {
    let base = solve("rc-n.json");
    let mut v = fixture("rc-n.json");
    for array in ["rooms", "duct_nodes", "ducts"] {
        v[array].as_array_mut().unwrap().reverse();
    }
    // Swap the ends of two ducts too: only the ports say which way air flows.
    for d in v["ducts"].as_array_mut().unwrap() {
        if d["id"] == "D1" || d["id"] == "D4" {
            let (a, b) = (d["a"].clone(), d["b"].clone());
            d["a"] = b;
            d["b"] = a;
        }
    }
    let again = system::solve_air(&drawing(&v)).unwrap();
    assert_eq!(base.results.len(), again.results.len());
    for (id, a) in &base.results {
        let b = &again.results[id];
        match (a, b) {
            (ObjectResult::Duct(x), ObjectResult::Duct(y)) => {
                near(x.mass_flow_lb_hr, y.mass_flow_lb_hr, 1e-12);
                near(x.temp_f, y.temp_f, 1e-12);
                // A swapped duct is reported the other way round.
                if x.direction != y.direction {
                    assert!(["D1", "D4"].contains(&id.as_str()), "{id}");
                }
            }
            (ObjectResult::Room(x), ObjectResult::Room(y)) => {
                near(x.mass_flow_lb_hr, y.mass_flow_lb_hr, 1e-12);
            }
            (ObjectResult::DuctJunction(x), ObjectResult::DuctJunction(y)) => {
                near(x.mass_flow_lb_hr, y.mass_flow_lb_hr, 1e-12);
                near(x.temp_f, y.temp_f, 1e-12);
            }
            other => panic!("{id}: {other:?}"),
        }
    }
    // The duct whose ends were swapped reads `b_to_a` now.
    assert_eq!(duct(&again, "D1").3, Direction::BToA);
    assert_eq!(duct(&base, "D1").3, Direction::AToB);
    assert_eq!(duct(&again, "D2").3, Direction::AToB);
}

// ---------------------------------------------------------------------------
// The response of a whole drawing (the coupled solve of V2.1-T7, 58.1)
// ---------------------------------------------------------------------------

#[test]
fn a_solved_air_network_gives_the_coupled_result_for_every_fixture() {
    // V2.1-T7 removed the interim error: the water side of each Air side coil
    // is solved, so the whole drawing is `ok` with a numbered result per
    // object (the numbers are checked in `coupled.rs`).
    for (name, coils) in [
        ("rc-r1.json", vec!["C1"]),
        ("rc-r2.json", vec!["C1"]),
        ("rc-n.json", vec!["C1"]),
        ("rc-s.json", vec!["C1", "C2"]),
    ] {
        let text = fixture(name).to_string();
        let r = calculate_json(&text);
        assert_eq!((r.status, r.version), (Status::Ok, 3), "{name}");
        assert!(r.errors.is_empty(), "{name}");
        assert!(r.warnings.is_empty(), "{name}");
        for id in &coils {
            assert!(
                matches!(r.results[*id], ObjectResult::AirSideCoil(_)),
                "{name}: {id}"
            );
        }
        // The air results are the ones the air solve alone gives.
        let air = system::solve_air(&drawing(&fixture(name))).unwrap();
        for (id, want) in &air.results {
            assert_eq!(&r.results[id], want, "{name}: {id}");
        }
    }
}

#[test]
fn problems_in_both_drawings_are_reported_together() {
    let mut v = fixture("rc-r1.json");
    // Water: the return pipe is gone, so CH1.in and C1.out have no pipe.
    v["pipes"].as_array_mut().unwrap().pop();
    // Air: the room setpoint is out of range.
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(400);
    let errors = errors_of(&v);
    let has = |code: IssueCode, id: &str| {
        errors
            .iter()
            .any(|e| e.code == code && e.object_id.as_deref() == Some(id))
    };
    assert!(has(IssueCode::PortUnconnected, "CH1"), "{errors:#?}");
    assert!(has(IssueCode::PortUnconnected, "C1"), "{errors:#?}");
    assert!(has(IssueCode::InvalidParameter, "R1"), "{errors:#?}");
    let r1 = errors
        .iter()
        .find(|e| e.code == IssueCode::InvalidParameter)
        .unwrap();
    assert_eq!(r1.field.as_deref(), Some("parameters.setpoint_f"));
    assert!(
        r1.message
            .starts_with("Room R1: setpoint must be a number from -99.67 to 302 F (got 400)")
    );
}

#[test]
fn room_input_errors_are_invalid_parameter_with_the_field() {
    let mut v = fixture("rc-r1.json");
    v["rooms"][0]["parameters"]["load_btu_hr"] = json!(0);
    let e = only_error(&v);
    assert_issue(
        &e,
        IssueCode::InvalidParameter,
        "R1",
        Some("parameters.load_btu_hr"),
        "Room R1: load must be a number greater than 0 BTU/hr (got 0). Enter a positive load.",
    );
}

// ---------------------------------------------------------------------------
// AC4: errors, one test per case
// ---------------------------------------------------------------------------

#[test]
fn setpoint_wrong_side_for_a_cooling_room() {
    let mut v = fixture("rc-r1.json");
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(50);
    assert_issue(
        &only_error(&v),
        IssueCode::SetpointWrongSide,
        "R1",
        Some("parameters.setpoint_f"),
        "Room R1: its load adds heat, so the supply air must be below its 50.0 F setpoint, but the supply air reaching it is 55.0 F, \
         which is warmer than the room. Lower the leaving air temperature of the coil that \
         feeds it below the room setpoint, or change the sign of its load.",
    );
}

#[test]
fn setpoint_wrong_side_for_a_heating_room() {
    let mut v = fixture("rc-r2.json");
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(100);
    assert_issue(
        &only_error(&v),
        IssueCode::SetpointWrongSide,
        "R1",
        Some("parameters.setpoint_f"),
        "Room R1: its load removes heat, so the supply air must be above its 100.0 F setpoint, but the supply air reaching it is 95.0 F, \
         which is cooler than the room. Raise the leaving air temperature of the coil that \
         feeds it above the room setpoint, or change the sign of its load.",
    );
}

#[test]
fn setpoint_wrong_side_for_a_coil() {
    // A heating coil whose setpoint (55 F) is below the 75 F return air.
    let mut v = fixture("rc-r1.json");
    v["components"][1]["parameters"]["mode"] = json!("heating");
    v["components"][1]["parameters"]["nominal"]["entering_water_temp_f"] = json!(180);
    assert_issue(
        &only_error(&v),
        IssueCode::SetpointWrongSide,
        "C1",
        Some("parameters.leaving_air_temp_f"),
        "Coil C1: it is set to heating with a leaving air temperature of 55.0 F, but the air \
         entering it is already 75.0 F. Raise the leaving air temperature above the entering \
         air temperature, or set the coil to cooling.",
    );
    // And a cooling coil whose setpoint (95 F) is above the 70 F return air.
    let mut v = fixture("rc-r2.json");
    v["components"][1]["parameters"]["mode"] = json!("cooling");
    v["components"][1]["parameters"]["nominal"]["entering_water_temp_f"] = json!(44);
    // The flipped mode needs a rating the coil can give (input only).
    v["components"][1]["parameters"]["nominal"]["capacity_btu_hr"] = json!(30000);
    v["rooms"][0]["parameters"]["mode"] = json!("heating");
    assert_issue(
        &only_error(&v),
        IssueCode::SetpointWrongSide,
        "C1",
        Some("parameters.leaving_air_temp_f"),
        "Coil C1: it is set to cooling with a leaving air temperature of 95.0 F, but the air \
         entering it is already 70.0 F. Lower the leaving air temperature below the entering \
         air temperature, or set the coil to heating.",
    );
}

#[test]
fn room_dt_too_small() {
    let mut v = fixture("rc-r1.json");
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(55.05);
    assert_issue(
        &only_error(&v),
        IssueCode::RoomDtTooSmall,
        "R1",
        Some("parameters.setpoint_f"),
        "Room R1: its setpoint of 55.05 F is within 0.1 F of the supply air reaching it \
         (55.00 F), so it would need an enormous air flow. Move the room setpoint or the \
         leaving air temperature of the coil that feeds it at least 0.1 F apart.",
    );
    // Exactly 0.1 F apart is allowed.
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(55.1);
    assert!(system::solve_air(&drawing(&v)).is_ok());
}

fn air_has_dt_error(v: &Value) -> bool {
    match system::solve_air(&drawing(v)) {
        Ok(_) => false,
        Err(e) => e.iter().any(|i| i.code == IssueCode::RoomDtTooSmall),
    }
}

/// Set the coil's leaving air and the room's setpoint in a fixture.
fn with_pair(name: &str, supply: f64, room_sp: f64) -> Value {
    let mut v = fixture(name);
    let coil = v["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == "C1")
        .unwrap();
    coil["parameters"]["leaving_air_temp_f"] = json!(supply);
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(room_sp);
    v
}

#[test]
fn room_dt_exactly_point_one_is_allowed_for_any_setpoint() {
    // Cooling (RC-R1): room above supply by exactly 0.1 F.
    for (room_sp, supply) in [(55.1, 55.0), (65.1, 65.0), (75.1, 75.0)] {
        let v = with_pair("rc-r1.json", supply, room_sp);
        assert!(!air_has_dt_error(&v), "cooling {room_sp}/{supply}");
    }
    // Heating (RC-R2): supply above room by exactly 0.1 F.
    for (room_sp, supply) in [(70.0, 70.1), (95.0, 95.1)] {
        let v = with_pair("rc-r2.json", supply, room_sp);
        assert!(!air_has_dt_error(&v), "heating {room_sp}/{supply}");
    }
}

#[test]
fn room_dt_just_under_point_one_is_still_refused() {
    let v = with_pair("rc-r1.json", 65.0, 65.099);
    assert_issue(
        &only_error(&v),
        IssueCode::RoomDtTooSmall,
        "R1",
        Some("parameters.setpoint_f"),
        "Room R1: its setpoint of 65.10 F is within 0.1 F of the supply air reaching it \
         (65.00 F), so it would need an enormous air flow. Move the room setpoint or the \
         leaving air temperature of the coil that feeds it at least 0.1 F apart.",
    );
    let v = with_pair("rc-r2.json", 70.099, 70.0);
    assert_issue(
        &only_error(&v),
        IssueCode::RoomDtTooSmall,
        "R1",
        Some("parameters.setpoint_f"),
        "Room R1: its setpoint of 70.00 F is within 0.1 F of the supply air reaching it \
         (70.10 F), so it would need an enormous air flow. Move the room setpoint or the \
         leaving air temperature of the coil that feeds it at least 0.1 F apart.",
    );
}

#[test]
fn no_source_for_a_room_with_no_coil() {
    // R2 and R3 only feed each other.
    let mut v = fixture("rc-r1.json");
    push(&mut v, "rooms", a_room("R2", "cooling", 1000.0, 72.0));
    push(&mut v, "rooms", a_room("R3", "cooling", 1000.0, 72.0));
    push(&mut v, "ducts", a_duct("D3", ("R2", OUT), ("R3", IN)));
    push(&mut v, "ducts", a_duct("D4", ("R3", OUT), ("R2", IN)));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 4, "{errors:#?}");
    let room_text = |id: &str| {
        format!(
            "Room {id} is not connected to any Air side coil. Connect it with ducts to a coil's air ports."
        )
    };
    let duct_text = |id: &str| {
        format!(
            "Duct {id} is in a part of the Airside drawing with no Air side coil. Connect it, \
             through ducts and duct junctions, to a coil's air ports."
        )
    };
    assert_issue(
        &errors[0],
        IssueCode::NoSource,
        "R2",
        None,
        &room_text("R2"),
    );
    assert_issue(
        &errors[1],
        IssueCode::NoSource,
        "R3",
        None,
        &room_text("R3"),
    );
    assert_issue(
        &errors[2],
        IssueCode::NoSource,
        "D3",
        None,
        &duct_text("D3"),
    );
    assert_issue(
        &errors[3],
        IssueCode::NoSource,
        "D4",
        None,
        &duct_text("D4"),
    );
    // A duct junction in such a part says so too.
    let mut v = fixture("rc-r1.json");
    push(&mut v, "rooms", a_room("R2", "cooling", 1000.0, 72.0));
    push(&mut v, "rooms", a_room("R3", "cooling", 1000.0, 72.0));
    push(
        &mut v,
        "duct_nodes",
        json!({"id": "DJ9", "position": {"x": 1, "y": 1}}),
    );
    push(&mut v, "ducts", a_duct("D3", ("R2", OUT), ("DJ9", None)));
    push(&mut v, "ducts", a_duct("D4", ("DJ9", None), ("R3", IN)));
    push(&mut v, "ducts", a_duct("D5", ("R3", OUT), ("R2", IN)));
    let errors = errors_of(&v);
    let dj = errors
        .iter()
        .find(|e| e.object_id.as_deref() == Some("DJ9"))
        .unwrap();
    assert_issue(
        dj,
        IssueCode::NoSource,
        "DJ9",
        None,
        "Duct junction DJ9 is in a part of the Airside drawing with no Air side coil. Connect \
         it, through ducts, to a coil's air ports.",
    );
}

#[test]
fn coil_no_air_flow_with_no_ducts_is_one_error_not_two_port_unconnected() {
    let mut v = fixture("rc-r1.json");
    v["rooms"] = json!([]);
    v["ducts"] = json!([]);
    assert_issue(
        &only_error(&v),
        IssueCode::CoilNoAirFlow,
        "C1",
        None,
        "Coil C1: no air flows through it, because no duct is connected to its air ports. \
         Connect a duct from its `out` port to a room, and a duct from the room back to its \
         `in` port.",
    );
    // The same for the lone coil of RC-S next to a working one.
    let mut v = fixture("rc-s.json");
    v["rooms"].as_array_mut().unwrap().pop();
    v["ducts"].as_array_mut().unwrap().truncate(6);
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_eq!(errors[0].code, IssueCode::CoilNoAirFlow);
    assert_eq!(errors[0].object_id.as_deref(), Some("C2"));
}

#[test]
fn coil_no_air_flow_for_a_loop_without_rooms() {
    let mut v = fixture("rc-r1.json");
    v["rooms"] = json!([]);
    v["duct_nodes"] = json!([{"id": "DJ1", "position": {"x": 1, "y": 1}}]);
    v["ducts"] = json!([
        a_duct("D1", ("C1", OUT), ("DJ1", None)),
        a_duct("D2", ("DJ1", None), ("C1", IN)),
    ]);
    let e = only_error(&v);
    assert_issue(
        &e,
        IssueCode::CoilNoAirFlow,
        "C1",
        None,
        "Coil C1: no air flows through it, because no room is on its air loop. Connect a room \
         between its `out` and `in` ports with ducts.",
    );
    // The ducts of the stream are the related ids.
    assert_eq!(e.related_ids, ["D1", "D2"]);
}

#[test]
fn invalid_port_for_a_duct_on_a_direct_load_coil() {
    let mut v = fixture("rc-r1.json");
    push(
        &mut v,
        "components",
        json!({"id": "C2", "type": "coil", "position": {"x": 1, "y": 1},
            "airside": {"position": {"x": 1, "y": 1}},
            "parameters": {"coil_type": "direct_load", "load_btu_hr": 1000, "dt_f": 10,
                "mode": "cooling"}}),
    );
    push(&mut v, "ducts", a_duct("D3", ("C2", OUT), ("R1", IN)));
    assert_issue(
        &only_error(&v),
        IssueCode::InvalidPort,
        "D3",
        Some("a"),
        "Duct D3 ends at coil C2, which is a Direct load coil and has no air ports.",
    );
    // A duct on a boiler or chiller too.
    let mut v = fixture("rc-r1.json");
    v["ducts"][0]["a"] = json!({"id": "CH1", "port": "out"});
    assert_issue(
        &only_error(&v),
        IssueCode::InvalidPort,
        "D1",
        Some("a"),
        "Duct D1 ends at chiller CH1, which has no air ports.",
    );
}

#[test]
fn invalid_port_for_a_pipe_on_a_room() {
    let mut v = fixture("rc-r1.json");
    v["pipes"][0]["b"] = json!({"id": "R1", "port": "in"});
    assert_issue(
        &only_error(&v),
        IssueCode::InvalidPort,
        "P1",
        Some("b"),
        "Pipe P1 ends at room R1, which has no water ports.",
    );
}

#[test]
fn duplicate_id_across_a_room_and_a_pipe() {
    let mut v = fixture("rc-r1.json");
    v["rooms"][0]["id"] = json!("P1");
    assert_issue(
        &only_error(&v),
        IssueCode::DuplicateId,
        "P1",
        Some("id"),
        "A room `P1` uses an id that already belongs to a pipe. Give every object its own id, \
         across the water and Airside drawings.",
    );
}

#[test]
fn temperature_out_of_range_uses_the_air_range_and_words() {
    // R1 (24,000 BTU/hr at 75 F) and R2 (282,000 BTU/hr at 290 F) in series
    // need the same 4994.19 lb/hr from a 55 F supply, so the first pass puts
    // R2's return at 75 + (290 - 55) = 310 F, above the 302 F limit of air.
    let mut v = fixture("rc-r1.json");
    push(&mut v, "rooms", a_room("R2", "cooling", 282_000.0, 290.0));
    v["ducts"] = json!([
        a_duct("D1", ("C1", OUT), ("R1", IN)),
        a_duct("D2", ("R1", OUT), ("R2", IN)),
        a_duct("D3", ("R2", OUT), ("C1", IN)),
    ]);
    assert_issue(
        &only_error(&v),
        IssueCode::TemperatureOutOfRange,
        "R2",
        None,
        "Room R2: the air leaving it would be outside the supported -99.67 to 302 F range \
         (duct D3). Change a leaving air temperature, or a room's load, setpoint or airflow so \
         every temperature stays within -99.67 to 302 F.",
    );
}

#[test]
fn rooms_in_series_whose_second_room_is_on_the_wrong_side_get_the_series_wording() {
    // RC-V7 (docs/PLAN.md 67.6): R2's supply air is R1's 75 F return air, which
    // is warmer than R2's 72 F setpoint. T6's interim flow_conflict is gone
    // (67.4.6).
    let mut v = fixture("rc-r1.json");
    push(&mut v, "rooms", a_room("R2", "cooling", 12_000.0, 72.0));
    v["ducts"] = json!([
        a_duct("D1", ("C1", OUT), ("R1", IN)),
        a_duct("D2", ("R1", OUT), ("R2", IN)),
        a_duct("D3", ("R2", OUT), ("C1", IN)),
    ]);
    let e = only_error(&v);
    assert_issue(
        &e,
        IssueCode::SetpointWrongSide,
        "R2",
        Some("parameters.setpoint_f"),
        "Room R2: its load adds heat, so the supply air must be below its 72.0 F setpoint, but the supply air reaching it is 75.0 F, \
         which is warmer than the room. Its supply air is the return air of Room R1 (rooms in \
         series), so set this room to Transfer or User airflow, or change the setpoints.",
    );
    assert!(e.related_ids.is_empty());
}

#[test]
fn ducts_that_join_two_out_ports_are_a_direction_conflict_in_air_words() {
    let mut v = fixture("rc-r1.json");
    v["ducts"] = json!([
        a_duct("D1", ("C1", OUT), ("R1", OUT)),
        a_duct("D2", ("R1", IN), ("C1", IN)),
    ]);
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert!(
        errors
            .iter()
            .all(|e| e.code == IssueCode::DirectionConflict)
    );
    assert_issue(
        &errors[0],
        IssueCode::DirectionConflict,
        "D1",
        None,
        "Duct D1: it joins the `out` port of Coil C1 to the `out` port of Room R1, so no air \
         can flow through it. Air leaves a component through its `out` port, so connect an \
         `out` port to an `in` port.",
    );
    assert_eq!(errors[1].object_id.as_deref(), Some("D2"));
    assert!(
        errors[1]
            .message
            .contains("Air enters a component through its `in` port")
    );
}

#[test]
fn an_unconnected_room_port_and_a_branching_port_are_named_in_air_words() {
    let mut v = fixture("rc-r1.json");
    v["ducts"].as_array_mut().unwrap().pop();
    let errors = errors_of(&v);
    let e = errors
        .iter()
        .find(|e| e.code == IssueCode::PortUnconnected && e.object_id.as_deref() == Some("R1"))
        .unwrap();
    assert_eq!(e.field.as_deref(), Some("ports.out"));
    assert_eq!(
        e.message,
        "Room R1: the `out` port (return air) has no duct. Connect a duct to it, or delete the room."
    );
    let c = errors
        .iter()
        .find(|e| e.code == IssueCode::PortUnconnected && e.object_id.as_deref() == Some("C1"))
        .unwrap();
    assert_eq!(
        c.message,
        "Coil C1: the `in` port (return) has no duct. Connect a duct to it, or delete the coil."
    );
    let mut v = fixture("rc-r1.json");
    push(&mut v, "ducts", a_duct("D3", ("C1", OUT), ("R1", IN)));
    let errors = errors_of(&v);
    let e = errors
        .iter()
        .find(|e| e.code == IssueCode::PortMultiplePipes && e.object_id.as_deref() == Some("C1"))
        .unwrap();
    assert_eq!(
        e.message,
        "Coil C1: the `out` port (supply) has 2 ducts. A component port takes exactly one \
         duct; use a duct junction to branch."
    );
}

#[test]
fn not_converged_names_a_room_in_air_words() {
    // No pass at all: the limit is reached at once.
    let d = drawing(&fixture("rc-n.json"));
    let r: CalculationResult = system::calculate_with_max_iter(&d, 0);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::NotConverged);
    assert!(
        r.errors[0].message.contains("air"),
        "{}",
        r.errors[0].message
    );
}

#[test]
fn a_drawing_with_only_water_objects_never_reaches_the_air_solve() {
    // The water path is unchanged (golden.rs and contract_v3.rs cover it); the
    // air solve of a drawing without air objects has nothing to do.
    let d = drawing(&fixture("water-only.json"));
    assert!(!d.has_air_objects());
    let r = calculate_json(&fixture("water-only.json").to_string());
    assert_eq!(r.status, Status::Ok);
}

// ---------------------------------------------------------------------------
// AC5: the same code
// ---------------------------------------------------------------------------

/// RC-N as a hand-built, already directed network of `Room` and
/// `CoilAirOutlet` components.
fn rc_n_network() -> Network {
    let mut net = Network::new(Medium::Air);
    net.add_component("C1", ComponentData::coil_air_outlet(55.0))
        .add_component("R1", ComponentData::room(24_000.0, 75.0))
        .add_component("R2", ComponentData::room(12_000.0, 72.0))
        .add_junction("DJ1")
        .add_junction("DJ2")
        .add_link("D1", NetEnd::port("C1", Port::Out), NetEnd::junction("DJ1"))
        .add_link("D2", NetEnd::junction("DJ1"), NetEnd::port("R1", Port::In))
        .add_link("D3", NetEnd::junction("DJ1"), NetEnd::port("R2", Port::In))
        .add_link("D4", NetEnd::port("R1", Port::Out), NetEnd::junction("DJ2"))
        .add_link("D5", NetEnd::port("R2", Port::Out), NetEnd::junction("DJ2"))
        .add_link("D6", NetEnd::junction("DJ2"), NetEnd::port("C1", Port::In));
    net
}

#[test]
fn the_air_solve_gives_what_flow_solve_flows_and_solve_thermal_give_on_the_same_network() {
    let g = validate_network(&rc_n_network()).unwrap();
    // The room flow rule, written out here: m = Q / (cp (T_room - T_supply)).
    let mut m = vec![0.0; g.components.len()];
    m[g.component_index("R1").unwrap()] = 24_000.0 / (CP * (75.0 - 55.0));
    m[g.component_index("R2").unwrap()] = 12_000.0 / (CP * (72.0 - 55.0));
    let flow = solve_flows(&g, &m).unwrap();
    let thermal = solve_thermal(&g, &flow).unwrap();

    let s = solve("rc-n.json");
    for id in ["D1", "D2", "D3", "D4", "D5", "D6"] {
        let p = g.pipe_index(id).unwrap();
        let (dm, _, dt, _) = duct(&s, id);
        near(dm, flow.pipe_flow[p], 1e-12);
        assert!((dt - thermal.pipe_temp[p]).abs() < 1e-9, "{id}");
    }
    for id in ["DJ1", "DJ2"] {
        let j = g.junction_index(id).unwrap();
        let (jm, jt) = junction(&s, id);
        near(jm, flow.junction_flow[j], 1e-12);
        assert!((jt - thermal.pipe_temp[g.junctions[j].outlets[0]]).abs() < 1e-9);
    }
}

fn rust_sources() -> Vec<(String, String)> {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut out: Vec<_> = fs::read_dir(&src)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "rs"))
        .map(|p| {
            (
                p.file_name().unwrap().to_str().unwrap().to_owned(),
                fs::read_to_string(&p).unwrap(),
            )
        })
        .collect();
    out.sort();
    out
}

#[test]
fn there_is_no_air_specific_copy_of_the_solver() {
    let sources = rust_sources();
    // One definition of each solver function in the whole engine.
    for needle in ["fn solve_flows(", "fn solve_thermal(", "fn iterate("] {
        let homes: Vec<&str> = sources
            .iter()
            .filter(|(_, t)| t.contains(needle))
            .map(|(n, _)| n.as_str())
            .collect();
        assert_eq!(homes.len(), 1, "{needle} is defined in {homes:?}");
    }
    let text = |name: &str| {
        &sources
            .iter()
            .find(|(n, _)| n == name)
            .unwrap_or_else(|| panic!("{name}"))
            .1
    };
    // The outer iteration calls them, whatever the medium is.
    let solve_rs = text("solve.rs");
    assert!(solve_rs.contains("flow::solve_flows("));
    assert!(solve_rs.contains("thermal::solve_thermal("));
    // system.rs runs the air network through that iteration and defines no
    // solver of its own.
    let system_rs = text("system.rs");
    assert!(system_rs.contains("solve::iterate_or_reverse("));
    assert!(system_rs.contains("orient::analyze_network("));
    assert!(system_rs.contains("validate::validate_network("));
    for banned in [
        "linalg::",
        "fn solve_flows",
        "fn solve_thermal",
        "fn iterate",
    ] {
        assert!(!system_rs.contains(banned), "system.rs contains `{banned}`");
    }
}

#[test]
fn the_fixtures_of_this_card_are_valid_v3_documents_with_the_reference_inputs() {
    let all: BTreeSet<String> = fs::read_dir(examples().join("valid"))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    for name in ["rc-r1.json", "rc-r2.json", "rc-n.json"] {
        assert!(all.contains(name), "{name}");
        let d = drawing(&fixture(name));
        assert_eq!(d.version, 3);
    }
    let n = drawing(&fixture("rc-n.json"));
    let loads: Vec<(f64, f64)> = n
        .rooms
        .iter()
        .map(|r| (r.parameters.load_btu_hr, r.parameters.setpoint_f))
        .collect();
    assert_eq!(loads, [(24000.0, 75.0), (12000.0, 72.0)]);
    assert_eq!((n.duct_nodes.len(), n.ducts.len()), (2, 6));
}
