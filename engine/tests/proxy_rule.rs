//! V2.1-T17 tests: the general orientation proxy (`docs/PLAN.md` 67.10.10;
//! SPEC R19.1, R19.4, R19.5; owner decision Q-V2.1-14 (b)).
//!
//! Every orientation proxy is the load's own seed flow, computed by the one
//! function the iteration's seed step also calls.
//!
//! - AC1: example R solves as in v1 (v1 and v2 forms, X drawn both ways).
//! - AC2: R0 stays `zero_flow`; the boiler variants.
//! - AC3: RC-V20 (equal room loads) solves, with one warning.
//! - AC5: the rule-failure precedence.
//! - AC7: no proxy formula per kind (source-text test).
//! - AC8: goldens unchanged (`golden.rs`), order independence.
//!
//! (AC4, the T15 cases, is `series_rooms.rs` itself; AC6, proxy = seed step
//! bit for bit, is the unit test `system::proxy_tests`.)

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::drawing::{Drawing, parse_drawing};
use fluid_engine::result::{
    CalculationResult, Direction, Issue, IssueCode, ObjectResult, RoomResult, Status,
};
use fluid_engine::system::{self, AirSolution};
use fluid_engine::{calculate_json, calculate_traced, parse_system};
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn example(dir: &str, name: &str) -> Value {
    let path = root().join("schema/examples").join(dir).join(name);
    serde_json::from_str(&fs::read_to_string(&path).unwrap_or_else(|e| panic!("{name}: {e}")))
        .unwrap()
}

#[track_caller]
fn near(got: f64, want: f64, rel: f64) {
    assert!(
        (got - want).abs() <= rel * want.abs().max(1e-300),
        "got {got}, want {want} (relative tolerance {rel})"
    );
}

/// The solved X flow of example R in v1 (P2-T2 engine, PLAN 15.2).
const X_FLOW: f64 = 4.640771319312989;

/// Builds example R (and its variants) in version `v` form (1 or 2).
#[derive(Clone, Copy)]
struct Doc {
    v: i64,
}

impl Doc {
    fn boiler(self, id: &str, t: f64) -> Value {
        json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
               "parameters": {"supply_temp_f": t}})
    }

    fn coil(self, id: &str, load: f64, dt: f64) -> Value {
        json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
               "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": "heating"}})
    }

    fn node(self, id: &str) -> Value {
        json!({"id": id, "position": {"x": 0, "y": 0}})
    }

    fn end(spec: &str) -> Value {
        match spec.split_once('.') {
            Some((id, port)) => json!({"id": id, "port": port}),
            None => json!({"id": spec}),
        }
    }

    fn pipe(self, id: &str, a: &str, b: &str) -> Value {
        if self.v == 1 {
            json!({"id": id, "from": Self::end(a), "to": Self::end(b)})
        } else {
            json!({"id": id, "a": Self::end(a), "b": Self::end(b),
                   "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
        }
    }

    /// Example R: B1 at 180 F; `B1.out → Ja`; `Ja → C1 → Jr`;
    /// `Ja → C2 → Jb → C3 → Jr`; `Jr → B1.in`; and the cross connection
    /// between Ja and Jb. C1 is 60,000 BTU/hr at dT 20, C2 40,000 at dT 20 and
    /// C3 is `c3` = (load, dT). `x` says how the cross connection is drawn.
    fn r(self, c3: (f64, f64), cross: Cross) -> Value {
        let mut components = vec![
            self.boiler("B1", 180.0),
            self.coil("C1", 60000.0, 20.0),
            self.coil("C2", 40000.0, 20.0),
            self.coil("C3", c3.0, c3.1),
        ];
        let mut pipes = vec![
            self.pipe("P1", "B1.out", "Ja"),
            self.pipe("P2", "Ja", "C1.in"),
            self.pipe("P3", "C1.out", "Jr"),
            self.pipe("P4", "Ja", "C2.in"),
            self.pipe("P5", "C2.out", "Jb"),
            self.pipe("P6", "Jb", "C3.in"),
            self.pipe("P7", "C3.out", "Jr"),
            self.pipe("P8", "Jr", "B1.in"),
        ];
        match cross {
            Cross::XJaJb => pipes.push(self.pipe("X", "Ja", "Jb")),
            Cross::XJbJa => pipes.push(self.pipe("X", "Jb", "Ja")),
            Cross::Boiler => {
                components.push(self.boiler("B2", 180.0));
                pipes.push(self.pipe("Q1", "Ja", "B2.in"));
                pipes.push(self.pipe("Q2", "B2.out", "Jb"));
            }
        }
        json!({"version": self.v, "components": components,
               "nodes": [self.node("Ja"), self.node("Jb"), self.node("Jr")],
               "pipes": pipes})
    }
}

#[derive(Clone, Copy)]
enum Cross {
    XJaJb,
    XJbJa,
    /// X replaced by a boiler B2 at 180 F (`Ja → B2.in`, `B2.out → Jb`).
    Boiler,
}

const R_C3: (f64, f64) = (80000.0, 40.0);
const R0_C3: (f64, f64) = (40000.0, 20.0);

fn run(d: &Value) -> CalculationResult {
    calculate_json(&d.to_string())
}

fn pipe_of<'a>(r: &'a CalculationResult, id: &str) -> &'a fluid_engine::result::PipeResult {
    match r.results.get(id) {
        Some(ObjectResult::Pipe(p)) => p,
        other => panic!("{id}: not a pipe result: {other:?}"),
    }
}

