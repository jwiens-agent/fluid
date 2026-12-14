//! T4 tests: `validate` and the `Graph` (section 4.1 of `docs/PLAN.md`).
//!
//! One test per issue code from `unsupported_version` through `no_source`,
//! plus the T4 acceptance criteria: all issues collected (not fail-fast), every
//! valid fixture validates clean, upstream-source lists, and readable messages.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::graph::{ComponentData, Graph, ObjectRef, Vertex};
use fluid_engine::model::v1::parse_system;
use fluid_engine::model::v1::{Component, SystemDescription};
use fluid_engine::result::{Issue, IssueCode};
use fluid_engine::validate::validate;
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Document builders
// ---------------------------------------------------------------------------

fn boiler(id: &str, t: f64) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": t}})
}

fn chiller(id: &str, t: f64) -> Value {
    json!({"id": id, "type": "chiller", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": t}})
}

fn coil(id: &str, load: f64, dt: f64, mode: &str) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": mode}})
}

fn heating(id: &str) -> Value {
    coil(id, 60000.0, 20.0, "heating")
}

fn cooling(id: &str) -> Value {
    coil(id, 60000.0, 10.0, "cooling")
}

fn junction(id: &str) -> Value {
    json!({"id": id, "position": {"x": 0, "y": 0}})
}

/// `"B1.out"` is component B1's `out` port; `"J1"` is a junction.
fn endpoint(spec: &str) -> Value {
    match spec.split_once('.') {
        Some((id, port)) => json!({"id": id, "port": port}),
        None => json!({"id": spec}),
    }
}

fn pipe(id: &str, from: &str, to: &str) -> Value {
    json!({"id": id, "from": endpoint(from), "to": endpoint(to)})
}

fn doc(components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
    json!({"version": 1, "components": components, "nodes": nodes, "pipes": pipes})
}

fn parse(v: &Value) -> SystemDescription {
    parse_system(&v.to_string()).unwrap_or_else(|e| panic!("test document must parse: {e:?}"))
}

fn run(v: &Value) -> Result<Graph, Vec<Issue>> {
    validate(&parse(v))
}

/// Validates a document that must be invalid and returns its issues.
fn issues_of(v: &Value) -> Vec<Issue> {
    match run(v) {
        Ok(_) => panic!("expected validation errors for {v}"),
        Err(issues) => issues,
    }
}

/// Validates a document that must be valid and returns the graph.
fn graph_of(v: &Value) -> Graph {
    run(v).unwrap_or_else(|issues| panic!("expected a valid system, got {issues:#?}"))
}

/// Issues with the given code.
fn with_code(issues: &[Issue], code: IssueCode) -> Vec<&Issue> {
    issues.iter().filter(|i| i.code == code).collect()
}

/// Asserts exactly one issue with `code` and returns it.
fn only(issues: &[Issue], code: IssueCode) -> &Issue {
    let found = with_code(issues, code);
    assert_eq!(
        found.len(),
        1,
        "expected exactly one {code:?} in {issues:#?}"
    );
    found[0]
}

fn codes(issues: &[Issue]) -> Vec<IssueCode> {
    issues.iter().map(|i| i.code).collect()
}

/// One boiler feeding one coil, with a return pipe.
fn single_loop() -> Value {
    doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![],
        vec![pipe("P1", "B1.out", "C1.in"), pipe("P2", "C1.out", "B1.in")],
    )
}

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn fixtures(sub: &str) -> Vec<(String, String)> {
    let dir = schema_dir().join("examples").join(sub);
    let mut out: Vec<_> = fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| {
            (
                p.file_name().unwrap().to_string_lossy().into_owned(),
                fs::read_to_string(&p).unwrap(),
            )
        })
        .collect();
    out.sort();
    out
}

// ---------------------------------------------------------------------------
// One test per code, section 2.5 order
// ---------------------------------------------------------------------------

#[test]
fn unsupported_version() {
    for v in [2, -1, 0] {
        let mut d = single_loop();
        d["version"] = json!(v);
        let issues = issues_of(&d);
        assert_eq!(
            codes(&issues),
            vec![IssueCode::UnsupportedVersion],
            "version {v}"
        );
        let i = &issues[0];
        assert_eq!(i.object_id, None);
        assert_eq!(i.field, None);
        assert!(i.related_ids.is_empty());
        assert!(i.message.contains(&v.to_string()), "{}", i.message);
    }
}

#[test]
fn empty_system() {
    let issues = issues_of(&doc(vec![], vec![], vec![]));
    assert_eq!(codes(&issues), vec![IssueCode::EmptySystem]);
    assert_eq!(issues[0].object_id, None);
    assert_eq!(issues[0].field, None);
    assert!(issues[0].related_ids.is_empty());
}

