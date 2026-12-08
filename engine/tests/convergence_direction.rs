//! V2.1-T16 tests: a sensed stream's direction judged at convergence
//! (`docs/PLAN.md` 67.10.11; SPEC R19.4, R19.5).
//!
//! - AC2: RC-V19 (the parallel-then-return layout whose Transfer branch the
//!   seeded first pass shows backwards) is `ok` with the 67.6 values.
//! - AC3: the water analogue, `near_balanced` with X replaced by a boiler.
//! - AC4: a reversed source that converges reversed quotes its converged
//!   flows.
//! - AC6: one shared stage-4 loop, and no per-kind reversal code.
//! - AC8: order independence.
//!
//! The gate cases G1 to G8 of the spike are recorded in
//! `docs/tasks/t_cb2685ee/SPIKE.md`; most of them are existing tests
//! (`series_rooms.rs`, `proxy_rule.rs`, `direction.rs`, `golden.rs`).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::drawing::{AirflowMode, Drawing, parse_drawing};
use fluid_engine::model::SystemDescription;
use fluid_engine::result::{
    CalculationResult, Direction, Issue, IssueCode, ObjectResult, RoomResult, Status,
};
use fluid_engine::system::{self, AirSolution};
use fluid_engine::{calculate_json, calculate_traced, parse_system, water};
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn examples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3")
}

fn fixture(dir: &str, name: &str) -> Value {
    let path = examples().join(dir).join(name);
    serde_json::from_str(&fs::read_to_string(&path).unwrap_or_else(|e| panic!("{name}: {e}")))
        .unwrap()
}

fn drawing(v: &Value) -> Drawing {
    parse_drawing(&v.to_string()).unwrap_or_else(|i| panic!("{}", i.message))
}

fn solved(v: &Value) -> AirSolution {
    system::solve_air(&drawing(v)).unwrap_or_else(|e| panic!("{e:#?}"))
}

