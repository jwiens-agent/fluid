//! P2-T3 stage tests: one test per stage-1, stage-2 and stage-3 issue code,
//! with the object, field and related ids that docs/PLAN.md 14.4 and 15
//! promise, plus the stage-stopping rule.
#![allow(dead_code)]
use fluid_engine::calculate_json;
use fluid_engine::result::{CalculationResult, Issue, IssueCode, Status};
use serde_json::{Value, json};

fn boiler(id: &str) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": 180}})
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

/// A pipe with only end `a` (an open `b`).
fn open_b(id: &str, a: &str) -> Value {
    json!({"id": id, "a": end(a), "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
}

fn doc(components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
    json!({"version": 2, "components": components, "nodes": nodes, "pipes": pipes})
}

fn run(d: &Value) -> CalculationResult {
    calculate_json(&d.to_string())
}

/// A working boiler/coil loop: B1 -P1-> C1 -P2-> B1.
fn loop_doc() -> Value {
    doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![],
        vec![pipe("P1", "B1.out", "C1.in"), pipe("P2", "C1.out", "B1.in")],
    )
}

/// The issues with `code`, as `(object, field)`, in report order.
fn on(r: &CalculationResult, code: IssueCode) -> Vec<(String, Option<String>)> {
    r.errors
        .iter()
        .filter(|e| e.code == code)
        .map(|e| (e.object_id.clone().unwrap_or_default(), e.field.clone()))
        .collect()
}

fn only_code(r: &CalculationResult, code: IssueCode) {
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty(), "no results next to errors");
    assert!(
        r.errors.iter().all(|e| e.code == code),
        "expected only {code:?}: {:#?}",
        r.errors
    );
}

fn first(r: &CalculationResult, code: IssueCode) -> &Issue {
    r.errors.iter().find(|e| e.code == code).unwrap()
}

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| (*x).to_owned()).collect()
}

// ---------------------------------------------------------------------------
// Stage 1: document checks
// ---------------------------------------------------------------------------

#[test]
fn the_working_loop_solves() {
    let r = run(&loop_doc());
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
}

#[test]
fn unsupported_version_is_a_system_error() {
    let mut d = loop_doc();
    d["version"] = json!(3);
    let r = run(&d);
    only_code(&r, IssueCode::UnsupportedVersion);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].object_id, None);
    assert!(r.errors[0].message.contains("versions 1 and 2"));
}

#[test]
fn empty_system() {
    let r = run(&doc(vec![], vec![], vec![]));
    only_code(&r, IssueCode::EmptySystem);
    assert_eq!(r.errors[0].object_id, None);
}

#[test]
fn duplicate_id_names_the_later_object() {
    let mut d = loop_doc();
    d["pipes"][1]["id"] = json!("C1");
    let r = run(&d);
    assert_eq!(
        on(&r, IssueCode::DuplicateId),
        [("C1".into(), Some("id".into()))]
    );
}

#[test]
fn invalid_parameter_fields() {
    let mut d = loop_doc();
    d["components"][0]["parameters"]["supply_temp_f"] = json!(300);
    d["components"][1]["parameters"]["load_btu_hr"] = json!(0);
    d["components"][1]["parameters"]["dt_f"] = json!(-1);
    let r = run(&d);
    only_code(&r, IssueCode::InvalidParameter);
    assert_eq!(
        on(&r, IssueCode::InvalidParameter),
        [
            ("B1".into(), Some("parameters.supply_temp_f".into())),
            ("C1".into(), Some("parameters.load_btu_hr".into())),
            ("C1".into(), Some("parameters.dt_f".into())),
        ]
    );
}

#[test]
fn unknown_reference_names_the_end() {
    let mut d = loop_doc();
    d["pipes"][0]["b"] = json!({"id": "NOPE", "port": "in"});
    d["pipes"][1]["a"] = json!({"id": "P1", "port": "out"});
    let r = run(&d);
    let got = on(&r, IssueCode::UnknownReference);
    assert_eq!(
        got,
        [
            ("P1".into(), Some("b".into())),
            ("P2".into(), Some("a".into()))
        ]
    );
}

