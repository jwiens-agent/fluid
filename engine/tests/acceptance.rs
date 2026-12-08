//! T6 acceptance tests: AC5 and chiller reference values (PLAN section 5),
//! conservation over every valid fixture, invalid fixtures, result schema,
//! and the 200-coil performance target.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use fluid_engine::calculate_json;
use fluid_engine::flow::solve_flows;
use fluid_engine::graph::{ComponentData, Graph};
use fluid_engine::model::CoilMode;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{CalculationResult, ObjectResult, Status};
use fluid_engine::validate::validate;
use jsonschema::Validator;
use serde_json::{Value, json};

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn result_schema() -> Validator {
    let text = fs::read_to_string(schema_dir().join("calculation-result.v2.schema.json")).unwrap();
    let schema: Value = serde_json::from_str(&text).unwrap();
    jsonschema::draft202012::new(&schema).unwrap()
}

/// `(name, raw text)` for every `*.json` in `schema/examples/<dir>`, sorted.
fn fixtures(dir: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = fs::read_dir(schema_dir().join("examples").join(dir))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| {
            (
                p.file_stem().unwrap().to_string_lossy().into_owned(),
                fs::read_to_string(&p).unwrap(),
            )
        })
        .collect();
    out.sort();
    assert!(!out.is_empty(), "no fixtures in {dir}");
    out
}

fn assert_schema(res: &CalculationResult, what: &str) {
    let value = serde_json::to_value(res).unwrap();
    let v = result_schema();
    let errors: Vec<String> = v.iter_errors(&value).map(|e| e.to_string()).collect();
    assert!(
        errors.is_empty(),
        "{what}: result violates schema: {errors:?}"
    );
}

fn comp<'a>(res: &'a CalculationResult, id: &str) -> &'a fluid_engine::result::ComponentResult {
    match res.results.get(id) {
        Some(ObjectResult::Boiler(c) | ObjectResult::Chiller(c) | ObjectResult::Coil(c)) => c,
        other => panic!("{id}: not a component result: {other:?}"),
    }
}

fn junction<'a>(res: &'a CalculationResult, id: &str) -> &'a fluid_engine::result::JunctionResult {
    match res.results.get(id) {
        Some(ObjectResult::Junction(j)) => j,
        other => panic!("{id}: not a junction result: {other:?}"),
    }
}

fn pipe<'a>(res: &'a CalculationResult, id: &str) -> &'a fluid_engine::result::PipeResult {
    match res.results.get(id) {
        Some(ObjectResult::Pipe(p)) => p,
        other => panic!("{id}: not a pipe result: {other:?}"),
    }
}

/// Conservation checks of PLAN T6 criterion 4 on a successful result.
fn assert_conservation(json_text: &str, res: &CalculationResult, what: &str) {
    assert_eq!(res.status, Status::Ok, "{what}: {:?}", res.errors);
    let desc = parse_system(json_text).unwrap();
    let graph: Graph = validate(&desc).unwrap();

    // Every object has a result.
    let want = graph.components.len() + graph.junctions.len() + graph.pipes.len();
    assert_eq!(res.results.len(), want, "{what}: one result per object");

    // Junction mass balance.
    for j in &graph.junctions {
        let inflow: f64 = j
            .inlets
            .iter()
            .map(|&p| pipe(res, &graph.pipes[p].id).mass_flow_lb_hr)
            .sum();
        let outflow: f64 = j
            .outlets
            .iter()
            .map(|&p| pipe(res, &graph.pipes[p].id).mass_flow_lb_hr)
            .sum();
        let rel = (inflow - outflow).abs() / inflow.max(1.0);
        assert!(rel < 1e-9, "{what}: junction {} imbalance {rel:e}", j.id);
        assert!((junction(res, &j.id).mass_flow_lb_hr - inflow).abs() <= 1e-9 * inflow.max(1.0));
    }

    // Energy balance: sum boiler loads - sum chiller loads
    //                 = sum heating loads - sum cooling loads.
    // A boiler's load is heat added, a chiller's is heat removed; a coil's
    // result is its input load.
    let (mut sources, mut coils) = (0.0, 0.0);
    for c in &graph.components {
        let load = comp(res, &c.id).load_btu_hr;
        match c.data {
            ComponentData::Boiler { .. } => sources += load,
            ComponentData::Chiller { .. } => sources -= load,
            ComponentData::Coil {
                load_btu_hr, mode, ..
            } => {
                assert_eq!(load, load_btu_hr);
                match mode {
                    CoilMode::Heating => coils += load_btu_hr,
                    CoilMode::Cooling => coils -= load_btu_hr,
                }
            }
            _ => unreachable!("water-only test: air kinds are never built here"),
        }
    }
    let scale = coils.abs().max(1.0);
    assert!(
        (sources - coils).abs() / scale < 1e-6,
        "{what}: sources {sources} vs coils {coils}"
    );

    // Governing coils deliver exactly T_in -/+ dT.
    let flows: Vec<f64> = graph
        .components
        .iter()
        .map(|c| comp(res, &c.id).mass_flow_lb_hr)
        .collect();
    let fs = solve_flows(
        &graph,
        &flows
            .iter()
            .zip(&graph.components)
            .map(|(f, c)| if c.is_coil() { *f } else { 1.0 })
            .collect::<Vec<_>>(),
    )
    .unwrap_or_else(|e| panic!("{what}: re-solving flows failed: {e:#?}"));
    for (i, c) in graph.components.iter().enumerate() {
        if let ComponentData::Coil { dt_f, mode, .. } = c.data
            && fs.series_governor[i].is_none()
        {
            let r = comp(res, &c.id);
            let want = match mode {
                CoilMode::Heating => r.inlet_temp_f - dt_f,
                CoilMode::Cooling => r.inlet_temp_f + dt_f,
            };
            assert!(
                (r.outlet_temp_f - want).abs() < 1e-6,
                "{what}: coil {} outlet {} want {want}",
                c.id,
                r.outlet_temp_f
            );
        }
    }
}

