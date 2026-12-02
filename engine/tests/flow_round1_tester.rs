//! Tester-added checks for T5 review round 1: tolerance edges and
//! source-less ring entry order.

use fluid_engine::flow::solve_flows;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::IssueCode;
use fluid_engine::validate::validate;
use serde_json::{Value, json};

fn boiler(id: &str) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0}, "parameters": {"supply_temp_f": 180}})
}
fn coil(id: &str) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0}, "parameters": {"load_btu_hr": 60000, "dt_f": 20, "mode": "heating"}})
}
fn end(e: (&str, &str)) -> Value {
    if e.0.starts_with('J') {
        json!({"id": e.0})
    } else {
        json!({"id": e.0, "port": e.1})
    }
}
fn pipe(id: &str, from: (&str, &str), to: (&str, &str)) -> Value {
    json!({"id": id, "from": end(from), "to": end(to)})
}

/// J1/J2 parallel pair; optional big unrelated ring.
fn pair_doc(with_ring: bool) -> String {
    let mut comps = vec![boiler("B1"), coil("A"), coil("B"), coil("C")];
    let mut pipes = vec![
        pipe("P1", ("B1", "out"), ("J1", "in")),
        pipe("PA", ("J1", "out"), ("A", "in")),
        pipe("PB", ("J1", "out"), ("B", "in")),
        pipe("PA2", ("A", "out"), ("J2", "in")),
        pipe("PB2", ("B", "out"), ("J2", "in")),
        pipe("PC", ("J2", "out"), ("C", "in")),
        pipe("PR", ("C", "out"), ("B1", "in")),
    ];
    if with_ring {
        comps.extend([boiler("B9"), coil("K9")]);
        pipes.push(pipe("Q1", ("B9", "out"), ("K9", "in")));
        pipes.push(pipe("Q2", ("K9", "out"), ("B9", "in")));
    }
    json!({"version": 1, "components": comps,
      "nodes": [{"id": "J1", "position": {"x": 0, "y": 0}}, {"id": "J2", "position": {"x": 0, "y": 0}}],
      "pipes": pipes})
    .to_string()
}

fn solve_pair(with_ring: bool, c: f64) -> Result<(), Vec<fluid_engine::result::Issue>> {
    let g = validate(&parse_system(&pair_doc(with_ring)).unwrap()).unwrap();
    let mut f = vec![0.0; g.components.len()];
    for (id, v) in [("A", 1000.0), ("B", 500.0), ("C", c)] {
        f[g.component_index(id).unwrap()] = v;
    }
    if with_ring {
        f[g.component_index("K9").unwrap()] = 1_000_000.0;
    }
    solve_flows(&g, &f).map(|_| ())
}

#[test]
fn row_tolerance_scales_with_the_row_not_the_system() {
    // Row scale is ~3000, so the bound is ~3e-6: 1e-7 is rounding noise, 1e-3 is real.
    for with_ring in [false, true] {
        assert!(
            solve_pair(with_ring, 1500.0000001).is_ok(),
            "ring={with_ring}"
        );
        let e = solve_pair(with_ring, 1500.001).unwrap_err();
        assert!(e.iter().all(|i| i.code == IssueCode::FlowConflict));
    }
}

/// Ring B2 -> C1 -> B10 -> C2 -> B2. Ids compare byte-wise, so "B10" < "B2".
fn two_source_ring(order: &[usize]) -> String {
    let all = [
        pipe("Z1", ("B2", "out"), ("C1", "in")),
        pipe("Z2", ("C1", "out"), ("B10", "in")),
        pipe("Z3", ("B10", "out"), ("C2", "in")),
        pipe("Z4", ("C2", "out"), ("B2", "in")),
    ];
    let pipes: Vec<Value> = order.iter().map(|&i| all[i].clone()).collect();
    json!({"version": 1, "components": [boiler("B2"), coil("C1"), boiler("B10"), coil("C2")],
      "nodes": [], "pipes": pipes})
    .to_string()
}

#[test]
fn ring_entry_is_the_bytewise_smallest_source_id_in_any_record_order() {
    let mut results = Vec::new();
    for order in [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]] {
        let g = validate(&parse_system(&two_source_ring(&order)).unwrap()).expect("must validate");
        let mut f = vec![0.0; g.components.len()];
        f[g.component_index("C1").unwrap()] = 1004.0;
        f[g.component_index("C2").unwrap()] = 1000.0;
        let s = solve_flows(&g, &f).expect("within 0.5%");
        let c1 = g.component_index("C1").unwrap();
        let c2 = g.component_index("C2").unwrap();
        // Entry is the out pipe of B10 (Z3), so C2 is upstream and governs.
        assert_eq!(s.series_governor[c1], Some(c2));
        assert_eq!(s.series_governor[c2], None);
        assert!(s.pipe_flow.iter().all(|x| (x - 1000.0).abs() < 1e-9));
        results.push(s.series_governor.clone());
    }
    assert!(results.windows(2).all(|w| w[0] == w[1]));
}