/// The result with every `direction` removed: the numbers that must not
/// depend on how the drawing was written.
fn numbers(r: &CalculationResult) -> Value {
    fn strip(v: &mut Value) {
        match v {
            Value::Object(m) => {
                m.remove("direction");
                m.values_mut().for_each(strip);
            }
            Value::Array(a) => a.iter_mut().for_each(strip),
            _ => {}
        }
    }
    let mut v = serde_json::to_value(r).unwrap();
    strip(&mut v);
    v
}

fn assert_exactly(errors: &[Issue], code: IssueCode, objects: &[&str], what: &str) {
    let got: Vec<(IssueCode, Option<&str>)> = errors
        .iter()
        .map(|e| (e.code, e.object_id.as_deref()))
        .collect();
    let want: Vec<(IssueCode, Option<&str>)> = objects.iter().map(|&o| (code, Some(o))).collect();
    assert_eq!(got, want, "{what}: {errors:#?}");
}

// ---------------------------------------------------------------------------
// AC1: example R solves as in v1
// ---------------------------------------------------------------------------

#[test]
fn example_r_solves_as_in_v1_with_no_re_orientation() {
    let mut solutions: Vec<(String, CalculationResult)> = Vec::new();
    for v in [1, 2] {
        for (cross, drawn) in [(Cross::XJaJb, "Ja to Jb"), (Cross::XJbJa, "Jb to Ja")] {
            let d = Doc { v }.r(R_C3, cross);
            let desc = parse_system(&d.to_string()).unwrap();
            let (r, reorientations) = calculate_traced(&desc, 50);
            let what = format!("R v{v}, X drawn {drawn}");
            assert_eq!(r.status, Status::Ok, "{what}: {:#?}", r.errors);
            assert_eq!(reorientations, 0, "{what}");
            let x = pipe_of(&r, "X");
            near(x.mass_flow_lb_hr, X_FLOW, 1e-9);
            // The water runs Ja to Jb whichever way X is drawn.
            let want = match cross {
                Cross::XJaJb => Direction::AToB,
                _ => Direction::BToA,
            };
            assert_eq!(x.direction, want, "{what}");
            solutions.push((what, r));
        }
    }
    // The v1 and v2 forms, and both ways of drawing X, give the same numbers.
    let (first_what, first) = &solutions[0];
    let want = numbers(first);
    for (what, r) in &solutions[1..] {
        let got = numbers(r);
        assert_same(&want, &got, 1e-12, &format!("{what} vs {first_what}"));
    }
}