fn errors_of(v: &Value) -> Vec<Issue> {
    system::solve_air(&drawing(v)).expect_err("expected air errors")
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

fn duct(s: &AirSolution, id: &str) -> (f64, Direction) {
    match &s.results[id] {
        ObjectResult::Duct(d) => (d.mass_flow_lb_hr, d.direction),
        other => panic!("{id}: {other:?}"),
    }
}

fn h(t: f64) -> f64 {
    water::enthalpy_btu_lb(t).unwrap()
}

// ---------------------------------------------------------------------------
// AC2: RC-V19
// ---------------------------------------------------------------------------

fn rc_v19() -> Value {
    fixture("valid", "rc-v19-transfer-branch-seed-reversed.json")
}

#[test]
fn rc_v19_a_transfer_branch_that_is_backwards_at_the_seed_is_ok() {
    let s = solved(&rc_v19());
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let (r1, r2, r3) = (room(&s, "R1"), room(&s, "R2"), room(&s, "R3"));
    near(r1.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r2.mass_flow_lb_hr, 6242.743539, 1e-6);
    near(r3.mass_flow_lb_hr, 1248.548708, 1e-6);
    assert_eq!(r3.airflow_mode, AirflowMode::Transfer);
    // R3 returns 61.67 F against its 62 F setpoint: a miss of 0.333, no warning.
    near(r3.return_temp_f, 61.66666667, 1e-6);
    near(r2.supply_temp_f, 64.33333333, 1e-6);
    let c = &s.coils["C1"];
    near(c.load_btu_hr, 30000.0, 1e-6);
    near(c.air_mass_flow_lb_hr, 6242.743539, 1e-6);
    // R3's two ducts (D4 DJ1 to R3, D5 R3 to DJ2) run as drawn.
    for d in ["D4", "D5"] {
        let (flow, dir) = duct(&s, d);
        near(flow, 1248.548708, 1e-6);
        assert_eq!(dir, Direction::AToB, "{d}");
    }
}

#[test]
fn rc_v19_through_calculate_json_reaches_the_interim_coil_error_not_reverse_flow() {
    // Orientation does not refuse it: the air solve succeeds and only the
    // interim error on the Air side coil (59.4) is left.
    let r = calculate_json(&rc_v19().to_string());
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert!(r.results.is_empty());
    assert!(!r.errors.is_empty());
    assert!(
        r.errors
            .iter()
            .all(|e| e.code != IssueCode::ReverseFlow && e.code != IssueCode::ZeroFlow),
        "{:?}",
        r.errors
    );
}

#[test]
fn the_rc_v19_fixture_has_the_67_6_inputs() {
    let v = rc_v19();
    let rooms: Vec<(String, f64, f64)> = v["rooms"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            (
                r["id"].as_str().unwrap().to_owned(),
                r["parameters"]["load_btu_hr"].as_f64().unwrap(),
                r["parameters"]["setpoint_f"].as_f64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        rooms,
        [
            ("R1".to_owned(), 12000.0, 65.0),
            ("R2".to_owned(), 16000.0, 75.0),
            ("R3".to_owned(), 2000.0, 62.0)
        ]
    );
    let ends: Vec<String> = v["ducts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| {
            let end = |e: &Value| match e["port"].as_str() {
                Some(p) => format!("{}.{p}", e["id"].as_str().unwrap()),
                None => e["id"].as_str().unwrap().to_owned(),
            };
            format!(
                "{} {} {}",
                d["id"].as_str().unwrap(),
                end(&d["a"]),
                end(&d["b"])
            )
        })
        .collect();
    assert_eq!(
        ends,
        [
            "D1 C1.out DJ1",
            "D2 DJ1 R1.in",
            "D3 R1.out DJ2",
            "D4 DJ1 R3.in",
            "D5 R3.out DJ2",
            "D6 DJ2 R2.in",
            "D7 R2.out C1.in"
        ]
    );
    assert_eq!(v["rooms"][2]["parameters"]["airflow_mode"], "transfer");
    // The chiller and the coil are those of rc-n.json.
    let n = fixture("valid", "rc-n.json");
    assert_eq!(v["components"], n["components"]);
    assert_eq!(v["pipes"], n["pipes"]);
}

// ---------------------------------------------------------------------------
// Water documents (version 2)
// ---------------------------------------------------------------------------

fn boiler(id: &str, t: f64) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": t}})
}

fn coil(id: &str, load: f64, dt: f64) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": "heating"}})
}

fn node(id: &str) -> Value {
    json!({"id": id, "position": {"x": 0, "y": 0}})
}

fn end(spec: &str) -> Value {
    match spec.split_once('.') {
        Some((id, port)) => json!({"id": id, "port": port}),
        None => json!({"id": spec}),
    }
}

fn pipe(id: &str, a: &str, b: &str) -> Value {
    json!({"id": id, "a": end(a), "b": end(b),
           "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
}

fn doc(components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
    json!({"version": 2, "components": components, "nodes": nodes, "pipes": pipes})
}

/// The injection loop of `direction.rs`: B1 feeds J1, C1 runs J1 to J2, C2
/// runs J2 to J1, and B1 takes its return from J2.
fn injection_loop(c1_load: f64, c2_load: f64) -> Value {
    doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", c1_load, 20.0),
            coil("C2", c2_load, 10.0),
        ],
        vec![node("J1"), node("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.in"),
            pipe("P3", "C1.out", "J2"),
            pipe("P4", "J2", "B1.in"),
            pipe("P5", "J2", "C2.in"),
            pipe("P6", "C2.out", "J1"),
        ],
    )
}