#[test]
fn duplicate_id_between_components() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1"), heating("C1")],
        vec![],
        vec![pipe("P1", "B1.out", "C1.in"), pipe("P2", "C1.out", "B1.in")],
    );
    let issues = issues_of(&d);
    let i = only(&issues, IssueCode::DuplicateId);
    assert_eq!(i.object_id.as_deref(), Some("C1"));
    assert_eq!(i.field.as_deref(), Some("id"));
    assert!(i.message.contains("C1"));
}

#[test]
fn duplicate_id_across_kinds() {
    // A junction and a pipe reusing component ids; one issue per later object.
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![junction("B1")],
        vec![pipe("P1", "B1.out", "C1.in"), pipe("C1", "C1.out", "B1.in")],
    );
    let issues = issues_of(&d);
    let dups = with_code(&issues, IssueCode::DuplicateId);
    assert_eq!(dups.len(), 2, "{issues:#?}");
    let ids: Vec<_> = dups
        .iter()
        .map(|i| i.object_id.as_deref().unwrap())
        .collect();
    assert_eq!(ids, ["B1", "C1"]);
    assert!(dups[0].message.contains("Junction B1") && dups[0].message.contains("Boiler B1"));
    assert!(dups[1].message.contains("Pipe C1") && dups[1].message.contains("Coil C1"));
}

#[test]
fn invalid_parameter_each_field() {
    let d = doc(
        vec![
            boiler("B1", 300.0),
            chiller("CH1", 31.9),
            coil("C1", -5.0, 20.0, "heating"),
            coil("C2", 1000.0, 0.0, "cooling"),
            coil("C3", 0.0, -3.0, "heating"),
        ],
        vec![],
        vec![
            pipe("P1", "B1.out", "B1.in"),
            pipe("P2", "CH1.out", "CH1.in"),
        ],
    );
    let issues = issues_of(&d);
    let got: Vec<(String, String)> = with_code(&issues, IssueCode::InvalidParameter)
        .iter()
        .map(|i| {
            assert!(i.related_ids.is_empty());
            (i.object_id.clone().unwrap(), i.field.clone().unwrap())
        })
        .collect();
    let want: Vec<(String, String)> = [
        ("B1", "parameters.supply_temp_f"),
        ("CH1", "parameters.supply_temp_f"),
        ("C1", "parameters.load_btu_hr"),
        ("C2", "parameters.dt_f"),
        ("C3", "parameters.load_btu_hr"),
        ("C3", "parameters.dt_f"),
    ]
    .iter()
    .map(|(a, b)| (a.to_string(), b.to_string()))
    .collect();
    assert_eq!(got, want);
}

#[test]
fn invalid_parameter_non_finite() {
    let mut desc = parse(&single_loop());
    match &mut desc.components[0] {
        Component::Boiler(s) => s.parameters.supply_temp_f = f64::NAN,
        _ => unreachable!(),
    }
    match &mut desc.components[1] {
        Component::Coil(s) => {
            s.parameters.load_btu_hr = f64::INFINITY;
            s.parameters.dt_f = f64::NAN;
        }
        _ => unreachable!(),
    }
    let issues = validate(&desc).unwrap_err();
    assert_eq!(
        codes(&issues),
        vec![IssueCode::InvalidParameter; 3],
        "{issues:#?}"
    );
}

#[test]
fn supply_temperature_bounds_are_inclusive() {
    for t in [32.0, 250.0, 180.0] {
        let d = doc(
            vec![boiler("B1", t), heating("C1")],
            vec![],
            vec![pipe("P1", "B1.out", "C1.in"), pipe("P2", "C1.out", "B1.in")],
        );
        assert!(run(&d).is_ok(), "supply {t} F must be accepted");
    }
    for t in [31.999, 250.001, -40.0] {
        let d = doc(
            vec![boiler("B1", t), heating("C1")],
            vec![],
            vec![pipe("P1", "B1.out", "C1.in"), pipe("P2", "C1.out", "B1.in")],
        );
        let issues = issues_of(&d);
        assert_eq!(
            codes(&issues),
            vec![IssueCode::InvalidParameter],
            "supply {t} F"
        );
    }
}