/// Two result documents with the same structure and floats within `rel`.
#[track_caller]
fn assert_same(a: &Value, b: &Value, rel: f64, what: &str) {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => {
            let (x, y) = (x.as_f64().unwrap(), y.as_f64().unwrap());
            assert!(
                (x - y).abs() <= rel * x.abs().max(y.abs()).max(1e-300),
                "{what}: {x} vs {y}"
            );
        }
        (Value::Object(x), Value::Object(y)) => {
            assert_eq!(
                x.keys().collect::<Vec<_>>(),
                y.keys().collect::<Vec<_>>(),
                "{what}"
            );
            for (k, v) in x {
                assert_same(v, &y[k], rel, &format!("{what}.{k}"));
            }
        }
        (Value::Array(x), Value::Array(y)) => {
            assert_eq!(x.len(), y.len(), "{what}");
            for (i, (p, q)) in x.iter().zip(y).enumerate() {
                assert_same(p, q, rel, &format!("{what}[{i}]"));
            }
        }
        _ => assert_eq!(a, b, "{what}"),
    }
}

// ---------------------------------------------------------------------------
// AC2: R0 and the boiler variants
// ---------------------------------------------------------------------------

#[test]
fn r0_stays_zero_flow_on_x_only() {
    for v in [1, 2] {
        for cross in [Cross::XJaJb, Cross::XJbJa] {
            let r = run(&Doc { v }.r(R0_C3, cross));
            assert_eq!(r.status, Status::Invalid, "v{v}");
            assert!(r.results.is_empty());
            assert_exactly(&r.errors, IssueCode::ZeroFlow, &["X"], &format!("R0 v{v}"));
            assert_eq!(r.errors[0].field, None);
        }
    }
}

#[test]
fn r_with_x_replaced_by_a_boiler_solves_and_b2_carries_xs_flow() {
    for v in [1, 2] {
        let r = run(&Doc { v }.r(R_C3, Cross::Boiler));
        assert_eq!(r.status, Status::Ok, "v{v}: {:#?}", r.errors);
        for p in ["Q1", "Q2"] {
            let pipe = pipe_of(&r, p);
            assert_eq!(pipe.direction, Direction::AToB, "v{v} {p}");
            near(pipe.mass_flow_lb_hr, X_FLOW, 1e-9);
        }
    }
}

#[test]
fn r0_with_a_boiler_gives_zero_flow_on_both_b2_pipes() {
    for v in [1, 2] {
        let r = run(&Doc { v }.r(R0_C3, Cross::Boiler));
        assert_eq!(r.status, Status::Invalid, "v{v}");
        assert_exactly(&r.errors, IssueCode::ZeroFlow, &["Q1", "Q2"], "R0 with B2");
    }
}

// ---------------------------------------------------------------------------
// AC3: RC-V20
// ---------------------------------------------------------------------------

fn air(v: &Value) -> Drawing {
    parse_drawing(&v.to_string()).unwrap_or_else(|i| panic!("{}", i.message))
}

fn solved(v: &Value) -> AirSolution {
    system::solve_air(&air(v)).unwrap_or_else(|e| panic!("{e:#?}"))
}

fn room(s: &AirSolution, id: &str) -> RoomResult {
    match &s.results[id] {
        ObjectResult::Room(r) => r.clone(),
        other => panic!("{id}: {other:?}"),
    }
}

/// RC-V20 as the plan defines it: RC-V16 with R2 Calculated cooling 12,000 @ 85.
fn rc_v20_from_rc_v16() -> Value {
    let mut v = example("v3/valid", "rc-v16-transfer-branch-forward.json");
    let rooms = v["rooms"].as_array_mut().unwrap();
    let r2 = rooms.iter_mut().find(|r| r["id"] == "R2").unwrap();
    assert_eq!(r2["parameters"]["load_btu_hr"], 16000);
    r2["parameters"]["load_btu_hr"] = json!(12000);
    v
}

const RC_V20_WARNING: &str = "Room R3: in Transfer mode it takes 550.5 CFM from its duct stream \
    and reaches 66.7 F, not its 68.0 F setpoint. To reach the setpoint, lower the airflow of its \
    duct stream or raise the supply air temperature.";