fn rel(actual: f64, expected: f64) -> f64 {
    (actual - expected).abs() / expected.abs()
}

/// One expected component row: id, flow, gpm, t_in, t_out, optional load.
struct Row(&'static str, f64, f64, f64, f64, Option<f64>);

fn check_rows(res: &CalculationResult, rows: &[Row], label: &str) {
    let mut worst: f64 = 0.0;
    let mut worst_t: f64 = 0.0;
    for Row(id, m, gpm, t_in, t_out, load) in rows {
        let r = comp(res, id);
        let devs = [
            ("mass flow", rel(r.mass_flow_lb_hr, *m)),
            ("gpm", rel(r.gpm, *gpm)),
        ];
        for (what, d) in devs {
            println!("{label} {id} {what}: deviation {:.5} %", d * 100.0);
            assert!(d < 0.005, "{label} {id} {what}: {:.4} %", d * 100.0);
            worst = worst.max(d);
        }
        if let Some(l) = load {
            let d = rel(r.load_btu_hr, *l);
            println!("{label} {id} load: deviation {:.5} %", d * 100.0);
            assert!(d < 0.005);
            worst = worst.max(d);
        }
        for (what, actual, want) in [
            ("T in", r.inlet_temp_f, *t_in),
            ("T out", r.outlet_temp_f, *t_out),
        ] {
            let d = (actual - want).abs();
            println!("{label} {id} {what}: {actual:.4} F vs {want:.4} F (|diff| {d:.5} F)");
            assert!(d < 0.05, "{label} {id} {what}: {d} F");
            worst_t = worst_t.max(d);
        }
    }
    println!(
        "{label}: worst relative deviation {:.5} %, worst temperature deviation {:.5} F",
        worst * 100.0,
        worst_t
    );
    assert!(
        worst < 0.001,
        "{label}: expected deviation < 0.1 %, got {:.5} %",
        worst * 100.0
    );
}

#[test]
fn ac5_parallel_coils_match_the_iapws95_oracle() {
    let text = &fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "ac5-parallel-coils")
        .unwrap()
        .1;
    let res = calculate_json(text);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!(res.warnings.is_empty(), "{:?}", res.warnings);
    check_rows(
        &res,
        &[
            Row("C1", 2994.925, 6.1630, 180.0, 160.0, None),
            Row("C2", 2661.556, 5.4770, 180.0, 165.0, None),
            Row("C3", 2494.621, 5.1334, 180.0, 170.0, None),
            Row("B1", 8151.102, 16.7734, 164.6938, 180.0, Some(125_000.0)),
        ],
        "AC5",
    );
    // Header pipes carry the totals.
    let p1 = pipe(&res, "P1");
    assert!(rel(p1.mass_flow_lb_hr, 8151.102) < 0.005);
    assert!((p1.temp_f - 180.0).abs() < 1e-9);
    let p8 = pipe(&res, "P8");
    assert!((p8.temp_f - 164.6938).abs() < 0.05);
    assert_conservation(text, &res, "ac5");
    assert_schema(&res, "ac5");
}