/// `direction.rs`'s `near_balanced` with its cross pipe X replaced by a boiler
/// B2 at 180 F, drawn Ja to B2 to Jb (`XA` Ja to B2.in, `XB` B2.out to Jb).
fn analogue() -> Value {
    let (r180, r160) = (h(180.0) - h(160.0), h(160.0) - h(140.0));
    let q2 = 40_000.0;
    let q3 = q2 * (1.0 + r160 / r180) / 2.0;
    doc(
        vec![
            boiler("B1", 180.0),
            boiler("B2", 180.0),
            coil("C1", 60_000.0, 20.0),
            coil("C2", q2, 20.0),
            coil("C3", q3, 20.0),
        ],
        vec![node("J1"), node("J2"), node("Ja"), node("Jb")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.in"),
            pipe("P3", "C1.out", "Ja"),
            pipe("P4", "J1", "C2.in"),
            pipe("P5", "C2.out", "Jb"),
            pipe("P6", "Ja", "J2"),
            pipe("P7", "Jb", "C3.in"),
            pipe("P8", "C3.out", "J2"),
            pipe("P9", "J2", "B1.in"),
            pipe("XA", "Ja", "B2.in"),
            pipe("XB", "B2.out", "Jb"),
        ],
    )
}

fn pipe_of<'a>(r: &'a CalculationResult, id: &str) -> &'a fluid_engine::result::PipeResult {
    match r.results.get(id) {
        Some(ObjectResult::Pipe(p)) => p,
        other => panic!("{id}: {other:?}"),
    }
}

/// Mass is conserved at every junction (1e-9), by the reported directions.
fn assert_conserved(d: &Value, r: &CalculationResult) {
    let desc: SystemDescription = parse_system(&d.to_string()).unwrap();
    let mut net: BTreeMap<&str, f64> = BTreeMap::new();
    let mut gross: BTreeMap<&str, f64> = BTreeMap::new();
    for p in &desc.pipes {
        let res = pipe_of(r, &p.id);
        let (a, b) = (p.a.as_ref().unwrap(), p.b.as_ref().unwrap());
        let (up, down) = match res.direction {
            Direction::AToB => (a, b),
            Direction::BToA => (b, a),
        };
        *net.entry(up.id.as_str()).or_default() -= res.mass_flow_lb_hr;
        *net.entry(down.id.as_str()).or_default() += res.mass_flow_lb_hr;
        *gross.entry(up.id.as_str()).or_default() += res.mass_flow_lb_hr;
    }
    for j in &desc.nodes {
        let scale = gross[j.id.as_str()].max(1.0);
        assert!(
            net[j.id.as_str()].abs() <= 1e-9 * scale,
            "junction {}: imbalance {}",
            j.id,
            net[j.id.as_str()]
        );
    }
}

#[test]
fn the_water_analogue_seed_flows_put_the_boiler_backwards_and_it_still_solves() {
    // The seed flows: both coils at 180 F, so C3 needs q3 / r180 < q2 / r180
    // and B2 would have to run Jb to Ja.
    let (r180, r160) = (h(180.0) - h(160.0), h(160.0) - h(140.0));
    let q2 = 40_000.0;
    let q3 = q2 * (1.0 + r160 / r180) / 2.0;
    assert!(q3 / r180 < q2 / r180, "the seed flows put B2 backwards");
    // With B2 reversed C3's inlet is C2's 160 F outlet, so C3 needs q3 / r160,
    // which is more than C2's q2 / r180: B2 flips forward.
    assert!(q3 / r160 > q2 / r180);

    let d = analogue();
    let desc = parse_system(&d.to_string()).unwrap();
    let (r, reorientations) = calculate_traced(&desc, 50);
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    assert!(
        (1..=2).contains(&reorientations),
        "re-orientations: {reorientations}"
    );
    for id in ["XA", "XB"] {
        let p = pipe_of(&r, id);
        assert_eq!(p.direction, Direction::AToB, "{id}");
        assert!(p.mass_flow_lb_hr > 0.0, "{id}");
    }
    assert_conserved(&d, &r);
    // The same through the public entry point.
    let r2 = calculate_json(&d.to_string());
    assert_eq!(r2.status, Status::Ok, "{:?}", r2.errors);
    assert_eq!(
        serde_json::to_value(&r2).unwrap(),
        serde_json::to_value(&r).unwrap()
    );
}