#[test]
fn invalid_port_on_either_end() {
    // A component end without a port; a junction end with one.
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1")],
        vec![
            json!({"id": "P1", "a": {"id": "B1"}, "b": end("J1"),
                   "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]}),
            json!({"id": "P2", "a": end("J1"), "b": {"id": "J1", "port": "in"},
                   "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]}),
        ],
    );
    let r = run(&d);
    let got = on(&r, IssueCode::InvalidPort);
    assert_eq!(
        got,
        [
            ("P1".into(), Some("a".into())),
            ("P2".into(), Some("b".into()))
        ]
    );
}

#[test]
fn invalid_pipe_when_both_ends_are_one_object() {
    let mut d = loop_doc();
    d["pipes"][0] = pipe("P1", "B1.out", "B1.in");
    let r = run(&d);
    let e = first(&r, IssueCode::InvalidPipe);
    assert_eq!(e.object_id.as_deref(), Some("P1"));
    assert_eq!(e.related_ids, s(&["B1"]));
}

#[test]
fn pipe_open_end_names_the_end_and_wins_over_the_ports_it_leaves_free() {
    let mut d = loop_doc();
    d["pipes"][1] = open_b("P2", "C1.out");
    let r = run(&d);
    only_code(&r, IssueCode::PipeOpenEnd);
    assert_eq!(
        on(&r, IssueCode::PipeOpenEnd),
        [("P2".into(), Some("b".into()))]
    );
    assert_eq!(
        r.errors[0].message,
        "Pipe P2 has an open end; connect it to a connector, a junction or another pipe, \
         or delete it."
    );
    // Both ends open: two issues, `a` then `b`.
    let mut d = loop_doc();
    d["pipes"][1] = json!({"id": "P2", "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]});
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    // The open pipe touches nothing, so the two ports it left free are in no
    // connected part with an open end: they are reported too (section 15.1).
    assert_eq!(
        on(&r, IssueCode::PipeOpenEnd),
        [
            ("P2".into(), Some("a".into())),
            ("P2".into(), Some("b".into()))
        ]
    );
    assert_eq!(
        on(&r, IssueCode::PortUnconnected),
        [
            ("B1".into(), Some("ports.in".into())),
            ("C1".into(), Some("ports.out".into()))
        ]
    );
    assert_eq!(r.errors.len(), 4, "{:#?}", r.errors);
}

/// A valid loop, a disconnected coil with no pipes, an isolated junction, and
/// the open-end fixture as a separate part: the open end silences only its own
/// part. (Architect ruling on PR #26.)
#[test]
fn open_end_suppression_is_scoped_to_its_connected_part() {
    let mut d = loop_doc();
    d["components"].as_array_mut().unwrap().extend([
        coil("CX", 1000.0, 10.0),
        boiler("B2"),
        coil("C2", 1000.0, 10.0),
    ]);
    d["nodes"].as_array_mut().unwrap().push(node("JX"));
    d["pipes"]
        .as_array_mut()
        .unwrap()
        .extend([pipe("Q1", "B2.out", "C2.in"), open_b("Q2", "C2.out")]);
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(
        on(&r, IssueCode::PipeOpenEnd),
        [("Q2".into(), Some("b".into()))]
    );
    // B2.in is the other side of the open end: suppressed.
    assert_eq!(
        on(&r, IssueCode::PortUnconnected),
        [
            ("CX".into(), Some("ports.in".into())),
            ("CX".into(), Some("ports.out".into()))
        ]
    );
    assert_eq!(on(&r, IssueCode::JunctionDeadEnd), [("JX".into(), None)]);
    assert_eq!(r.errors.len(), 4, "{:#?}", r.errors);
}

/// Every issue as `(code, object, field)`, in report order.
fn all_issues(r: &CalculationResult) -> Vec<(IssueCode, String, Option<String>)> {
    r.errors
        .iter()
        .map(|e| {
            (
                e.code,
                e.object_id.clone().unwrap_or_default(),
                e.field.clone(),
            )
        })
        .collect()
}

fn issue(code: IssueCode, id: &str, field: &str) -> (IssueCode, String, Option<String>) {
    (code, id.to_owned(), Some(field.to_owned()))
}

/// An end that names an existing component but no port is still connected to
/// that object: only `invalid_port` and `pipe_open_end` are reported.
#[test]
fn an_end_with_an_invalid_port_still_counts_as_connected_to_its_object() {
    let mut d = loop_doc();
    d["pipes"][1] = open_b("P2", "C1.out");
    d["pipes"][1]["a"].as_object_mut().unwrap().remove("port");
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty());
    assert_eq!(
        all_issues(&r),
        [
            issue(IssueCode::InvalidPort, "P2", "a"),
            issue(IssueCode::PipeOpenEnd, "P2", "b"),
        ],
        "{:#?}",
        r.errors
    );
}

/// Control: an end naming an unknown object joins nothing, so the ports it
/// leaves free are reported.
#[test]
fn an_unknown_reference_end_joins_nothing_so_its_ports_are_reported() {
    let mut d = loop_doc();
    d["pipes"][1] = open_b("P2", "ZZ.out");
    let r = run(&d);
    assert_eq!(
        all_issues(&r),
        [
            issue(IssueCode::UnknownReference, "P2", "a"),
            issue(IssueCode::PipeOpenEnd, "P2", "b"),
            issue(IssueCode::PortUnconnected, "B1", "ports.in"),
            issue(IssueCode::PortUnconnected, "C1", "ports.out"),
        ],
        "{:#?}",
        r.errors
    );
}

/// Junction branch: a port named on a junction end is `invalid_port`, but the
/// junction is still joined: no `junction_dead_end`, no `port_unconnected`.
#[test]
fn a_junction_end_with_a_port_still_counts_as_connected_to_the_junction() {
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "J1"),
            open_b("P3", "J1.in"),
        ],
    );
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(
        all_issues(&r),
        [
            issue(IssueCode::InvalidPort, "P3", "a"),
            issue(IssueCode::PipeOpenEnd, "P3", "b"),
        ],
        "{:#?}",
        r.errors
    );
}

/// A junction in the same part as an open end is not reported as a dead end.
#[test]
fn a_dead_end_junction_next_to_an_open_end_is_suppressed() {
    let mut d = loop_doc();
    d["nodes"].as_array_mut().unwrap().push(node("JX"));
    d["pipes"][1] = open_b("P2", "C1.out");
    d["pipes"]
        .as_array_mut()
        .unwrap()
        .push(pipe("P3", "B1.in", "JX"));
    let r = run(&d);
    only_code(&r, IssueCode::PipeOpenEnd);
}

#[test]
fn port_unconnected_and_port_multiple_pipes() {
    let mut d = loop_doc();
    d["pipes"].as_array_mut().unwrap().pop();
    let r = run(&d);
    assert_eq!(
        on(&r, IssueCode::PortUnconnected),
        [
            ("B1".into(), Some("ports.in".into())),
            ("C1".into(), Some("ports.out".into()))
        ]
    );
    let mut d = loop_doc();
    d["pipes"]
        .as_array_mut()
        .unwrap()
        .push(pipe("P3", "B1.out", "C1.in"));
    let r = run(&d);
    only_code(&r, IssueCode::PortMultiplePipes);
    let e = &r.errors[0];
    assert_eq!(e.field.as_deref(), Some("ports.out"));
    assert_eq!(e.related_ids, s(&["P1", "P3"]));
}

#[test]
fn junction_dead_end_lists_its_pipe() {
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1"), node("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.in"),
            pipe("P3", "C1.out", "B1.in"),
            pipe("P4", "J1", "J2"),
        ],
    );
    let r = run(&d);
    only_code(&r, IssueCode::JunctionDeadEnd);
    assert_eq!(on(&r, IssueCode::JunctionDeadEnd), [("J2".into(), None)]);
    assert_eq!(r.errors[0].related_ids, s(&["P4"]));
    // A junction with no pipe at all is a dead end with no related ids.
    let mut d = loop_doc();
    d["nodes"] = json!([node("J9")]);
    let r = run(&d);
    only_code(&r, IssueCode::JunctionDeadEnd);
    assert!(r.errors[0].related_ids.is_empty());
}