#[test]
fn unknown_reference_from_and_to() {
    let mut d = single_loop();
    d["pipes"] = json!([
        pipe("P1", "NOPE.out", "C1.in"),
        pipe("P2", "C1.out", "GONE.in"),
    ]);
    let issues = issues_of(&d);
    let refs = with_code(&issues, IssueCode::UnknownReference);
    assert_eq!(refs.len(), 2, "{issues:#?}");
    assert_eq!(refs[0].object_id.as_deref(), Some("P1"));
    assert_eq!(refs[0].field.as_deref(), Some("from"));
    assert!(refs[0].message.contains("NOPE"));
    assert_eq!(refs[1].object_id.as_deref(), Some("P2"));
    assert_eq!(refs[1].field.as_deref(), Some("to"));
    assert!(refs[1].message.contains("GONE"));
}

#[test]
fn unknown_reference_to_a_pipe_id() {
    let mut d = single_loop();
    d["pipes"] = json!([
        pipe("P1", "B1.out", "C1.in"),
        json!({"id": "P2", "from": {"id": "C1", "port": "out"}, "to": {"id": "P1"}}),
    ]);
    let issues = issues_of(&d);
    let i = only(&issues, IssueCode::UnknownReference);
    assert_eq!(i.object_id.as_deref(), Some("P2"));
    assert_eq!(i.field.as_deref(), Some("to"));
    assert!(i.message.contains("is a pipe"));
}

#[test]
fn invalid_port_all_variants() {
    let d = doc(
        vec![
            boiler("B1", 180.0),
            heating("C1"),
            heating("C2"),
            heating("C3"),
        ],
        vec![junction("J1")],
        vec![
            // from an `in` port
            pipe("P1", "B1.in", "J1"),
            // to an `out` port
            pipe("P2", "J1", "C1.out"),
            // component end with no port
            pipe("P3", "C2", "J1"),
            // junction end with a port
            json!({"id": "P4", "from": {"id": "J1", "port": "out"}, "to": {"id": "C3", "port": "in"}}),
        ],
    );
    let issues = issues_of(&d);
    let got: Vec<(&str, &str)> = with_code(&issues, IssueCode::InvalidPort)
        .iter()
        .map(|i| (i.object_id.as_deref().unwrap(), i.field.as_deref().unwrap()))
        .collect();
    assert_eq!(
        got,
        [("P1", "from"), ("P2", "to"), ("P3", "from"), ("P4", "from")]
    );
    assert!(
        with_code(&issues, IssueCode::InvalidPort)[0]
            .related_ids
            .is_empty()
    );
}

#[test]
fn invalid_pipe_same_object_both_ends() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "B1.in"),
            pipe("P3", "J1", "J1"),
            pipe("P4", "C1.out", "C1.in"),
        ],
    );
    let issues = issues_of(&d);
    let bad = with_code(&issues, IssueCode::InvalidPipe);
    assert_eq!(bad.len(), 2, "{issues:#?}");
    assert_eq!(bad[0].object_id.as_deref(), Some("P3"));
    assert_eq!(bad[0].related_ids, ["J1"]);
    assert_eq!(bad[1].object_id.as_deref(), Some("P4"));
    assert_eq!(bad[1].related_ids, ["C1"]);
}

#[test]
fn port_unconnected_in_and_out() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![],
        vec![pipe("P1", "B1.out", "C1.in")],
    );
    let issues = issues_of(&d);
    let un = with_code(&issues, IssueCode::PortUnconnected);
    assert_eq!(un.len(), 2, "{issues:#?}");
    let got: Vec<_> = un
        .iter()
        .map(|i| (i.object_id.as_deref().unwrap(), i.field.as_deref().unwrap()))
        .collect();
    assert_eq!(got, [("B1", "ports.in"), ("C1", "ports.out")]);
    assert!(un.iter().all(|i| i.related_ids.is_empty()));
}

#[test]
fn port_multiple_pipes_lists_the_pipes() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1"), heating("C2")],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "B1.out", "C2.in"),
            pipe("P3", "C1.out", "B1.in"),
            pipe("P4", "C2.out", "B1.in"),
        ],
    );
    let issues = issues_of(&d);
    let multi = with_code(&issues, IssueCode::PortMultiplePipes);
    assert_eq!(multi.len(), 2, "{issues:#?}");
    assert_eq!(multi[0].object_id.as_deref(), Some("B1"));
    assert_eq!(multi[0].field.as_deref(), Some("ports.in"));
    assert_eq!(multi[0].related_ids, ["P3", "P4"]);
    assert_eq!(multi[1].object_id.as_deref(), Some("B1"));
    assert_eq!(multi[1].field.as_deref(), Some("ports.out"));
    assert_eq!(multi[1].related_ids, ["P1", "P2"]);
}