// ---------------------------------------------------------------------------
// AC4: a reversed source that converges reversed
// ---------------------------------------------------------------------------

/// The converged reversed state of the injection loop (C1 20,000 BTU/hr at
/// dT 20, C2 30,000 at dT 10), by a fixed-point iteration. B1 delivers 180 F
/// water at its `in` port into J2; J1 is C2's outlet; J2 mixes C1's outlet
/// with B1's flow. Returns (C2 - C1, C2, C1) in lb/hr.
fn converged_reversed_state() -> (f64, f64, f64) {
    let (mut t_j1, mut t_j2) = (150.0_f64, 160.0_f64);
    let (mut m1, mut m2) = (0.0, 0.0);
    for _ in 0..200 {
        m1 = 20_000.0 / (h(t_j1) - h(t_j1 - 20.0));
        m2 = 30_000.0 / (h(t_j2) - h(t_j2 - 10.0));
        let m_b = m2 - m1;
        t_j1 = t_j2 - 10.0;
        let h_j2 = (m1 * h(t_j1 - 20.0) + m_b * h(180.0)) / m2;
        t_j2 = water::temperature_from_enthalpy_f(h_j2).unwrap();
    }
    (m2 - m1, m2, m1)
}

/// The three numbers of the 67.10.3 sentence, in order.
fn quoted(message: &str) -> (f64, f64, f64) {
    let number_before = |marker: &str| -> f64 {
        let end = message.find(marker).unwrap_or_else(|| panic!("{message}"));
        let start = message[..end]
            .rfind(|c: char| !(c.is_ascii_digit() || c == '.'))
            .map_or(0, |i| i + 1);
        message[start..end].parse().unwrap()
    };
    (
        number_before(" lb/hr to run backwards"),
        number_before(" lb/hr out but"),
        number_before(" lb/hr in, and"),
    )
}

#[test]
fn a_reversed_source_that_converges_reversed_quotes_its_converged_flows() {
    let d = injection_loop(20_000.0, 30_000.0);
    let r = calculate_json(&d.to_string());
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty());
    assert_eq!(r.errors.len(), 2, "{:#?}", r.errors);
    let ids: Vec<&str> = r
        .errors
        .iter()
        .map(|e| e.object_id.as_deref().unwrap())
        .collect();
    assert_eq!(ids, ["P1", "P4"]);
    let (need, out, inn) = converged_reversed_state();
    assert!(need > 1000.0 && need < 3000.0, "{need}");
    for e in &r.errors {
        assert_eq!(e.code, IssueCode::ReverseFlow);
        assert_eq!(e.field, None);
        assert_eq!(e.related_ids, ["B1"]);
        assert!(e.message.contains("backwards"), "{}", e.message);
        assert!(
            e.message.contains(
                "through Boiler B1 (out port to in port). At junction J2, where \
                                this pipe's stream starts, the other pipes take "
            ),
            "{}",
            e.message
        );
        let (q_need, q_out, q_in) = quoted(&e.message);
        for (got, want, what) in [
            (q_need, need, "need"),
            (q_out, out, "out"),
            (q_in, inn, "in"),
        ] {
            assert!(
                (got - want).abs() <= 0.0015,
                "{what}: quoted {got}, converged {want}: {}",
                e.message
            );
        }
        assert!((q_out - q_in - q_need).abs() <= 0.002, "{}", e.message);
    }
}

// ---------------------------------------------------------------------------
// AC6: one loop, no per-kind reversal code
// ---------------------------------------------------------------------------

fn src(name: &str) -> String {
    fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join(name))
        .unwrap()
        .replace("\r\n", "\n")
}