#[track_caller]
fn assert_rc_v20(s: &AirSolution) {
    let (r1, r2, r3) = (room(s, "R1"), room(s, "R2"), room(s, "R3"));
    near(r1.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r2.mass_flow_lb_hr, 2497.097416, 1e-6);
    near(r2.supply_temp_f, 65.0, 1e-6);
    near(r2.cfm, 550.5079457, 1e-6);
    near(r2.return_temp_f, 85.0, 1e-6);
    near(r3.mass_flow_lb_hr, 2497.097416, 1e-6);
    near(r3.cfm, 550.5079457, 1e-6);
    near(r3.return_temp_f, 66.66666667, 1e-6);
    // R3's two ducts carry its flow forward.
    for d in ["D6", "D7"] {
        match &s.results[d] {
            ObjectResult::Duct(x) => near(x.mass_flow_lb_hr, 2497.097416, 1e-6),
            other => panic!("{d}: {other:?}"),
        }
    }
    match &s.results["DJ1"] {
        ObjectResult::DuctJunction(j) => near(j.temp_f, 75.83333333, 1e-6),
        other => panic!("{other:?}"),
    }
    let c = &s.coils["C1"];
    near(c.entering_air_temp_f, 75.83333333, 1e-6);
    near(c.load_btu_hr, 25000.0, 1e-6);
    near(c.air_cfm, 1123.749557, 1e-6);
    assert_eq!(s.warnings.len(), 1, "{:#?}", s.warnings);
    let w = &s.warnings[0];
    assert_eq!(w.code, IssueCode::RoomSetpointMissed);
    assert_eq!(w.object_id.as_deref(), Some("R3"));
    assert_eq!(w.field.as_deref(), Some("parameters.airflow_mode"));
    assert!(w.related_ids.is_empty());
    assert_eq!(w.message, RC_V20_WARNING);
}

#[test]
fn rc_v20_equal_room_loads_solves_with_one_warning() {
    assert_rc_v20(&solved(&rc_v20_from_rc_v16()));
}

#[test]
fn the_rc_v20_fixture_is_rc_v16_with_equal_loads_and_gives_the_same_result() {
    let fixture = example("v3/valid", "rc-v20-equal-room-loads.json");
    assert_eq!(fixture, rc_v20_from_rc_v16());
    assert_rc_v20(&solved(&fixture));
}

#[test]
fn the_rc_v20_fixture_is_not_refused_by_orientation() {
    // It reaches the interim error on its air side coil (59.4), as every
    // valid v3 fixture does until V2.1-T7.
    let r = run(&example("v3/valid", "rc-v20-equal-room-loads.json"));
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert!(r.errors.iter().all(|e| e.code != IssueCode::ZeroFlow
        && e.code != IssueCode::ReverseFlow
        && e.code != IssueCode::FlowUndetermined));
    assert!(
        r.errors
            .iter()
            .all(|e| e.code == IssueCode::InvalidParameter
                && e.field.as_deref() == Some("parameters.coil_type")),
        "{:#?}",
        r.errors
    );
}

// ---------------------------------------------------------------------------
// AC5: the rule-failure precedence
// ---------------------------------------------------------------------------

/// `direction.rs`'s `cross_connection` drawing, version 2.
fn cross_connection(boiler_f: f64, q: (f64, f64, f64)) -> Value {
    let b = Doc { v: 2 };
    json!({"version": 2,
    "components": [
        b.boiler("B1", boiler_f),
        b.coil("C1", q.0, 20.0),
        b.coil("C2", q.1, 20.0),
        b.coil("C3", q.2, 20.0),
    ],
    "nodes": [b.node("J1"), b.node("J2"), b.node("Ja"), b.node("Jb")],
    "pipes": [
        b.pipe("P1", "B1.out", "J1"),
        b.pipe("P2", "J1", "C1.in"),
        b.pipe("P3", "C1.out", "Ja"),
        b.pipe("P4", "J1", "C2.in"),
        b.pipe("P5", "C2.out", "Jb"),
        b.pipe("P6", "Ja", "J2"),
        b.pipe("P7", "Jb", "C3.in"),
        b.pipe("P8", "C3.out", "J2"),
        b.pipe("P9", "J2", "B1.in"),
        b.pipe("X", "Ja", "Jb"),
    ]})
}