#[test]
fn a_stage_stops_the_calculation_before_the_next_one() {
    // A stage-1 error (an invalid parameter) hides the stage-2 `no_source`
    // that the same drawing also has.
    let d = doc(
        vec![coil("C1", 0.0, 20.0), coil("C2", 60000.0, 20.0)],
        vec![],
        vec![pipe("P1", "C1.out", "C2.in"), pipe("P2", "C2.out", "C1.in")],
    );
    let r = run(&d);
    only_code(&r, IssueCode::InvalidParameter);
}

// ---------------------------------------------------------------------------
// Stage 2: topology checks
// ---------------------------------------------------------------------------

#[test]
fn no_source_flags_every_object_of_a_part_without_a_source() {
    let d = doc(
        vec![coil("C1", 60000.0, 20.0), coil("C2", 60000.0, 20.0)],
        vec![],
        vec![pipe("P1", "C1.out", "C2.in"), pipe("P2", "C2.out", "C1.in")],
    );
    let r = run(&d);
    only_code(&r, IssueCode::NoSource);
    let mut ids: Vec<String> = on(&r, IssueCode::NoSource)
        .into_iter()
        .map(|x| x.0)
        .collect();
    ids.sort();
    assert_eq!(ids, ["C1", "C2", "P1", "P2"]);
}