/// The code of `text` before its unit tests, without comment lines.
fn code_only(text: &str) -> String {
    let body = text.split("#[cfg(test)]").next().unwrap();
    body.lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn there_is_one_stage_4_loop_and_both_media_call_it() {
    let loop_module = src("stage4.rs");
    assert!(loop_module.contains("pub(crate) const MAX_REORIENTATIONS"));
    assert!(loop_module.contains("pub(crate) fn run<"));
    let mut homes = 0;
    for entry in fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("src")).unwrap() {
        let path = entry.unwrap().path();
        let text = fs::read_to_string(&path).unwrap();
        homes += text.matches("const MAX_REORIENTATIONS").count();
    }
    assert_eq!(homes, 1, "MAX_REORIENTATIONS is defined once");
    for name in ["lib.rs", "system.rs"] {
        let code = code_only(&src(name));
        for banned in ["MAX_REORIENTATIONS", "IssueCode::ReverseFlow", "orient("] {
            assert!(
                !code.contains(banned),
                "{name} holds stage-4 logic of its own: `{banned}`"
            );
        }
        assert!(
            code.contains("stage4::run("),
            "{name} does not call the loop"
        );
    }
}

#[test]
fn the_directed_builders_reverse_by_the_orientation_and_name_no_kind() {
    // Each builder swaps the ports of the components the orientation marks
    // reversed. The swap names no component kind and no `ComponentData`.
    for (name, from, to) in [
        ("lib.rs", "let reversed_ids", "v1::SystemDescription {"),
        (
            "system.rs",
            "let reversed_ids",
            "    Network {\n        medium",
        ),
    ] {
        let text = src(name);
        let start = text.find(from).unwrap_or_else(|| panic!("{name}: {from}"));
        let stop = start
            + text[start..]
                .find(to)
                .unwrap_or_else(|| panic!("{name}: {to}"));
        let block = &text[start..stop];
        assert!(
            block.contains("Port::In") && block.contains("Port::Out"),
            "{name}"
        );
        for kind in [
            "ComponentData",
            "Component::",
            "C::",
            "Boiler",
            "Chiller",
            "Coil",
            "Room",
            "Transfer",
            "AirflowMode",
        ] {
            assert!(!block.contains(kind), "{name}: the reversal names `{kind}`");
        }
    }
    // The orientation decides what is reversed by the stream kind (a role),
    // never by a component kind.
    let orient = code_only(&src("orient.rs"));
    let follow = &orient[orient.find("let against").unwrap()..];
    let follow = &follow[..follow.find("Ok(Oriented").unwrap()];
    for kind in ["ComponentData", "is_transfer()", "AirflowMode"] {
        assert!(!follow.contains(kind), "orient.rs reversal names `{kind}`");
    }
}

// ---------------------------------------------------------------------------
// AC8: order independence
// ---------------------------------------------------------------------------

/// `v` with each of `arrays` reversed (`how` 0) or rotated by `how`.
fn shuffled(v: &Value, arrays: &[&str], how: usize) -> Value {
    let mut v = v.clone();
    for array in arrays {
        let a = v[*array].as_array_mut().unwrap();
        if how == 0 {
            a.reverse();
        } else if !a.is_empty() {
            let k = how % a.len();
            a.rotate_left(k);
        }
    }
    v
}

/// `v` with the ends of every element of `array` swapped (and its route
/// reversed).
fn swapped(v: &Value, array: &str) -> Value {
    let mut v = v.clone();
    for p in v[array].as_array_mut().unwrap() {
        let (a, b) = (p["a"].take(), p["b"].take());
        p["a"] = b;
        p["b"] = a;
        if let Some(r) = p.get_mut("route").and_then(Value::as_array_mut) {
            r.reverse();
        }
    }
    v
}

fn without_directions(v: &mut Value) {
    match v {
        Value::Object(m) => {
            m.remove("direction");
            m.values_mut().for_each(without_directions);
        }
        Value::Array(a) => a.iter_mut().for_each(without_directions),
        _ => {}
    }
}

fn flipped(d: &Value) -> Value {
    json!(if d == "a_to_b" { "b_to_a" } else { "a_to_b" })
}

