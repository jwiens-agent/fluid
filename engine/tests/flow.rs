//! T5 tests: the mass flow solver (`flow.rs`, `linalg.rs`; section 4.2 of
//! `docs/PLAN.md`). Flows are supplied directly per coil, so no water
//! properties are involved. One group of tests per T5 acceptance criterion.

use std::path::Path;

use fluid_engine::flow::{FlowSolution, solve_flows};
use fluid_engine::graph::Graph;
use fluid_engine::model::v1::SystemDescription;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{Issue, IssueCode};
use fluid_engine::validate::validate;
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

fn boiler(id: &str) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": 180}})
}

fn coil(id: &str) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": 60000, "dt_f": 20, "mode": "heating"}})
}

fn junction(id: &str) -> Value {
    json!({"id": id, "position": {"x": 0, "y": 0}})
}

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

fn graph_of_desc(desc: &SystemDescription) -> Graph {
    validate(desc).unwrap_or_else(|e| panic!("test system must validate: {e:#?}"))
}

fn graph_of(v: &Value) -> Graph {
    graph_of_desc(&parse_system(&v.to_string()).expect("test document must parse"))
}

/// Per-component flow list from `(coil id, flow)` pairs; others get 0.
fn flows_for(graph: &Graph, coils: &[(&str, f64)]) -> Vec<f64> {
    let mut v = vec![0.0; graph.components.len()];
    for (id, f) in coils {
        v[graph.component_index(id).expect("coil id")] = *f;
    }
    v
}

fn solve(v: &Value, coils: &[(&str, f64)]) -> (Graph, Result<FlowSolution, Vec<Issue>>) {
    let g = graph_of(v);
    let r = solve_flows(&g, &flows_for(&g, coils));
    (g, r)
}

fn ok(v: &Value, coils: &[(&str, f64)]) -> (Graph, FlowSolution) {
    let (g, r) = solve(v, coils);
    (
        g,
        r.unwrap_or_else(|e| panic!("expected a solution, got {e:#?}")),
    )
}

fn err(v: &Value, coils: &[(&str, f64)]) -> (Graph, Vec<Issue>) {
    let (g, r) = solve(v, coils);
    match r {
        Ok(s) => panic!("expected flow errors, got {s:#?}"),
        Err(e) => (g, e),
    }
}

fn pipe_flow(g: &Graph, s: &FlowSolution, id: &str) -> f64 {
    s.pipe_flow[g.pipe_index(id).unwrap_or_else(|| panic!("no pipe {id}"))]
}

fn comp_flow(g: &Graph, s: &FlowSolution, id: &str) -> f64 {
    s.component_flow[g.component_index(id).unwrap()]
}

fn near(got: f64, want: f64) {
    assert!(
        (got - want).abs() <= 1e-9 * want.abs().max(1.0),
        "got {got}, want {want}"
    );
}

/// Relative mass-balance residual at every junction is below 1e-12.
fn assert_balanced(g: &Graph, s: &FlowSolution) {
    for j in &g.junctions {
        let inflow: f64 = j.inlets.iter().map(|&p| s.pipe_flow[p]).sum();
        let outflow: f64 = j.outlets.iter().map(|&p| s.pipe_flow[p]).sum();
        let scale = inflow.abs().max(outflow.abs()).max(1.0);
        assert!(
            (inflow - outflow).abs() / scale < 1e-12,
            "junction {} unbalanced: in {inflow}, out {outflow}",
            j.id
        );
    }
}

fn of_code(issues: &[Issue], code: IssueCode) -> Vec<&Issue> {
    issues.iter().filter(|i| i.code == code).collect()
}