#[test]
fn a_rule_error_at_the_seed_is_reported_by_stage_3_with_no_zero_flow() {
    // The coils would be balanced (C2 = C3), but at 40 F a heating coil of
    // dT 20 has no outlet: the rule error comes first, as the seed step says.
    let r = run(&cross_connection(40.0, (60000.0, 40000.0, 40000.0)));
    assert_eq!(r.status, Status::Invalid);
    assert_exactly(
        &r.errors,
        IssueCode::TemperatureOutOfRange,
        &["C1", "C2", "C3"],
        "precedence (a)",
    );
    for e in &r.errors {
        let id = e.object_id.as_deref().unwrap();
        assert!(
            e.message.starts_with(&format!(
                "Coil {id}: with an inlet of 40.0 F and a dT of 20 F the outlet would be 20.0 F, \
                 outside the supported "
            )) && e
                .message
                .ends_with("range. Lower the dT or change the supply temperature."),
            "{}",
            e.message
        );
        assert_eq!(e.field, None);
    }
    assert!(r.errors.iter().all(|e| e.code != IssueCode::ZeroFlow));
}

#[test]
fn a_rank_deficient_drawing_keeps_its_flow_undetermined_issues_whatever_the_rule_says() {
    let golden: Value = serde_json::from_str(
        &fs::read_to_string(
            root().join("engine/tests/golden/v2__engine-invalid__parallel-sources-header.json"),
        )
        .unwrap(),
    )
    .unwrap();
    let want = golden["errors"].clone();
    assert_eq!(want.as_array().unwrap().len(), 4);
    // The golden response is the one at 180 F; with both boilers at 40 F the
    // coil's rule refuses its seed too, and the answer must not change.
    let mut d = example("v2/engine-invalid", "parallel-sources-header.json");
    for c in d["components"].as_array_mut().unwrap() {
        if c["type"] == "boiler" {
            c["parameters"]["supply_temp_f"] = json!(40);
        }
    }
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(serde_json::to_value(&r.errors).unwrap(), want);
    assert!(
        r.errors
            .iter()
            .all(|e| e.code == IssueCode::FlowUndetermined)
    );
}

// ---------------------------------------------------------------------------
// AC7: no proxy formula per kind
// ---------------------------------------------------------------------------

/// A source file with CRLF turned into LF (a Windows checkout may have CRLF).
fn source(name: &str) -> String {
    fs::read_to_string(root().join("engine/src").join(name))
        .unwrap()
        .replace("\r\n", "\n")
}

#[test]
fn no_proxy_formula_per_kind_is_left() {
    let orient = source("orient.rs");
    assert!(!orient.contains("ROOM_PROXY_DT_F"));
    assert!(!orient.contains("USER_AIRFLOW_PROXY"));

    // The stage-3 proxy function, with its helpers, up to `orient`.
    let start = orient
        .find("pub(crate) fn proxy_flows(")
        .expect("proxy_flows");
    let end = orient[start..]
        .find("pub(crate) fn orient(")
        .map(|i| start + i)
        .expect("orient");
    let proxy = &orient[start..end];
    assert!(
        !proxy.contains("ComponentData"),
        "the proxy function matches a component kind"
    );
    assert!(
        !proxy.contains("AirflowMode"),
        "the proxy function reads a mode"
    );
    assert!(
        proxy.contains("solve::seed_flow("),
        "stage 3 must call the seed-flow function"
    );

    // One seed-flow function: defined once, called by `iterate`'s seed step
    // and by stage 3, and no flow rule is called anywhere else in stage 3.
    let solve = source("solve.rs");
    assert_eq!(solve.matches("pub(crate) fn seed_flow(").count(), 1);
    assert!(solve.contains("seed_flow(graph.medium, load_ref(graph, c), &lead, t0)"));
    assert!(solve.contains("m = plan.seed_flows(graph)?;"));
    for rule in [
        "required_flow(",
        "lead_in_room_flow(",
        "room_flow(",
        "user_room_flow(",
    ] {
        assert!(!orient.contains(rule), "orient.rs calls {rule}");
    }
}

