//! Tester-added checks for T5: tolerance boundary and order invariance.

use fluid_engine::flow::solve_flows;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::IssueCode;
use fluid_engine::validate::validate;
use serde_json::json;

fn series_doc() -> String {
    json!({"version": 1,
      "components": [
        {"id": "B1", "type": "boiler", "position": {"x": 0, "y": 0}, "parameters": {"supply_temp_f": 180}},
        {"id": "C1", "type": "coil", "position": {"x": 0, "y": 0}, "parameters": {"load_btu_hr": 60000, "dt_f": 20, "mode": "heating"}},
        {"id": "C2", "type": "coil", "position": {"x": 0, "y": 0}, "parameters": {"load_btu_hr": 60000, "dt_f": 20, "mode": "heating"}}],
      "nodes": [],
      "pipes": [
        {"id": "P1", "from": {"id": "B1", "port": "out"}, "to": {"id": "C1", "port": "in"}},
        {"id": "P2", "from": {"id": "C1", "port": "out"}, "to": {"id": "C2", "port": "in"}},
        {"id": "P3", "from": {"id": "C2", "port": "out"}, "to": {"id": "B1", "port": "in"}}]})
    .to_string()
}

fn run(c1: f64, c2: f64) -> Result<Vec<f64>, Vec<fluid_engine::result::Issue>> {
    let g = validate(&parse_system(&series_doc()).unwrap()).unwrap();
    let mut f = vec![0.0; g.components.len()];
    f[g.component_index("C1").unwrap()] = c1;
    f[g.component_index("C2").unwrap()] = c2;
    solve_flows(&g, &f).map(|s| s.pipe_flow)
}

#[test]
fn series_tolerance_boundary_is_half_a_percent() {
    let ok = run(1000.0, 1004.9).expect("0.49% must solve");
    assert!(ok.iter().all(|p| (p - 1000.0).abs() < 1e-9));
    let e = run(1000.0, 1005.1).expect_err("0.51% must conflict");
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].code, IssueCode::FlowConflict);
    assert_eq!(e[0].object_id.as_deref(), Some("C2"));
}

#[test]
fn series_tolerance_applies_to_lower_downstream_flow_too() {
    assert!(run(1000.0, 995.1).is_ok());
    assert!(run(1000.0, 994.0).is_err());
}