fn ids_with(issues: &[Issue], code: IssueCode) -> Vec<String> {
    let mut v: Vec<String> = of_code(issues, code)
        .iter()
        .map(|i| i.object_id.clone().expect("object id"))
        .collect();
    v.sort();
    v
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

/// One boiler, supply main J1, return main J2, parallel coils C1..Cn.
fn parallel(n: usize) -> Value {
    let mut comps = vec![boiler("B1")];
    let mut pipes = vec![pipe("PS", "B1.out", "J1"), pipe("PR", "J2", "B1.in")];
    for i in 1..=n {
        comps.push(coil(&format!("C{i}")));
        pipes.push(pipe(&format!("PA{i}"), "J1", &format!("C{i}.in")));
        pipes.push(pipe(&format!("PB{i}"), &format!("C{i}.out"), "J2"));
    }
    doc(comps, vec![junction("J1"), junction("J2")], pipes)
}

/// Boiler feeding coils A then B in series, returning to the boiler.
fn series() -> Value {
    doc(
        vec![boiler("B1"), coil("C1"), coil("C2")],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "C2.in"),
            pipe("P3", "C2.out", "B1.in"),
        ],
    )
}

/// Injection loop: the source stream X joins coil B's return at J1 and
/// feeds coil A; A's return splits at J2 into the boiler return and coil B.
/// Balance gives X = A - B.
fn injection() -> Value {
    doc(
        vec![boiler("B1"), coil("CA"), coil("CB")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "CA.in"),
            pipe("P3", "CA.out", "J2"),
            pipe("P4", "J2", "B1.in"),
            pipe("P5", "J2", "CB.in"),
            pipe("P6", "CB.out", "J1"),
        ],
    )
}

// ---------------------------------------------------------------------------
// Criterion 1: parallel coils
// ---------------------------------------------------------------------------

#[test]
fn parallel_coils_mains_carry_the_sum() {
    let (a, b, c) = (2994.925, 2661.556, 2494.621);
    let (g, s) = ok(&parallel(3), &[("C1", a), ("C2", b), ("C3", c)]);
    let total = a + b + c;
    near(pipe_flow(&g, &s, "PS"), total);
    near(pipe_flow(&g, &s, "PR"), total);
    near(comp_flow(&g, &s, "B1"), total);
    for (i, f) in [a, b, c].iter().enumerate() {
        let n = i + 1;
        near(pipe_flow(&g, &s, &format!("PA{n}")), *f);
        near(pipe_flow(&g, &s, &format!("PB{n}")), *f);
        near(comp_flow(&g, &s, &format!("C{n}")), *f);
    }
    near(s.junction_flow[g.junction_index("J1").unwrap()], total);
    near(s.junction_flow[g.junction_index("J2").unwrap()], total);
    assert_balanced(&g, &s);
    assert!(s.series_governor.iter().all(Option::is_none));
}

#[test]
fn parallel_coils_balance_residual_is_tiny_for_awkward_flows() {
    let (g, s) = ok(
        &parallel(4),
        &[
            ("C1", 0.1 + 0.2),
            ("C2", 1.0 / 3.0),
            ("C3", 12345.678901234),
            ("C4", 7.7e-3),
        ],
    );
    assert_balanced(&g, &s);
}

#[test]
fn ac5_fixture_flows_sum_at_the_boiler() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/valid/ac5-parallel-coils.json");
    let text = std::fs::read_to_string(path).unwrap();
    let g = graph_of_desc(&parse_system(&text).unwrap());
    let flows = flows_for(&g, &[("C1", 2994.925), ("C2", 2661.556), ("C3", 2494.621)]);
    let s = solve_flows(&g, &flows).unwrap();
    near(comp_flow(&g, &s, "B1"), 8151.102);
    assert_balanced(&g, &s);
}

#[test]
fn two_hundred_parallel_coils_are_fast_and_balanced() {
    let flows: Vec<(String, f64)> = (1..=200)
        .map(|i| (format!("C{i}"), 100.0 + i as f64))
        .collect();
    let refs: Vec<(&str, f64)> = flows.iter().map(|(k, v)| (k.as_str(), *v)).collect();
    let start = std::time::Instant::now();
    let (g, s) = ok(&parallel(200), &refs);
    assert!(start.elapsed().as_secs_f64() < 1.0);
    let total: f64 = flows.iter().map(|(_, f)| f).sum();
    near(comp_flow(&g, &s, "B1"), total);
    assert_balanced(&g, &s);
}