// ---------------------------------------------------------------------------
// AC8: order independence
// ---------------------------------------------------------------------------

/// Reverses and rotates the records and swaps the ends of every other pipe.
fn rewritten(d: &Value, how: usize) -> Value {
    let mut d = d.clone();
    let (ka, kb) = if d["version"] == 1 {
        ("from", "to")
    } else {
        ("a", "b")
    };
    for key in [
        "components",
        "nodes",
        "pipes",
        "rooms",
        "duct_nodes",
        "ducts",
    ] {
        let Some(a) = d.get_mut(key).and_then(Value::as_array_mut) else {
            continue;
        };
        if how == 0 {
            a.reverse();
        } else if !a.is_empty() {
            let k = how % a.len();
            a.rotate_left(k);
        }
    }
    for key in ["pipes", "ducts"] {
        let Some(a) = d.get_mut(key).and_then(Value::as_array_mut) else {
            continue;
        };
        for (i, p) in a.iter_mut().enumerate() {
            if (i + how) % 2 == 1 {
                let (x, y) = (p[ka].take(), p[kb].take());
                p[ka] = y;
                p[kb] = x;
                if let Some(r) = p.get_mut("route").and_then(Value::as_array_mut) {
                    r.reverse();
                }
            }
        }
    }
    d
}

#[test]
fn r_and_r_with_b2_do_not_depend_on_the_order_or_the_ends() {
    for cross in [Cross::XJaJb, Cross::Boiler] {
        for v in [1, 2] {
            let base = Doc { v }.r(R_C3, cross);
            let want = run(&base);
            assert_eq!(want.status, Status::Ok);
            for how in 0..4 {
                let got = run(&rewritten(&base, how));
                assert_eq!(numbers(&got), numbers(&want), "v{v} how {how}");
                assert_eq!(got.warnings, want.warnings);
            }
        }
    }
    // The same errors in the same order for the zero cases.
    for cross in [Cross::XJaJb, Cross::Boiler] {
        let base = Doc { v: 2 }.r(R0_C3, cross);
        let want = run(&base);
        for how in 0..4 {
            assert_eq!(run(&rewritten(&base, how)).errors, want.errors, "how {how}");
        }
    }
}

#[test]
fn rc_v20_does_not_depend_on_the_order_or_the_ends() {
    let base = example("v3/valid", "rc-v20-equal-room-loads.json");
    let want = solved(&base);
    let want_results = serde_json::to_value(&want.results).unwrap();
    let strip = |v: &mut Value| {
        fn go(v: &mut Value) {
            match v {
                Value::Object(m) => {
                    m.remove("direction");
                    m.values_mut().for_each(go);
                }
                Value::Array(a) => a.iter_mut().for_each(go),
                _ => {}
            }
        }
        go(v);
    };
    let mut want_results = want_results;
    strip(&mut want_results);
    for how in 0..4 {
        let got = solved(&rewritten(&base, how));
        let mut got_results = serde_json::to_value(&got.results).unwrap();
        strip(&mut got_results);
        assert_eq!(got_results, want_results, "how {how}");
        assert_eq!(got.warnings, want.warnings, "how {how}");
        assert_eq!(format!("{:?}", got.coils), format!("{:?}", want.coils));
    }
}

// ---------------------------------------------------------------------------
// Closed streams (rings): the roles follow stage 4's flow order, whatever the
// ids are (SPEC R19.4; `docs/PLAN.md` 67.10.10, L54).
// ---------------------------------------------------------------------------

/// `v` with the duct `from` renamed `to`.
fn with_duct_renamed(mut v: Value, from: &str, to: &str) -> Value {
    let ducts = v["ducts"].as_array_mut().unwrap();
    let d = ducts.iter_mut().find(|d| d["id"] == from).unwrap();
    d["id"] = json!(to);
    v
}