#[test]
fn node_no_inlet_and_no_outlet() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "B1.in"),
            // J1 only sends, J2 only receives
            pipe("P3", "J1", "J2"),
        ],
    );
    let issues = issues_of(&d);
    let no_in = only(&issues, IssueCode::NodeNoInlet);
    assert_eq!(no_in.object_id.as_deref(), Some("J1"));
    assert_eq!(no_in.field, None);
    assert!(no_in.related_ids.is_empty());
    let no_out = only(&issues, IssueCode::NodeNoOutlet);
    assert_eq!(no_out.object_id.as_deref(), Some("J2"));
    assert_eq!(no_out.field, None);
    assert_eq!(issues.len(), 2, "{issues:#?}");
}

#[test]
fn isolated_junction_has_neither_inlet_nor_outlet() {
    let mut d = single_loop();
    d["nodes"] = json!([junction("J9")]);
    let issues = issues_of(&d);
    assert_eq!(
        codes(&issues),
        vec![IssueCode::NodeNoInlet, IssueCode::NodeNoOutlet]
    );
}

#[test]
fn no_source_coil_with_no_source_in_a_closed_loop() {
    // Two coils feeding each other: connected, but nothing drives water.
    let d = doc(
        vec![heating("C1"), heating("C2")],
        vec![],
        vec![pipe("P1", "C1.out", "C2.in"), pipe("P2", "C2.out", "C1.in")],
    );
    let issues = issues_of(&d);
    assert!(codes(&issues).iter().all(|c| *c == IssueCode::NoSource));
    let ids: Vec<_> = issues
        .iter()
        .map(|i| i.object_id.as_deref().unwrap())
        .collect();
    assert_eq!(ids, ["C1", "C2", "P1", "P2"], "every object is reported");
    assert!(
        issues
            .iter()
            .all(|i| i.field.is_none() && i.related_ids.is_empty())
    );
}

#[test]
fn no_source_only_flags_the_unfed_loop() {
    // A good boiler loop plus an independent loop with only coils.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            heating("C1"),
            heating("C8"),
            heating("C9"),
        ],
        vec![junction("J8")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "B1.in"),
            pipe("P8", "C8.out", "J8"),
            pipe("P9", "J8", "C8.in"),
            // C9 is fed from J8 but returns to C8's loop through J8 too
            pipe("P10", "J8", "C9.in"),
            pipe("P11", "C9.out", "J8"),
        ],
    );
    let issues = issues_of(&d);
    assert!(issues.iter().all(|i| i.code == IssueCode::NoSource));
    let mut ids: Vec<_> = issues
        .iter()
        .map(|i| i.object_id.as_deref().unwrap())
        .collect();
    ids.sort();
    assert_eq!(ids, ["C8", "C9", "J8", "P10", "P11", "P8", "P9"]);
}

#[test]
fn no_source_when_there_are_no_sources_at_all() {
    // Only a coil with its own return loop through a junction.
    let d = doc(
        vec![heating("C1")],
        vec![junction("J1")],
        vec![pipe("P1", "C1.out", "J1"), pipe("P2", "J1", "C1.in")],
    );
    let issues = issues_of(&d);
    assert_eq!(codes(&issues), vec![IssueCode::NoSource; 4]);
}

#[test]
fn no_source_is_not_reported_for_a_junction_fed_only_through_a_source_return() {
    // Junction J1 sits on the return side: boiler out -> coil -> J1 -> boiler in.
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "J1"),
            pipe("P3", "J1", "B1.in"),
        ],
    );
    assert!(run(&d).is_ok());
}

// ---------------------------------------------------------------------------
// Acceptance criterion 2: all issues, not fail-fast
// ---------------------------------------------------------------------------

#[test]
fn three_unrelated_errors_are_all_returned() {
    let d = doc(
        vec![
            boiler("B1", 300.0),
            heating("C1"),
            coil("C2", 1000.0, 0.0, "cooling"),
        ],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "B1.in"),
            pipe("P3", "C2.out", "GONE"),
            pipe("P4", "J1", "C2.in"),
        ],
    );
    let issues = issues_of(&d);
    // 1: B1 supply out of range; 2: C2 dT; 3: P3 unknown reference.
    let want = [
        (IssueCode::InvalidParameter, "B1"),
        (IssueCode::InvalidParameter, "C2"),
        (IssueCode::UnknownReference, "P3"),
    ];
    for (code, id) in want {
        assert!(
            issues
                .iter()
                .any(|i| i.code == code && i.object_id.as_deref() == Some(id)),
            "missing {code:?} on {id} in {issues:#?}"
        );
    }
    assert!(issues.len() >= 3);
}