#[test]
fn chiller_parallel_matches_the_iapws95_oracle() {
    let text = &fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "chiller-parallel")
        .unwrap()
        .1;
    let res = calculate_json(text);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!(res.warnings.is_empty(), "{:?}", res.warnings);
    check_rows(
        &res,
        &[
            Row("C1", 9981.721, 19.9338, 44.0, 56.0, None),
            Row("C2", 5987.828, 11.9579, 44.0, 54.0, None),
            Row("CH1", 15969.549, 31.8917, 55.2500, 44.0, Some(180_000.0)),
        ],
        "Chiller",
    );
    assert_conservation(text, &res, "chiller");
    assert_schema(&res, "chiller");
}

#[test]
fn every_valid_fixture_calculates_and_conserves() {
    for (name, text) in fixtures("valid") {
        let res = calculate_json(&text);
        assert_eq!(res.status, Status::Ok, "{name}: {:?}", res.errors);
        assert!(res.errors.is_empty());
        assert_conservation(&text, &res, &name);
        assert_schema(&res, &name);
    }
}

#[test]
fn series_fixture_reports_the_adjusted_dt() {
    let text = &fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "series-coils")
        .unwrap()
        .1;
    let res = calculate_json(text);
    assert_eq!(res.status, Status::Ok);
    let c1 = comp(&res, "C1");
    let c2 = comp(&res, "C2");
    assert!((c1.outlet_temp_f - 160.0).abs() < 1e-6);
    // The downstream coil takes the upstream coil's flow.
    assert_eq!(c1.mass_flow_lb_hr, c2.mass_flow_lb_hr);
    for w in &res.warnings {
        assert_eq!(w.code.as_str(), "series_dt_adjusted");
        assert_eq!(w.object_id.as_deref(), Some("C2"));
        assert_eq!(w.related_ids, vec!["C1".to_owned()]);
    }
}

#[test]
fn invalid_value_fixtures_give_invalid_status_and_empty_results() {
    for (name, text) in fixtures("invalid") {
        let res = calculate_json(&text);
        assert_eq!(res.status, Status::Invalid, "{name}");
        assert!(
            res.results.is_empty(),
            "{name}: partial numbers next to errors"
        );
        assert!(!res.errors.is_empty(), "{name}");
        assert_schema(&res, &name);
    }
}

#[test]
fn status_is_ok_iff_no_errors_for_every_fixture() {
    for dir in ["valid", "invalid"] {
        for (name, text) in fixtures(dir) {
            let res = calculate_json(&text);
            assert_eq!(res.status == Status::Ok, res.errors.is_empty(), "{name}");
            if res.status == Status::Invalid {
                assert!(res.results.is_empty(), "{name}");
            }
        }
    }
}

#[test]
fn two_hundred_coils_in_parallel_compute_in_under_a_second() {
    let n = 200;
    let mut components = vec![
        json!({"id": "B1", "type": "boiler", "position": {"x": 0, "y": 0},
        "parameters": {"supply_temp_f": 180}}),
    ];
    let mut pipes = vec![
        json!({"id": "PS", "from": {"id": "B1", "port": "out"}, "to": {"id": "JS"}}),
        json!({"id": "PR", "from": {"id": "JR"}, "to": {"id": "B1", "port": "in"}}),
    ];
    for i in 0..n {
        let load = 10_000.0 + 500.0 * i as f64;
        let dt = 10.0 + (i % 11) as f64;
        components.push(
            json!({"id": format!("C{i}"), "type": "coil", "position": {"x": 0, "y": 0},
            "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": "heating"}}),
        );
        pipes.push(json!({"id": format!("PA{i}"), "from": {"id": "JS"}, "to": {"id": format!("C{i}"), "port": "in"}}));
        pipes.push(json!({"id": format!("PB{i}"), "from": {"id": format!("C{i}"), "port": "out"}, "to": {"id": "JR"}}));
    }
    let doc = json!({"version": 1, "components": components,
        "nodes": [{"id": "JS", "position": {"x": 0, "y": 0}}, {"id": "JR", "position": {"x": 0, "y": 0}}],
        "pipes": pipes});
    let text = doc.to_string();
    let start = Instant::now();
    let res = calculate_json(&text);
    let elapsed = start.elapsed();
    println!("200-coil system: {elapsed:?}");
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!(elapsed.as_secs_f64() < 1.0, "took {elapsed:?}");
    assert_conservation(&text, &res, "200 coils");
    assert_schema(&res, "200 coils");
}