#[test]
fn no_source_flags_only_the_part_that_has_none() {
    let mut d = loop_doc();
    d["components"]
        .as_array_mut()
        .unwrap()
        .extend([coil("C8", 1000.0, 10.0), coil("C9", 1000.0, 10.0)]);
    d["nodes"] = json!([node("J1")]);
    d["pipes"].as_array_mut().unwrap().extend([
        pipe("P8", "C8.out", "J1"),
        pipe("P9", "J1", "C9.in"),
        pipe("P10", "C9.out", "C8.in"),
    ]);
    let r = run(&d);
    only_code(&r, IssueCode::NoSource);
    let mut ids: Vec<String> = on(&r, IssueCode::NoSource)
        .into_iter()
        .map(|x| x.0)
        .collect();
    ids.sort();
    assert_eq!(ids, ["C8", "C9", "J1", "P10", "P8", "P9"]);
}

#[test]
fn direction_conflict_out_to_out_and_in_to_in() {
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![],
        vec![pipe("P1", "B1.out", "C1.out"), pipe("P2", "C1.in", "B1.in")],
    );
    let r = run(&d);
    only_code(&r, IssueCode::DirectionConflict);
    assert_eq!(
        on(&r, IssueCode::DirectionConflict),
        [("P1".into(), None), ("P2".into(), None)]
    );
    for e in &r.errors {
        assert_eq!(e.related_ids, s(&["B1", "C1"]));
    }
    assert!(
        first(&r, IssueCode::DirectionConflict)
            .message
            .contains("`out`")
    );
    assert!(r.errors[1].message.contains("`in`"));
}

#[test]
fn direction_conflict_through_a_chain_of_two_pipe_junctions() {
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1"), node("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "J2"),
            pipe("P3", "J2", "C1.out"),
            pipe("P4", "C1.in", "B1.in"),
        ],
    );
    let r = run(&d);
    let mut ids: Vec<String> = on(&r, IssueCode::DirectionConflict)
        .into_iter()
        .map(|x| x.0)
        .collect();
    ids.sort();
    // The out-to-out stretch is P1, P2, P3; the in-to-in pipe is P4.
    assert_eq!(ids, ["P1", "P2", "P3", "P4"]);
}