/// `v` with room `id` changed to the given mode, load and setpoint.
fn with_room(mut v: Value, id: &str, mode: &str, load: f64, setpoint: f64) -> Value {
    let rooms = v["rooms"].as_array_mut().unwrap();
    let r = rooms.iter_mut().find(|r| r["id"] == id).unwrap();
    r["parameters"]["mode"] = json!(mode);
    r["parameters"]["load_btu_hr"] = json!(load);
    r["parameters"]["setpoint_f"] = json!(setpoint);
    v
}

/// The numbers of a solution, as exact bits, with the duct names mapped back
/// so a renamed drawing can be compared with the original.
fn exact(s: &AirSolution, renamed: Option<(&str, &str)>) -> String {
    let mut v = serde_json::to_value(&s.results).unwrap();
    if let (Some((from, to)), Some(m)) = (renamed, v.as_object_mut())
        && let Some(x) = m.remove(from)
    {
        m.insert(to.to_owned(), x);
    }
    format!("{v}|{:?}|{:?}", s.coils, s.warnings)
}

#[track_caller]
fn assert_ring_ok(s: &AirSolution, r2_flow: f64, supply: Option<f64>) {
    let r2 = room(s, "R2");
    near(r2.mass_flow_lb_hr, r2_flow, 1e-6);
    if let Some(t) = supply {
        near(r2.supply_temp_f, t, 1e-6);
    }
}

#[test]
fn rc_v10_with_a_heating_r2_does_not_depend_on_a_duct_name() {
    let base = with_room(
        example("v3/valid", "rc-v10-transfer-lead-in.json"),
        "R2",
        "heating",
        4000.0,
        75.0,
    );
    let named = solved(&base);
    let renamed = solved(&with_duct_renamed(base, "D2", "D0"));
    assert_ring_ok(&named, 4161.829026, Some(79.0));
    assert_ring_ok(&renamed, 4161.829026, Some(79.0));
    assert_eq!(exact(&named, None), exact(&renamed, Some(("D0", "D2"))));
}

#[test]
fn rc_v8_with_a_heating_r2_does_not_depend_on_a_duct_name() {
    let base = with_room(
        example("v3/valid", "rc-v8-series-calculated-match.json"),
        "R2",
        "heating",
        2000.0,
        70.0,
    );
    let named = solved(&base);
    let renamed = solved(&with_duct_renamed(base, "D2", "D0"));
    assert_ring_ok(&named, 4161.829026, None);
    assert_ring_ok(&renamed, 4161.829026, None);
    assert_eq!(exact(&named, None), exact(&renamed, Some(("D0", "D2"))));
}

#[test]
fn the_unchanged_rc_v10_and_rc_v8_give_the_same_numbers_with_a_renamed_duct() {
    // The proxies are the same either way. The iteration's own float
    // rounding follows the id order of the links, so the final numbers agree
    // to 1e-9 here, not to the last bit.
    for name in [
        "rc-v10-transfer-lead-in.json",
        "rc-v8-series-calculated-match.json",
    ] {
        let base = example("v3/valid", name);
        let named = solved(&base);
        let renamed = solved(&with_duct_renamed(base, "D2", "D0"));
        for id in ["R1", "R2"] {
            let (a, b) = (room(&named, id), room(&renamed, id));
            near(b.mass_flow_lb_hr, a.mass_flow_lb_hr, 1e-9);
            near(b.supply_temp_f, a.supply_temp_f, 1e-9);
            near(b.return_temp_f, a.return_temp_f, 1e-9);
            near(b.cfm, a.cfm, 1e-9);
        }
        let (a, b) = (&named.coils["C1"], &renamed.coils["C1"]);
        near(b.load_btu_hr, a.load_btu_hr, 1e-9);
        near(b.air_cfm, a.air_cfm, 1e-9);
        assert_eq!(named.warnings, renamed.warnings, "{name}");
    }
}