#[test]
fn rc_v19_is_the_same_under_shuffled_records_and_swapped_ends() {
    let arrays = ["rooms", "duct_nodes", "ducts"];
    let base = rc_v19();
    let want = solved(&base);
    let want_json = serde_json::to_value(&want.results).unwrap();
    let mut want_nodir = want_json.clone();
    without_directions(&mut want_nodir);
    for how in 0..3 {
        let got = solved(&shuffled(&base, &arrays, how));
        assert_eq!(got, want, "shuffled {how}");
    }
    // Swapped duct ends: identical numbers, every duct direction flips.
    let got = solved(&swapped(&base, "ducts"));
    let got_json = serde_json::to_value(&got.results).unwrap();
    let mut got_nodir = got_json.clone();
    without_directions(&mut got_nodir);
    assert_eq!(got_nodir, want_nodir);
    assert_eq!(got.warnings, want.warnings);
    for id in ["D1", "D2", "D3", "D4", "D5", "D6", "D7"] {
        assert_eq!(
            got_json[id]["direction"],
            flipped(&want_json[id]["direction"]),
            "{id}"
        );
    }
}

#[test]
fn the_water_analogue_is_the_same_under_shuffled_records_and_swapped_ends() {
    let arrays = ["components", "nodes", "pipes"];
    let base = analogue();
    let want = calculate_json(&base.to_string());
    assert_eq!(want.status, Status::Ok, "{:?}", want.errors);
    let want_json = serde_json::to_value(&want).unwrap();
    let mut want_nodir = want_json.clone();
    without_directions(&mut want_nodir);
    for how in 0..3 {
        let got = calculate_json(&shuffled(&base, &arrays, how).to_string());
        assert_eq!(
            serde_json::to_value(&got).unwrap(),
            want_json,
            "shuffled {how}"
        );
    }
    let got = serde_json::to_value(calculate_json(&swapped(&base, "pipes").to_string())).unwrap();
    let mut got_nodir = got.clone();
    without_directions(&mut got_nodir);
    assert_eq!(got_nodir, want_nodir);
    for id in ["P1", "XA", "XB", "P6"] {
        assert_eq!(
            got["results"][id]["direction"],
            flipped(&want_json["results"][id]["direction"]),
            "{id}"
        );
    }
}

#[test]
fn the_injection_loop_gives_the_same_issues_in_every_record_order() {
    let arrays = ["components", "nodes", "pipes"];
    let base = injection_loop(20_000.0, 30_000.0);
    let want = calculate_json(&base.to_string());
    assert_eq!(want.status, Status::Invalid);
    for how in 0..3 {
        let got = calculate_json(&shuffled(&base, &arrays, how).to_string());
        assert_eq!(got.errors, want.errors, "shuffled {how}");
    }
    let got = calculate_json(&swapped(&base, "pipes").to_string());
    assert_eq!(got.errors, want.errors, "swapped ends");
}

// ---------------------------------------------------------------------------
// The RC-V17 fallback and the unchanged cases (G3, G6)
// ---------------------------------------------------------------------------

#[test]
fn rc_v17_has_no_steady_state_reversed_so_it_keeps_the_two_t15_messages() {
    let v = fixture("engine-invalid", "rc-v17-room-pulls-air-backwards.json");
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 2, "{errors:#?}");
    for (e, id) in errors.iter().zip(["D6", "D7"]) {
        assert_eq!(e.code, IssueCode::ReverseFlow);
        assert_eq!(e.object_id.as_deref(), Some(id));
        assert_eq!(e.related_ids, ["R3"]);
        assert!(
            e.message.starts_with(&format!(
                "Duct {id}: the real flows need 1248.549 lb/hr to run backwards through Room R3"
            )),
            "{}",
            e.message
        );
        assert!(
            e.message
                .contains("take 6242.744 lb/hr out but bring only 4994.195 lb/hr in"),
            "{}",
            e.message
        );
    }
}