#[test]
fn version_error_does_not_hide_other_errors() {
    let mut d = doc(vec![], vec![], vec![]);
    d["version"] = json!(2);
    let issues = issues_of(&d);
    assert_eq!(
        codes(&issues),
        vec![IssueCode::UnsupportedVersion, IssueCode::EmptySystem]
    );
}

#[test]
fn reachability_waits_for_the_document_checks() {
    // The coil is unreachable only because its return pipe is unconnected.
    // Only the port issue is reported, not a no_source cascade.
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![],
        vec![pipe("P1", "B1.out", "C1.in")],
    );
    let issues = issues_of(&d);
    assert!(with_code(&issues, IssueCode::NoSource).is_empty());
    assert!(!with_code(&issues, IssueCode::PortUnconnected).is_empty());
}

#[test]
fn parameter_errors_do_not_hide_no_source() {
    // Valid single loop plus an isolated C9 -> J9 -> C9 loop with no source,
    // and two bad parameter values elsewhere.
    let d = doc(
        vec![
            boiler("B1", 300.0),
            coil("C1", 1000.0, 0.0, "heating"),
            heating("C9"),
        ],
        vec![junction("J9")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "B1.in"),
            pipe("P8", "C9.out", "J9"),
            pipe("P9", "J9", "C9.in"),
        ],
    );
    let issues = issues_of(&d);
    let mut got: Vec<_> = with_code(&issues, IssueCode::InvalidParameter)
        .iter()
        .map(|i| (i.object_id.as_deref().unwrap(), i.field.as_deref().unwrap()))
        .collect();
    got.sort();
    assert_eq!(
        got,
        [
            ("B1", "parameters.supply_temp_f"),
            ("C1", "parameters.dt_f")
        ]
    );
    let mut ns: Vec<_> = with_code(&issues, IssueCode::NoSource)
        .iter()
        .map(|i| i.object_id.as_deref().unwrap())
        .collect();
    ns.sort();
    assert_eq!(ns, ["C9", "J9", "P8", "P9"]);
    assert_eq!(issues.len(), 6, "{issues:#?}");
    // Stage 1 issues come first, then no_source.
    assert_eq!(codes(&issues)[..2], [IssueCode::InvalidParameter; 2]);
}

#[test]
fn version_error_does_not_hide_no_source() {
    let mut d = doc(
        vec![heating("C9")],
        vec![junction("J9")],
        vec![pipe("P8", "C9.out", "J9"), pipe("P9", "J9", "C9.in")],
    );
    d["version"] = json!(2);
    let issues = issues_of(&d);
    assert_eq!(with_code(&issues, IssueCode::UnsupportedVersion).len(), 1);
    assert_eq!(
        with_code(&issues, IssueCode::NoSource).len(),
        4,
        "{issues:#?}"
    );
}

#[test]
fn a_bad_pipe_does_not_cascade_into_port_errors_on_its_good_end() {
    // P2 has a bad `from` port but its `to` end (B1.in) is fine, so B1's
    // return port counts it and only P2 is reported.
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            json!({"id": "P2", "from": {"id": "C1", "port": "in"}, "to": {"id": "B1", "port": "in"}}),
        ],
    );
    let issues = issues_of(&d);
    assert_eq!(
        issues
            .iter()
            .filter(|i| i.object_id.as_deref() == Some("B1"))
            .count(),
        0,
        "{issues:#?}"
    );
    only(&issues, IssueCode::InvalidPort);
}

// ---------------------------------------------------------------------------
// Acceptance criterion 3: every valid fixture validates clean
// ---------------------------------------------------------------------------

#[test]
fn every_valid_fixture_validates_with_no_issues() {
    let fx = fixtures("valid");
    assert!(fx.len() >= 6, "expected the six T2 valid fixtures");
    for (name, text) in fx {
        let desc = parse_system(&text).unwrap_or_else(|e| panic!("{name}: {e:?}"));
        match validate(&desc) {
            Ok(g) => {
                assert_eq!(g.components.len(), desc.components.len(), "{name}");
                assert_eq!(g.junctions.len(), desc.nodes.len(), "{name}");
                assert_eq!(g.pipes.len(), desc.pipes.len(), "{name}");
            }
            Err(issues) => panic!("{name} must validate clean, got {issues:#?}"),
        }
    }
}