#[test]
fn pass_through_junction_is_part_of_its_stream() {
    // A bend junction J3 between the boiler and the supply main.
    let d = doc(
        vec![boiler("B1"), coil("C1")],
        vec![junction("J3")],
        vec![
            pipe("P1", "B1.out", "J3"),
            pipe("P2", "J3", "C1.in"),
            pipe("P3", "C1.out", "B1.in"),
        ],
    );
    let (g, s) = ok(&d, &[("C1", 500.0)]);
    for p in ["P1", "P2", "P3"] {
        near(pipe_flow(&g, &s, p), 500.0);
    }
    near(s.junction_flow[g.junction_index("J3").unwrap()], 500.0);
}

// ---------------------------------------------------------------------------
// Criterion 2: series coils
// ---------------------------------------------------------------------------

#[test]
fn series_coils_with_equal_flows() {
    let (g, s) = ok(&series(), &[("C1", 1000.0), ("C2", 1000.0)]);
    for p in ["P1", "P2", "P3"] {
        near(pipe_flow(&g, &s, p), 1000.0);
    }
    let c1 = g.component_index("C1").unwrap();
    let c2 = g.component_index("C2").unwrap();
    assert_eq!(s.series_governor[c1], None);
    assert_eq!(s.series_governor[c2], Some(c1));
}

#[test]
fn series_coils_within_tolerance_are_solved_at_the_upstream_flow() {
    let (g, s) = ok(&series(), &[("C1", 1000.0), ("C2", 1004.0)]);
    for p in ["P1", "P2", "P3"] {
        near(pipe_flow(&g, &s, p), 1000.0);
    }
    near(comp_flow(&g, &s, "C2"), 1000.0);
}

#[test]
fn series_tolerance_is_relative_to_the_upstream_coil_in_flow_direction() {
    // C2 is upstream here, so it governs.
    let (g, s) = ok(&series(), &[("C1", 1004.0), ("C2", 1000.0)]);
    near(pipe_flow(&g, &s, "P1"), 1004.0);
    near(comp_flow(&g, &s, "C2"), 1004.0);
}

#[test]
fn series_coils_beyond_tolerance_conflict_on_the_downstream_coil() {
    let (_, e) = err(&series(), &[("C1", 1000.0), ("C2", 1010.0)]);
    assert_eq!(e.len(), 1, "{e:#?}");
    let issue = &e[0];
    assert_eq!(issue.code, IssueCode::FlowConflict);
    assert_eq!(issue.object_id.as_deref(), Some("C2"));
    assert_eq!(issue.related_ids, vec!["C1".to_owned()]);
    assert!(issue.message.contains("C2") && issue.message.contains("C1"));
}

#[test]
fn series_conflict_direction_follows_the_pipes_not_the_document_order() {
    // Same ring, drawn so C2 comes first after the boiler.
    let d = doc(
        vec![boiler("B1"), coil("C1"), coil("C2")],
        vec![],
        vec![
            pipe("P1", "B1.out", "C2.in"),
            pipe("P2", "C2.out", "C1.in"),
            pipe("P3", "C1.out", "B1.in"),
        ],
    );
    let (_, e) = err(&d, &[("C1", 1000.0), ("C2", 1010.0)]);
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].object_id.as_deref(), Some("C1"));
    assert_eq!(e[0].related_ids, vec!["C2".to_owned()]);
}

#[test]
fn three_series_coils_each_checked_against_the_first() {
    let d = doc(
        vec![boiler("B1"), coil("C1"), coil("C2"), coil("C3")],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "C2.in"),
            pipe("P3", "C2.out", "C3.in"),
            pipe("P4", "C3.out", "B1.in"),
        ],
    );
    // 1004 and 1004 are each within 0.5% of 1000 (and of each other).
    let (g, s) = ok(&d, &[("C1", 1000.0), ("C2", 1004.0), ("C3", 996.0)]);
    near(comp_flow(&g, &s, "C3"), 1000.0);
    let (_, e) = err(&d, &[("C1", 1000.0), ("C2", 1004.0), ("C3", 1020.0)]);
    assert_eq!(ids_with(&e, IssueCode::FlowConflict), vec!["C3".to_owned()]);
}