#[test]
fn direction_conflict_between_components_in_series() {
    // B1 -> C1 -> C2 is fine, but C2.out joined to C1's neighbour... here two
    // coils face each other: C1.out - C2.out.
    let d = doc(
        vec![
            boiler("B1"),
            coil("C1", 60000.0, 20.0),
            coil("C2", 60000.0, 20.0),
        ],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "C2.out"),
            pipe("P3", "C2.in", "B1.in"),
        ],
    );
    let r = run(&d);
    assert!(
        on(&r, IssueCode::DirectionConflict).contains(&("P2".into(), None)),
        "{:#?}",
        r.errors
    );
    assert_eq!(
        first(&r, IssueCode::DirectionConflict).related_ids,
        s(&["C1", "C2"])
    );
}

#[test]
fn a_junction_that_only_receives_or_only_sends() {
    // J1 gets three `out` ports; J2 feeds three `in` ports.
    let d = doc(
        vec![
            boiler("B1"),
            boiler("B2"),
            boiler("B3"),
            coil("C1", 1000.0, 10.0),
            coil("C2", 1000.0, 10.0),
            coil("C3", 1000.0, 10.0),
        ],
        vec![node("J1"), node("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "B2.out", "J1"),
            pipe("P3", "B3.out", "J1"),
            pipe("P4", "J2", "B1.in"),
            pipe("P5", "J2", "B2.in"),
            pipe("P6", "J2", "B3.in"),
            pipe("P7", "C1.out", "C1.in"),
        ],
    );
    // P7 would be invalid; replace it with a proper loop closure.
    let mut d = d;
    d["pipes"].as_array_mut().unwrap().pop();
    d["components"] = json!([boiler("B1"), boiler("B2"), boiler("B3")]);
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    let e = first(&r, IssueCode::NodeNoOutlet);
    assert_eq!(e.object_id.as_deref(), Some("J1"));
    assert_eq!(e.related_ids, s(&["P1", "P2", "P3"]));
    let e = first(&r, IssueCode::NodeNoInlet);
    assert_eq!(e.object_id.as_deref(), Some("J2"));
    assert_eq!(e.related_ids, s(&["P4", "P5", "P6"]));
    assert!(
        r.errors
            .iter()
            .all(|e| matches!(e.code, IssueCode::NodeNoOutlet | IssueCode::NodeNoInlet)),
        "{:#?}",
        r.errors
    );
}

#[test]
fn a_two_pipe_junction_is_never_a_one_way_junction() {
    // Two pipes on a junction are one stream: a conflict is a
    // `direction_conflict`, never `node_no_inlet` / `node_no_outlet`.
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "C1.out", "J1"),
            pipe("P3", "C1.in", "B1.in"),
        ],
    );
    let r = run(&d);
    assert!(on(&r, IssueCode::NodeNoOutlet).is_empty());
    assert!(on(&r, IssueCode::NodeNoInlet).is_empty());
    assert!(!on(&r, IssueCode::DirectionConflict).is_empty());
}

// ---------------------------------------------------------------------------
// Stage 3: orientation solve
// ---------------------------------------------------------------------------