#[test]
fn value_invalid_fixtures_are_rejected_with_the_expected_code() {
    let expected = [
        ("bad-version.json", IssueCode::UnsupportedVersion, None),
        (
            "dt-zero.json",
            IssueCode::InvalidParameter,
            Some("parameters.dt_f"),
        ),
        (
            "negative-load.json",
            IssueCode::InvalidParameter,
            Some("parameters.load_btu_hr"),
        ),
        (
            "supply-temp-too-high.json",
            IssueCode::InvalidParameter,
            Some("parameters.supply_temp_f"),
        ),
        (
            "pipe-from-in-port.json",
            IssueCode::InvalidPort,
            Some("from"),
        ),
        ("pipe-to-out-port.json", IssueCode::InvalidPort, Some("to")),
    ];
    let fx = fixtures("invalid");
    for (name, code, field) in expected {
        let (_, text) = fx.iter().find(|(n, _)| n == name).expect(name);
        let desc = parse_system(text).unwrap_or_else(|e| panic!("{name}: {e:?}"));
        let issues = validate(&desc).unwrap_err();
        let hit = issues
            .iter()
            .find(|i| i.code == code)
            .unwrap_or_else(|| panic!("{name}: no {code:?} in {issues:#?}"));
        assert_eq!(hit.field.as_deref(), field, "{name}");
    }
}

// ---------------------------------------------------------------------------
// Acceptance criterion 4: upstream sources
// ---------------------------------------------------------------------------

fn upstream(g: &Graph, coil: &str) -> Vec<String> {
    let c = g.component_index(coil).expect(coil);
    g.upstream_source_ids(c)
        .into_iter()
        .map(String::from)
        .collect()
}

#[test]
fn coil_fed_only_by_a_chiller_has_that_chiller_as_single_source() {
    let d = doc(
        vec![chiller("CH1", 44.0), cooling("C1")],
        vec![],
        vec![
            pipe("P1", "CH1.out", "C1.in"),
            pipe("P2", "C1.out", "CH1.in"),
        ],
    );
    let g = graph_of(&d);
    assert_eq!(upstream(&g, "C1"), ["CH1"]);
    // Sources themselves carry no upstream list.
    assert!(
        g.components[g.component_index("CH1").unwrap()]
            .upstream_sources
            .is_empty()
    );
}

#[test]
fn coil_downstream_of_boiler_and_chiller_in_series_lists_both() {
    // The shipped fixture: B1 -> CH1 -> C1 -> B1.
    let (_, text) = fixtures("valid")
        .into_iter()
        .find(|(n, _)| n == "boiler-chiller-series.json")
        .unwrap();
    let g = validate(&parse_system(&text).unwrap()).unwrap();
    assert_eq!(upstream(&g, "C1"), ["B1", "CH1"]);

    // And the same arrangement written with the pipes in another order and
    // with junctions between the pieces.
    let d = doc(
        vec![chiller("CH1", 44.0), boiler("B1", 120.0), cooling("C1")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("P3", "C1.out", "J2"),
            pipe("P4", "J2", "B1.in"),
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "CH1.in"),
            pipe("P5", "CH1.out", "C1.in"),
        ],
    );
    let g = graph_of(&d);
    // Ascending component index: CH1 (0) then B1 (1).
    assert_eq!(upstream(&g, "C1"), ["CH1", "B1"]);
}

#[test]
fn ac5_parallel_coils_each_have_the_boiler_upstream() {
    let (_, text) = fixtures("valid")
        .into_iter()
        .find(|(n, _)| n == "ac5-parallel-coils.json")
        .unwrap();
    let g = validate(&parse_system(&text).unwrap()).unwrap();
    let coils: Vec<_> = g.coils().collect();
    assert_eq!(coils.len(), 3);
    for c in coils {
        assert_eq!(g.upstream_source_ids(c), ["B1"]);
    }
}

#[test]
fn series_coils_both_see_the_source() {
    let (_, text) = fixtures("valid")
        .into_iter()
        .find(|(n, _)| n == "series-coils.json")
        .unwrap();
    let g = validate(&parse_system(&text).unwrap()).unwrap();
    for c in g.coils() {
        assert_eq!(g.upstream_source_ids(c).len(), 1);
    }
}

#[test]
fn two_independent_loops_do_not_share_sources() {
    let (_, text) = fixtures("valid")
        .into_iter()
        .find(|(n, _)| n == "two-loops.json")
        .unwrap();
    let desc = parse_system(&text).unwrap();
    let g = validate(&desc).unwrap();
    for c in g.coils() {
        let comp = &g.components[c];
        let want_chiller = matches!(
            desc.components.iter().find(|x| x.id() == comp.id),
            Some(Component::Coil(s)) if matches!(s.parameters.mode, fluid_engine::model::LegacyMode::Cooling)
        );
        let ups = g.upstream_source_ids(c);
        assert_eq!(ups.len(), 1, "{}: {ups:?}", comp.id);
        let src = &g.components[g.component_index(ups[0]).unwrap()];
        assert_eq!(
            matches!(src.data, ComponentData::Chiller { .. }),
            want_chiller,
            "{} fed by {}",
            comp.id,
            src.id
        );
    }
}