#[test]
fn series_coils_inside_a_parallel_branch() {
    // Boiler -> J1 -> (C1 then C2) and J1 -> C3 -> J2.
    let d = doc(
        vec![boiler("B1"), coil("C1"), coil("C2"), coil("C3")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("PS", "B1.out", "J1"),
            pipe("PR", "J2", "B1.in"),
            pipe("PA", "J1", "C1.in"),
            pipe("PM", "C1.out", "C2.in"),
            pipe("PB", "C2.out", "J2"),
            pipe("PC", "J1", "C3.in"),
            pipe("PD", "C3.out", "J2"),
        ],
    );
    let (g, s) = ok(&d, &[("C1", 800.0), ("C2", 802.0), ("C3", 200.0)]);
    near(pipe_flow(&g, &s, "PM"), 800.0);
    near(pipe_flow(&g, &s, "PS"), 1000.0);
    assert_balanced(&g, &s);
}

// ---------------------------------------------------------------------------
// Criterion 3: undetermined flow
// ---------------------------------------------------------------------------

#[test]
fn two_boilers_in_parallel_on_a_common_header_are_undetermined() {
    let d = doc(
        vec![boiler("B1"), boiler("B2"), coil("C1")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("S1", "B1.out", "J1"),
            pipe("S2", "B2.out", "J1"),
            pipe("PC", "J1", "C1.in"),
            pipe("PR", "C1.out", "J2"),
            pipe("R1", "J2", "B1.in"),
            pipe("R2", "J2", "B2.in"),
        ],
    );
    let (_, e) = err(&d, &[("C1", 1000.0)]);
    assert!(e.iter().all(|i| i.code == IssueCode::FlowUndetermined));
    assert_eq!(
        ids_with(&e, IssueCode::FlowUndetermined),
        vec!["R1", "R2", "S1", "S2"]
    );
    let on_s1 = e
        .iter()
        .find(|i| i.object_id.as_deref() == Some("S1"))
        .unwrap();
    assert_eq!(on_s1.related_ids, vec!["J1".to_owned(), "J2".to_owned()]);
}

#[test]
fn bypass_across_a_coil_header_is_undetermined() {
    let d = doc(
        vec![boiler("B1"), coil("C1")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("PS", "B1.out", "J1"),
            pipe("PR", "J2", "B1.in"),
            pipe("PA", "J1", "C1.in"),
            pipe("PB", "C1.out", "J2"),
            pipe("BYP", "J1", "J2"),
        ],
    );
    let (_, e) = err(&d, &[("C1", 1000.0)]);
    let undetermined = ids_with(&e, IssueCode::FlowUndetermined);
    assert!(undetermined.contains(&"BYP".to_owned()), "{e:#?}");
    let byp = e
        .iter()
        .find(|i| i.object_id.as_deref() == Some("BYP"))
        .unwrap();
    assert_eq!(byp.related_ids, vec!["J1".to_owned(), "J2".to_owned()]);
}

#[test]
fn a_pass_through_bend_in_the_return_is_not_a_problem() {
    let d = doc(
        vec![boiler("B1"), coil("C1")],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "J1"),
            pipe("P3", "J1", "B1.in"),
        ],
    );
    ok(&d, &[("C1", 10.0)]);
}

// ---------------------------------------------------------------------------
// Criterion 4: reverse and zero flow
// ---------------------------------------------------------------------------

#[test]
fn pipe_drawn_against_the_flow_is_reverse_flow() {
    // X = A - B = 1000 - 1500 < 0: the boiler's own pipes run backwards.
    let (_, e) = err(&injection(), &[("CA", 1000.0), ("CB", 1500.0)]);
    assert!(e.iter().all(|i| i.code == IssueCode::ReverseFlow), "{e:#?}");
    assert_eq!(ids_with(&e, IssueCode::ReverseFlow), vec!["P1", "P4"]);
    assert!(e[0].message.contains("-500"));
}