/// B1 and B2 in parallel through two headers, with one coil: the split
/// between the boilers is not fixed.
fn parallel_sources() -> Value {
    doc(
        vec![boiler("B1"), boiler("B2"), coil("C1", 60000.0, 20.0)],
        vec![node("J1"), node("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "B2.out", "J1"),
            pipe("P3", "J1", "C1.in"),
            pipe("P4", "C1.out", "J2"),
            pipe("P5", "J2", "B1.in"),
            pipe("P6", "J2", "B2.in"),
        ],
    )
}

#[test]
fn flow_undetermined_names_every_pipe_of_the_stream_and_its_junctions() {
    let r = run(&parallel_sources());
    only_code(&r, IssueCode::FlowUndetermined);
    let mut ids: Vec<String> = on(&r, IssueCode::FlowUndetermined)
        .into_iter()
        .map(|x| x.0)
        .collect();
    ids.sort();
    assert_eq!(ids, ["P1", "P2", "P5", "P6"]);
    for e in &r.errors {
        assert_eq!(e.related_ids, s(&["J1", "J2"]));
        assert_eq!(e.field, None);
    }
}

#[test]
fn a_bypass_between_the_headers_is_flow_undetermined() {
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1"), node("J2")],
        vec![
            pipe("PS", "B1.out", "J1"),
            pipe("PR", "J2", "B1.in"),
            pipe("PA", "J1", "C1.in"),
            pipe("PB", "C1.out", "J2"),
            pipe("BYP", "J1", "J2"),
        ],
    );
    let r = run(&d);
    only_code(&r, IssueCode::FlowUndetermined);
    let byp = r
        .errors
        .iter()
        .find(|e| e.object_id.as_deref() == Some("BYP"))
        .unwrap();
    assert_eq!(byp.related_ids, s(&["J1", "J2"]));
}

#[test]
fn a_free_loop_on_one_junction_is_flow_undetermined() {
    // A free pipe whose two ends are on junctions J1 and J1' ... here a
    // header ring: the stream P8 starts and ends at J1 (zero coefficients).
    let d = doc(
        vec![boiler("B1"), coil("C1", 60000.0, 20.0)],
        vec![node("J1"), node("J2"), node("J3")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.in"),
            pipe("P3", "C1.out", "B1.in"),
            pipe("P7", "J1", "J2"),
            pipe("P8", "J2", "J3"),
            pipe("P9", "J3", "J1"),
        ],
    );
    let r = run(&d);
    // J2 and J3 have two pipes each: P7, P8, P9 form one stream that leaves
    // J1 and returns to it. Its flow is not set by anything.
    only_code(&r, IssueCode::FlowUndetermined);
    let mut ids: Vec<String> = on(&r, IssueCode::FlowUndetermined)
        .into_iter()
        .map(|x| x.0)
        .collect();
    ids.sort();
    assert_eq!(ids, ["P7", "P8", "P9"]);
    assert_eq!(r.errors[0].related_ids, s(&["J1"]));
}

#[test]
fn flow_conflict_when_the_coil_flows_cannot_balance() {
    // J1: C1 brings 3000 in, C2 and C3 take 2000 each out, and no free
    // stream touches J1, so the balance cannot close.
    let d = doc(
        vec![
            boiler("B1"),
            coil("C1", 60000.0, 20.0),
            coil("C2", 40000.0, 20.0),
            coil("C3", 40000.0, 20.0),
            coil("C4", 10000.0, 20.0),
        ],
        vec![node("J1"), node("J2"), node("J3")],
        vec![
            pipe("P1", "B1.out", "J2"),
            pipe("P2", "J2", "C1.in"),
            pipe("P3", "C1.out", "J1"),
            pipe("P4", "J1", "C2.in"),
            pipe("P5", "C2.out", "J3"),
            pipe("P6", "J1", "C3.in"),
            pipe("P7", "C3.out", "J3"),
            pipe("P8", "J2", "C4.in"),
            pipe("P9", "C4.out", "J3"),
            pipe("P10", "J3", "B1.in"),
        ],
    );
    let r = run(&d);
    only_code(&r, IssueCode::FlowConflict);
    let j1 = r
        .errors
        .iter()
        .find(|e| e.object_id.as_deref() == Some("J1"))
        .unwrap();
    assert_eq!(j1.related_ids, s(&["C1", "C2", "C3"]));
    assert_eq!(j1.field, None);
}

#[test]
fn zero_flow_on_a_balanced_free_pipe() {
    // Equal coil flows on both sides of a cross pipe: it carries nothing.
    let d = doc(
        vec![
            boiler("B1"),
            coil("C1", 60000.0, 20.0),
            coil("C2", 40000.0, 20.0),
            coil("C3", 40000.0, 20.0),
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
            pipe("X", "Ja", "Jb"),
        ],
    );
    let r = run(&d);
    only_code(&r, IssueCode::ZeroFlow);
    assert_eq!(on(&r, IssueCode::ZeroFlow), [("X".into(), None)]);
}