#[test]
fn parallel_sources_with_own_coils_do_not_list_each_other() {
    // B1 -> C1 and CH1 -> C2, both returning to one header J2 that feeds both
    // sources' return ports through J3. The shared return path must not make
    // C1 look downstream of CH1.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            chiller("CH1", 44.0),
            heating("C1"),
            cooling("C2"),
        ],
        vec![junction("J2"), junction("J3")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "CH1.out", "C2.in"),
            pipe("P3", "C1.out", "J2"),
            pipe("P4", "C2.out", "J2"),
            pipe("P5", "J2", "J3"),
            pipe("P6", "J3", "B1.in"),
            pipe("P7", "J3", "CH1.in"),
        ],
    );
    let g = graph_of(&d);
    assert_eq!(upstream(&g, "C1"), ["B1"]);
    assert_eq!(upstream(&g, "C2"), ["CH1"]);
}

#[test]
fn coil_in_series_after_another_coil_sees_the_same_source() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1"), heating("C2")],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "C2.in"),
            pipe("P3", "C2.out", "B1.in"),
        ],
    );
    let g = graph_of(&d);
    assert_eq!(upstream(&g, "C1"), ["B1"]);
    assert_eq!(upstream(&g, "C2"), ["B1"]);
}

// ---------------------------------------------------------------------------
// Graph accessors
// ---------------------------------------------------------------------------

#[test]
fn graph_gives_indexed_access_to_connections() {
    let (_, text) = fixtures("valid")
        .into_iter()
        .find(|(n, _)| n == "ac5-parallel-coils.json")
        .unwrap();
    let desc = parse_system(&text).unwrap();
    let g = validate(&desc).unwrap();

    // Ids resolve to the right kind, in document order.
    for (i, c) in desc.components.iter().enumerate() {
        assert_eq!(g.object(c.id()), Some(ObjectRef::Component(i)));
        assert_eq!(g.components[i].id, c.id());
    }
    for (i, n) in desc.nodes.iter().enumerate() {
        assert_eq!(g.junction_index(&n.id), Some(i));
    }
    for (i, p) in desc.pipes.iter().enumerate() {
        assert_eq!(g.pipe_index(&p.id), Some(i));
    }
    assert_eq!(g.object("nope"), None);
    assert_eq!(g.component_index("P1"), None);

    // Every component's in/out pipe points back at the component.
    for (i, c) in g.components.iter().enumerate() {
        assert_eq!(g.pipes[c.in_pipe].to, Vertex::Component(i), "{}", c.id);
        assert_eq!(g.pipes[c.out_pipe].from, Vertex::Component(i), "{}", c.id);
    }
    // Every junction's inlets end at it and outlets start at it; and together
    // with the components they account for every pipe end exactly once.
    let mut ends = 0;
    for (j, n) in g.junctions.iter().enumerate() {
        assert!(!n.inlets.is_empty() && !n.outlets.is_empty(), "{}", n.id);
        for &p in &n.inlets {
            assert_eq!(g.pipes[p].to, Vertex::Junction(j));
        }
        for &p in &n.outlets {
            assert_eq!(g.pipes[p].from, Vertex::Junction(j));
        }
        ends += n.inlets.len() + n.outlets.len();
    }
    ends += 2 * g.components.len();
    assert_eq!(ends, 2 * g.pipes.len());

    // The AC5 supply header has the boiler pipe in and three coil pipes out.
    let supply = g
        .junctions
        .iter()
        .find(|n| n.inlets.len() == 1 && n.outlets.len() == 3)
        .expect("supply header");
    assert_eq!(
        g.vertex_id(g.pipes[supply.inlets[0]].from),
        "B1",
        "supply header is fed by the boiler"
    );
    assert_eq!(g.sources().count(), 1);
    assert_eq!(g.coils().count(), 3);
}

#[test]
fn graph_keeps_validated_parameters() {
    let g = graph_of(&single_loop());
    assert_eq!(
        g.components[0].data,
        ComponentData::Boiler {
            supply_temp_f: 180.0
        }
    );
    assert!(g.components[0].is_source() && !g.components[0].is_coil());
    assert!(g.components[1].is_coil());
    match g.components[1].data {
        ComponentData::Coil {
            load_btu_hr, dt_f, ..
        } => {
            assert_eq!((load_btu_hr, dt_f), (-60000.0, 20.0));
        }
        other => panic!("{other:?}"),
    }
}