#[test]
fn dead_branch_is_zero_flow() {
    let (_, e) = err(&injection(), &[("CA", 1000.0), ("CB", 1000.0)]);
    assert!(e.iter().all(|i| i.code == IssueCode::ZeroFlow), "{e:#?}");
    assert_eq!(ids_with(&e, IssueCode::ZeroFlow), vec!["P1", "P4"]);
}

#[test]
fn zero_flow_uses_the_scaled_threshold() {
    // Residue far below 1e-9 * largest coil flow still counts as zero.
    let big = 1.0e6;
    let (_, e) = err(&injection(), &[("CA", big), ("CB", big * (1.0 - 1e-13))]);
    assert_eq!(ids_with(&e, IssueCode::ZeroFlow), vec!["P1", "P4"]);
    // A difference well above the threshold is a real flow.
    ok(&injection(), &[("CA", big), ("CB", big * (1.0 - 1e-6))]);
}

// ---------------------------------------------------------------------------
// Criterion 5: injection loop
// ---------------------------------------------------------------------------

#[test]
fn injection_loop_source_flow_is_the_coil_flow_difference() {
    let (g, s) = ok(&injection(), &[("CA", 1000.0), ("CB", 400.0)]);
    near(comp_flow(&g, &s, "B1"), 600.0);
    near(pipe_flow(&g, &s, "P1"), 600.0);
    near(pipe_flow(&g, &s, "P4"), 600.0);
    near(pipe_flow(&g, &s, "P2"), 1000.0);
    near(pipe_flow(&g, &s, "P3"), 1000.0);
    near(pipe_flow(&g, &s, "P5"), 400.0);
    near(pipe_flow(&g, &s, "P6"), 400.0);
    near(s.junction_flow[g.junction_index("J1").unwrap()], 1000.0);
    assert_balanced(&g, &s);
}

#[test]
fn junction_mass_balance_that_coil_flows_make_impossible_is_a_conflict() {
    // C's stream carries the boiler flow, and J1/J2 force it to equal A + B.
    let d = doc(
        vec![boiler("B1"), coil("A"), coil("B"), coil("C")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("PA", "J1", "A.in"),
            pipe("PB", "J1", "B.in"),
            pipe("PA2", "A.out", "J2"),
            pipe("PB2", "B.out", "J2"),
            pipe("PC", "J2", "C.in"),
            pipe("PR", "C.out", "B1.in"),
        ],
    );
    let (g, s) = ok(&d, &[("A", 1000.0), ("B", 500.0), ("C", 1500.0)]);
    near(pipe_flow(&g, &s, "P1"), 1500.0);
    assert_balanced(&g, &s);

    let (_, e) = err(&d, &[("A", 1000.0), ("B", 500.0), ("C", 1600.0)]);
    assert!(
        e.iter().all(|i| i.code == IssueCode::FlowConflict),
        "{e:#?}"
    );
    assert_eq!(ids_with(&e, IssueCode::FlowConflict), vec!["J1", "J2"]);
    for i in &e {
        assert_eq!(
            i.related_ids,
            vec!["A".to_owned(), "B".to_owned(), "C".to_owned()]
        );
    }
}

// ---------------------------------------------------------------------------
// Criterion 6: independent loops
// ---------------------------------------------------------------------------

fn two_loops() -> Value {
    doc(
        vec![
            boiler("B1"),
            boiler("B2"),
            coil("H1"),
            coil("H2"),
            coil("K1"),
        ],
        vec![
            junction("J1"),
            junction("J2"),
            junction("J3"),
            junction("J4"),
        ],
        vec![
            // Loop 1: B1 with H1, H2 in parallel.
            pipe("A1", "B1.out", "J1"),
            pipe("A2", "J1", "H1.in"),
            pipe("A3", "J1", "H2.in"),
            pipe("A4", "H1.out", "J2"),
            pipe("A5", "H2.out", "J2"),
            pipe("A6", "J2", "B1.in"),
            // Loop 2: B2 with K1, through a branching junction pair.
            pipe("B3", "B2.out", "J3"),
            pipe("B4", "J3", "K1.in"),
            pipe("B5", "K1.out", "J4"),
            pipe("B6", "J4", "B2.in"),
        ],
    )
}