#[test]
fn reverse_flow_names_the_source_stream_and_its_sources() {
    // C1 takes 1000, C2 recirculates 3000: the boiler would carry -2000.
    let d = doc(
        vec![
            boiler("B1"),
            coil("C1", 20000.0, 20.0),
            coil("C2", 30000.0, 10.0),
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
    );
    let r = run(&d);
    only_code(&r, IssueCode::ReverseFlow);
    let mut ids: Vec<String> = on(&r, IssueCode::ReverseFlow)
        .into_iter()
        .map(|x| x.0)
        .collect();
    ids.sort();
    assert_eq!(ids, ["P1", "P4"]);
    for e in &r.errors {
        assert_eq!(e.related_ids, s(&["B1"]));
        assert!(e.message.contains("backwards"), "{}", e.message);
    }
}

#[test]
fn no_results_are_returned_next_to_errors_in_any_stage() {
    for d in [parallel_sources(), doc(vec![], vec![], vec![]), {
        let mut d = loop_doc();
        d["pipes"][1] = open_b("P2", "C1.out");
        d
    }] {
        let r = run(&d);
        assert_eq!(r.status, Status::Invalid);
        assert!(r.results.is_empty());
        assert!(!r.errors.is_empty());
    }
}

// ---------------------------------------------------------------------------
// P2-T18: proxy-zero free streams are provisional at stage 3
// ---------------------------------------------------------------------------

fn coil_dt(id: &str, load: f64, dt: f64) -> Value {
    coil(id, load, dt)
}

/// The reviewer example R: both proxies are 2000 lb/hr, so X's proxy flow is
/// exactly zero. `ja` names the junction at the head of the supply.
fn proxy_zero_r(ja: &str) -> Value {
    doc(
        vec![
            boiler("B1"),
            coil_dt("C1", 60000.0, 20.0),
            coil_dt("C2", 40000.0, 20.0),
            coil_dt("C3", 80000.0, 40.0),
        ],
        vec![node(ja), node("Jb"), node("Jr")],
        vec![
            pipe("P1", "B1.out", ja),
            pipe("P2", ja, "C1.in"),
            pipe("P3", "C1.out", "Jr"),
            pipe("P4", ja, "C2.in"),
            pipe("P5", "C2.out", "Jb"),
            pipe("P6", "Jr", "B1.in"),
            pipe("P7", "Jb", "C3.in"),
            pipe("P8", "C3.out", "Jr"),
            pipe("X", ja, "Jb"),
        ],
    )
}

#[test]
fn a_proxy_zero_free_stream_is_not_rejected_at_stage_3() {
    // Before P2-T18 this was `zero_flow` on X from stage 3.
    let r = run(&proxy_zero_r("Ja"));
    assert_eq!(r.status, Status::Ok, "{:#?}", r.errors);
    assert!(r.results.contains_key("X"));
}

#[test]
fn a_proxy_zero_free_stream_next_to_a_stage_3_error_returns_only_that_error() {
    // R, next to a separate loop whose junction balance cannot close (the
    // `flow_conflict` example, ids suffixed `z`). X is provisional, but
    // stage 3 stops at the genuine error.
    let mut d = proxy_zero_r("Ja");
    let z = |s: &str| format!("{s}z");
    let zend = |spec: &str| match spec.split_once('.') {
        Some((id, port)) => format!("{}.{port}", z(id)),
        None => z(spec),
    };
    for (id, load, dt) in [
        ("C1", 60000.0, 20.0),
        ("C2", 40000.0, 20.0),
        ("C3", 40000.0, 20.0),
        ("C4", 10000.0, 20.0),
    ] {
        d["components"]
            .as_array_mut()
            .unwrap()
            .push(coil(&z(id), load, dt));
    }
    d["components"].as_array_mut().unwrap().push(boiler("B1z"));
    for id in ["J1", "J2", "J3"] {
        d["nodes"].as_array_mut().unwrap().push(node(&z(id)));
    }
    for (id, a, b) in [
        ("P1", "B1.out", "J2"),
        ("P2", "J2", "C1.in"),
        ("P3", "C1.out", "J1"),
        ("P4", "J1", "C2.in"),
        ("P5", "C2.out", "J3"),
        ("P6", "J1", "C3.in"),
        ("P7", "C3.out", "J3"),
        ("P8", "J2", "C4.in"),
        ("P9", "C4.out", "J3"),
        ("P10", "J3", "B1.in"),
    ] {
        d["pipes"]
            .as_array_mut()
            .unwrap()
            .push(pipe(&z(id), &zend(a), &zend(b)));
    }
    let r = run(&d);
    only_code(&r, IssueCode::FlowConflict);
    assert_eq!(
        on(&r, IssueCode::FlowConflict),
        [
            ("J1z".into(), None),
            ("J2z".into(), None),
            ("J3z".into(), None)
        ]
    );
}

#[test]
fn a_hung_loop_with_the_larger_loop_junction_is_oriented_by_the_repair() {
    // H': the loop junction (J2) has the larger id, so the reference sense of
    // X runs J1 to J2 and needs no repair. H: the ids are swapped, and the
    // repair flips X. Neither may give `no_source` or `internal_error`.
    for (jl, jm) in [("J2", "J1"), ("J1", "J2")] {
        let d = doc(
            vec![
                boiler("B1"),
                coil_dt("C1", 60000.0, 20.0),
                coil_dt("CA", 10000.0, 20.0),
                coil_dt("CB", 10000.0, 20.0),
            ],
            vec![node(jl), node(jm)],
            vec![
                pipe("P1", "B1.out", jm),
                pipe("P2", jm, "C1.in"),
                pipe("P3", "C1.out", "B1.in"),
                pipe("L1", jl, "CA.in"),
                pipe("L2", "CA.out", "CB.in"),
                pipe("L3", "CB.out", jl),
                pipe("X", jl, jm),
            ],
        );
        let r = run(&d);
        only_code(&r, IssueCode::ZeroFlow);
        assert_eq!(
            on(&r, IssueCode::ZeroFlow),
            [("X".into(), None)],
            "loop {jl}"
        );
    }
}

#[test]
fn a_hub_of_proxy_zero_pipes_is_oriented_by_the_outward_search() {
    // Z: three boiler loops, each tied to the hub by a free pipe with zero
    // flow. The hub id sorts last, so every reference sense points into it;
    // the outward search gives it an outlet, so stage 4 sees a valid directed
    // system and the answer is `zero_flow` on each pipe, never `internal_error`.
    for hub in ["JZ", "J0", "J2b"] {
        let mut components = Vec::new();
        let mut nodes = vec![node(hub)];
        let mut pipes = Vec::new();
        for i in 1..=3 {
            let (b, c, j) = (format!("B{i}"), format!("C{i}"), format!("J{i}"));
            components.push(boiler(&b));
            components.push(coil(&c, 60000.0, 20.0));
            nodes.push(node(&j));
            pipes.push(pipe(&format!("P{i}a"), &format!("{b}.out"), &j));
            pipes.push(pipe(&format!("P{i}b"), &j, &format!("{c}.in")));
            pipes.push(pipe(
                &format!("P{i}c"),
                &format!("{c}.out"),
                &format!("{b}.in"),
            ));
            pipes.push(pipe(&format!("X{i}"), &j, hub));
        }
        let r = run(&doc(components, nodes, pipes));
        only_code(&r, IssueCode::ZeroFlow);
        assert_eq!(
            on(&r, IssueCode::ZeroFlow),
            [
                ("X1".into(), None),
                ("X2".into(), None),
                ("X3".into(), None)
            ],
            "hub {hub}"
        );
    }
}