// ---------------------------------------------------------------------------
// Acceptance criterion 5: messages name the object and the fix
// ---------------------------------------------------------------------------

#[test]
fn every_message_names_the_object_and_says_how_to_fix_it() {
    let docs = [
        // each of these is invalid in a different way
        {
            let mut d = single_loop();
            d["version"] = json!(5);
            d
        },
        doc(vec![], vec![], vec![]),
        doc(
            vec![boiler("B1", 180.0), heating("B1")],
            vec![],
            vec![pipe("P1", "B1.out", "B1.in")],
        ),
        doc(
            vec![boiler("B1", 999.0), coil("C1", 0.0, 0.0, "heating")],
            vec![junction("J1")],
            vec![
                pipe("P1", "ZZ.out", "C1.in"),
                pipe("P2", "C1.in", "B1.in"),
                pipe("P3", "J1", "J1"),
            ],
        ),
        doc(
            vec![boiler("B1", 180.0), heating("C1"), heating("C2")],
            vec![junction("J1")],
            vec![
                pipe("P1", "B1.out", "C1.in"),
                pipe("P2", "B1.out", "C2.in"),
                pipe("P3", "C1.out", "B1.in"),
            ],
        ),
        doc(
            vec![heating("C1")],
            vec![],
            vec![pipe("P1", "C1.out", "C1.in")],
        ),
        doc(
            vec![heating("C1"), heating("C2")],
            vec![],
            vec![pipe("P1", "C1.out", "C2.in"), pipe("P2", "C2.out", "C1.in")],
        ),
    ];
    const FIX_WORDS: &[&str] = &[
        "Set ",
        "Connect",
        "Add ",
        "Remove",
        "Point ",
        "Use ",
        "Give ",
        "Enter ",
        "Fix",
        "delete",
        "use a junction",
        "Send",
    ];
    let mut seen = std::collections::BTreeSet::new();
    for d in &docs {
        for i in issues_of(d) {
            seen.insert(i.code.as_str());
            assert!(!i.message.is_empty());
            assert!(
                FIX_WORDS.iter().any(|w| i.message.contains(w)),
                "{:?} message has no fix: {}",
                i.code,
                i.message
            );
            if let Some(id) = &i.object_id {
                assert!(
                    i.message.contains(id.as_str()),
                    "{:?} message does not name {id}: {}",
                    i.code,
                    i.message
                );
            }
            assert!(i.message.ends_with('.'), "{}", i.message);
        }
    }
    // The docs above exercise most codes; the dedicated tests cover the rest.
    for code in [
        "unsupported_version",
        "empty_system",
        "duplicate_id",
        "invalid_parameter",
        "unknown_reference",
        "invalid_port",
        "invalid_pipe",
        "port_unconnected",
        "port_multiple_pipes",
    ] {
        assert!(seen.contains(code), "{code} not exercised; saw {seen:?}");
    }
}

#[test]
fn node_and_no_source_messages_name_the_object_and_fix() {
    let d = doc(
        vec![boiler("B1", 180.0), heating("C1")],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "B1.in"),
            pipe("P3", "J1", "C1.in"),
        ],
    );
    // J1 has no inlet (and C1.in has two pipes).
    let issues = issues_of(&d);
    let j = only(&issues, IssueCode::NodeNoInlet);
    assert!(
        j.message.contains("J1") && j.message.contains("Connect"),
        "{}",
        j.message
    );

    let d = doc(
        vec![heating("C1")],
        vec![],
        vec![pipe("P1", "C1.out", "C1.in")],
    );
    let _ = issues_of(&d);
    let d = doc(
        vec![heating("C1"), heating("C2")],
        vec![],
        vec![pipe("P1", "C1.out", "C2.in"), pipe("P2", "C2.out", "C1.in")],
    );
    for i in issues_of(&d) {
        assert!(
            i.message.contains(i.object_id.as_deref().unwrap()),
            "{}",
            i.message
        );
        assert!(i.message.contains("boiler or chiller"), "{}", i.message);
        assert!(i.message.contains("Connect"), "{}", i.message);
    }
}

#[test]
fn validate_is_deterministic() {
    let d = doc(
        vec![boiler("B1", 300.0), heating("C1")],
        vec![junction("J1")],
        vec![pipe("P1", "NOPE.out", "C1.in")],
    );
    assert_eq!(issues_of(&d), issues_of(&d));
}