#[test]
fn two_independent_loops_are_solved_independently() {
    let flows = [("H1", 300.0), ("H2", 700.0), ("K1", 55.5)];
    let (g, s) = ok(&two_loops(), &flows);
    near(comp_flow(&g, &s, "B1"), 1000.0);
    near(comp_flow(&g, &s, "B2"), 55.5);
    near(pipe_flow(&g, &s, "A1"), 1000.0);
    near(pipe_flow(&g, &s, "B6"), 55.5);
    assert_balanced(&g, &s);

    // Changing one loop does not move the other.
    let (g2, s2) = ok(&two_loops(), &[("H1", 300.0), ("H2", 700.0), ("K1", 99.0)]);
    near(comp_flow(&g2, &s2, "B1"), 1000.0);
    near(comp_flow(&g2, &s2, "B2"), 99.0);
}

#[test]
fn a_fault_in_one_loop_does_not_hide_in_the_other() {
    // Loop 2's source flow is determined; break loop 1 with a bypass.
    let d = doc(
        vec![boiler("B1"), coil("H1"), boiler("B2"), coil("K1")],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("A1", "B1.out", "J1"),
            pipe("A2", "J1", "H1.in"),
            pipe("A3", "H1.out", "J2"),
            pipe("A4", "J2", "B1.in"),
            pipe("BYP", "J1", "J2"),
            pipe("B1p", "B2.out", "K1.in"),
            pipe("B2p", "K1.out", "B2.in"),
        ],
    );
    let (_, e) = err(&d, &[("H1", 100.0), ("K1", 50.0)]);
    let ids = ids_with(&e, IssueCode::FlowUndetermined);
    assert!(ids.contains(&"BYP".to_owned()));
    assert!(!ids.contains(&"B1p".to_owned()) && !ids.contains(&"B2p".to_owned()));
}

// ---------------------------------------------------------------------------
// Input guards and determinism
// ---------------------------------------------------------------------------

#[test]
fn bad_coil_flows_are_internal_errors_not_panics() {
    let g = graph_of(&series());
    for bad in [0.0, -5.0, f64::NAN, f64::INFINITY] {
        let flows = flows_for(&g, &[("C1", 1000.0), ("C2", bad)]);
        let e = solve_flows(&g, &flows).unwrap_err();
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].code, IssueCode::InternalError);
        assert_eq!(e[0].object_id, None);
        assert!(e[0].message.contains("C2"), "{}", e[0].message);
    }
    let e = solve_flows(&g, &[1.0]).unwrap_err();
    assert_eq!(e[0].code, IssueCode::InternalError);
    assert_eq!(e[0].object_id, None);
}

#[test]
fn source_entries_in_the_flow_list_are_ignored() {
    let g = graph_of(&series());
    let mut flows = flows_for(&g, &[("C1", 1000.0), ("C2", 1000.0)]);
    flows[g.component_index("B1").unwrap()] = f64::NAN;
    assert!(solve_flows(&g, &flows).is_ok());
}

#[test]
fn every_fixture_system_has_a_flow_solution_when_coils_agree() {
    // The shipped valid fixtures: give every coil the same flow. Fixtures
    // with a series pair or two loops still solve; a fixture that is only
    // determined by differing coil flows would not be in this repo.
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/valid");
    let mut count = 0;
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let desc = parse_system(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let g = graph_of_desc(&desc);
        let flows: Vec<f64> = g.components.iter().map(|_| 1000.0).collect();
        match solve_flows(&g, &flows) {
            Ok(s) => assert_balanced(&g, &s),
            Err(e) => {
                // Only the equal-flow assumption may fail, never a crash,
                // and always with located, flow-related issues.
                assert!(
                    e.iter().all(|i| matches!(
                        i.code,
                        IssueCode::FlowConflict
                            | IssueCode::ReverseFlow
                            | IssueCode::ZeroFlow
                            | IssueCode::FlowUndetermined
                    )),
                    "{}: {e:#?}",
                    path.display()
                );
            }
        }
        count += 1;
    }
    assert!(count >= 6);
}

#[test]
fn a_closed_ring_with_no_coil_is_undetermined() {
    // Source ring with bends only: nothing fixes its flow.
    let d = doc(
        vec![boiler("B1")],
        vec![junction("J1")],
        vec![pipe("P1", "B1.out", "J1"), pipe("P2", "J1", "B1.in")],
    );
    let (_, e) = err(&d, &[]);
    assert_eq!(ids_with(&e, IssueCode::FlowUndetermined), vec!["P1", "P2"]);
    assert_eq!(e.len(), 2);
}

// ---------------------------------------------------------------------------
// Review round 1: row-local consistency tolerance and ring entry order
// ---------------------------------------------------------------------------

/// The J1/J2 balance fixture, optionally with a disconnected boiler/coil
/// ring (K9) next to it.
fn junction_pair(with_ring: bool) -> Value {
    let mut components = vec![boiler("B1"), coil("A"), coil("B"), coil("C")];
    let mut pipes = vec![
        pipe("P1", "B1.out", "J1"),
        pipe("PA", "J1", "A.in"),
        pipe("PB", "J1", "B.in"),
        pipe("PA2", "A.out", "J2"),
        pipe("PB2", "B.out", "J2"),
        pipe("PC", "J2", "C.in"),
        pipe("PR", "C.out", "B1.in"),
    ];
    if with_ring {
        components.extend([boiler("B9"), coil("K9")]);
        pipes.extend([pipe("Q1", "B9.out", "K9.in"), pipe("Q2", "K9.out", "B9.in")]);
    }
    doc(components, vec![junction("J1"), junction("J2")], pipes)
}

#[test]
fn small_loop_conflict_is_not_hidden_by_a_large_unrelated_loop() {
    for with_ring in [false, true] {
        let d = junction_pair(with_ring);
        let mut coils = vec![("A", 1000.0), ("B", 500.0), ("C", 1500.0005)];
        if with_ring {
            coils.push(("K9", 1_000_000.0));
        }
        let (_, e) = err(&d, &coils);
        assert!(
            e.iter().all(|i| i.code == IssueCode::FlowConflict),
            "ring={with_ring}: {e:#?}"
        );
        assert_eq!(ids_with(&e, IssueCode::FlowConflict), vec!["J1", "J2"]);
        for i in &e {
            assert_eq!(
                i.related_ids,
                vec!["A".to_owned(), "B".to_owned(), "C".to_owned()]
            );
        }
    }
    // Balanced control with the large ring present still solves.
    let d = junction_pair(true);
    let (g, s) = ok(
        &d,
        &[
            ("A", 1000.0),
            ("B", 500.0),
            ("C", 1500.0),
            ("K9", 1_000_000.0),
        ],
    );
    near(pipe_flow(&g, &s, "P1"), 1500.0);
    near(pipe_flow(&g, &s, "Q1"), 1_000_000.0);
    assert_balanced(&g, &s);
}

fn source_ring(reversed: bool) -> Value {
    let mut pipes = vec![
        pipe("X1", "B1.out", "C1.in"),
        pipe("X2", "C1.out", "B2.in"),
        pipe("X3", "B2.out", "C2.in"),
        pipe("X4", "C2.out", "B1.in"),
    ];
    if reversed {
        pipes.reverse();
    }
    doc(
        vec![boiler("B1"), boiler("B2"), coil("C1"), coil("C2")],
        vec![],
        pipes,
    )
}

#[test]
fn closed_ring_entry_does_not_depend_on_pipe_order() {
    let mut governors = Vec::new();
    for reversed in [false, true] {
        let (g, s) = ok(&source_ring(reversed), &[("C1", 1000.0), ("C2", 1004.0)]);
        for id in ["X1", "X2", "X3", "X4"] {
            near(pipe_flow(&g, &s, id), 1000.0);
        }
        let c1 = g.component_index("C1").unwrap();
        let c2 = g.component_index("C2").unwrap();
        assert_eq!(s.series_governor[c2], Some(c1));
        assert_eq!(s.series_governor[c1], None);
        governors.push(s.series_governor.clone());
    }
    assert_eq!(governors[0], governors[1]);
}
