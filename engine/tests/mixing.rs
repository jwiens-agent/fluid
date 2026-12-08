//! T6 mixing tests: enthalpy mixing at converging junctions (AC6), a
//! three-inlet mix and a mixed-scale mix, each checked against a hand energy
//! balance computed here from `water::enthalpy_btu_lb`.
#![allow(dead_code)]
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::flow::solve_flows;
use fluid_engine::graph::{ComponentData, Graph};
use fluid_engine::model::CoilMode;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{CalculationResult, ObjectResult, Status};
use fluid_engine::validate::validate;
use fluid_engine::{calculate_json, water};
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

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

fn boiler(id: &str, t: f64) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": t}})
}

fn coil(id: &str, load: f64, dt: f64, mode: &str) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": mode}})
}

fn junction_json(id: &str) -> Value {
    json!({"id": id, "position": {"x": 0, "y": 0}})
}

fn endpoint(spec: &str) -> Value {
    match spec.split_once('.') {
        Some((id, port)) => json!({"id": id, "port": port}),
        None => json!({"id": spec}),
    }
}

fn pipe_json(id: &str, from: &str, to: &str) -> Value {
    json!({"id": id, "from": endpoint(from), "to": endpoint(to)})
}

fn doc(components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
    json!({"version": 1, "components": components, "nodes": nodes, "pipes": pipes})
}

/// Calculates `d`, checks the result against the result schema and the
/// result invariants, and returns the document text with the result.
fn run(d: &Value) -> (String, CalculationResult) {
    let text = d.to_string();
    let res = calculate_json(&text);
    assert_schema(&res, "test document");
    assert_eq!(res.status == Status::Ok, res.errors.is_empty());
    if res.status == Status::Invalid {
        assert!(res.results.is_empty(), "partial numbers next to errors");
    }
    (text, res)
}

fn h(t: f64) -> f64 {
    water::enthalpy_btu_lb(t).unwrap()
}

/// One source branch: a boiler at `supply` F followed by a heating coil whose
/// load is computed from `water::enthalpy_btu_lb` so the coil delivers exactly
/// `flow` lb/hr at `supply - dt` F.
struct Branch {
    supply: f64,
    flow: f64,
    dt: f64,
}

impl Branch {
    fn outlet(&self) -> f64 {
        self.supply - self.dt
    }
}

/// Branches converge on junction `J1`, flow through `PM` to `J2`, and `J2`
/// splits the return back to every boiler.
fn converging(branches: &[Branch]) -> Value {
    let mut components = Vec::new();
    let mut pipes = Vec::new();
    for (i, b) in branches.iter().enumerate() {
        let n = i + 1;
        let load = b.flow * (h(b.supply) - h(b.outlet()));
        components.push(boiler(&format!("B{n}"), b.supply));
        components.push(coil(&format!("C{n}"), load, b.dt, "heating"));
        pipes.push(pipe_json(
            &format!("Pa{n}"),
            &format!("B{n}.out"),
            &format!("C{n}.in"),
        ));
        pipes.push(pipe_json(&format!("Pb{n}"), &format!("C{n}.out"), "J1"));
        pipes.push(pipe_json(&format!("Pr{n}"), "J2", &format!("B{n}.in")));
    }
    pipes.push(pipe_json("PM", "J1", "J2"));
    doc(
        components,
        vec![junction_json("J1"), junction_json("J2")],
        pipes,
    )
}

/// The hand energy balance: mass-weighted enthalpy, inverted to a temperature.
fn hand_mix(branches: &[Branch]) -> f64 {
    let total: f64 = branches.iter().map(|b| b.flow).sum();
    let h_mix: f64 = branches.iter().map(|b| b.flow * h(b.outlet())).sum::<f64>() / total;
    water::temperature_from_enthalpy_f(h_mix).unwrap()
}

fn check_converging(branches: &[Branch], label: &str) -> f64 {
    let d = converging(branches);
    let (text, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{label}: {:?}", res.errors);
    let total: f64 = branches.iter().map(|b| b.flow).sum();
    let want = hand_mix(branches);
    let got = junction(&res, "J1").temp_f;
    println!("{label}: engine {got:.6} F, hand balance {want:.6} F");
    assert!((got - want).abs() < 1e-6, "{label}: {got} vs {want}");
    assert!((junction(&res, "J1").mass_flow_lb_hr - total).abs() < 1e-6 * total);
    // Each coil delivered the designed flow and outlet.
    for (i, b) in branches.iter().enumerate() {
        let c = comp(&res, &format!("C{}", i + 1));
        assert!(
            rel(c.mass_flow_lb_hr, b.flow) < 1e-9,
            "{label}: C{} flow",
            i + 1
        );
        assert!((c.outlet_temp_f - b.outlet()).abs() < 1e-6);
        // Diverging junction: the return pipes leave at the mixed temperature.
        let back = pipe(&res, &format!("Pr{}", i + 1));
        assert!((back.temp_f - want).abs() < 1e-6);
        assert!((comp(&res, &format!("B{}", i + 1)).inlet_temp_f - want).abs() < 1e-6);
    }
    assert!((junction(&res, "J2").temp_f - want).abs() < 1e-6);
    assert_conservation(&text, &res, label);
    got
}

fn rel(actual: f64, expected: f64) -> f64 {
    (actual - expected).abs() / expected.abs()
}

#[test]
fn ac6_two_inlets_1000_at_180_and_3000_at_140_mix_to_150_0115() {
    let got = check_converging(
        &[
            Branch {
                supply: 200.0,
                flow: 1000.0,
                dt: 20.0,
            },
            Branch {
                supply: 160.0,
                flow: 3000.0,
                dt: 20.0,
            },
        ],
        "AC6",
    );
    println!("AC6 mixed temperature {got:.4} F (oracle 150.0115 F)");
    assert!((got - 150.0115).abs() < 0.01, "got {got}");
    // A plain mass-weighted average of temperatures would be 150.0000 F:
    // enthalpy mixing must be what the engine does.
    assert!(got - 150.0 > 0.005);
}

#[test]
fn three_inlet_mix_matches_a_hand_energy_balance() {
    check_converging(
        &[
            Branch {
                supply: 190.0,
                flow: 1500.0,
                dt: 20.0,
            },
            Branch {
                supply: 150.0,
                flow: 2500.0,
                dt: 10.0,
            },
            Branch {
                supply: 130.0,
                flow: 800.0,
                dt: 15.0,
            },
        ],
        "three-inlet",
    );
}

#[test]
fn mixed_scale_flows_keep_the_thermal_matrix_well_conditioned() {
    // Flows six orders of magnitude apart (PR #10): rows are normalised by
    // the sum of inlet flows, so the 1e-9 pivot threshold is not hit.
    let got = check_converging(
        &[
            Branch {
                supply: 200.0,
                flow: 5.0,
                dt: 20.0,
            },
            Branch {
                supply: 160.0,
                flow: 5.0e6,
                dt: 20.0,
            },
        ],
        "mixed scale",
    );
    // The big stream dominates the mix.
    assert!((got - 140.0).abs() < 1e-3);
    check_converging(
        &[
            Branch {
                supply: 200.0,
                flow: 5.0e6,
                dt: 20.0,
            },
            Branch {
                supply: 160.0,
                flow: 5.0,
                dt: 20.0,
            },
            Branch {
                supply: 150.0,
                flow: 3.0e3,
                dt: 10.0,
            },
        ],
        "mixed scale (three)",
    );
}

#[test]
fn a_pass_through_junction_leaves_the_temperature_unchanged() {
    // B1 -> J1 -> C1 -> J2 -> B1: both junctions have one inlet and one outlet.
    let d = doc(
        vec![boiler("B1", 180.0), coil("C1", 60000.0, 20.0, "heating")],
        vec![junction_json("J1"), junction_json("J2")],
        vec![
            pipe_json("P1", "B1.out", "J1"),
            pipe_json("P2", "J1", "C1.in"),
            pipe_json("P3", "C1.out", "J2"),
            pipe_json("P4", "J2", "B1.in"),
        ],
    );
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!((junction(&res, "J1").temp_f - 180.0).abs() < 1e-9);
    assert!((junction(&res, "J2").temp_f - 160.0).abs() < 1e-6);
}

#[test]
fn mixed_scale_with_inlet_sum_above_1e9_stays_well_conditioned() {
    // Same 1 : 1e6 flow ratio as above, scaled so the junction inlet sum is
    // above 1e9 lb/hr. Without the sum-of-inlet-flows normalisation the
    // junction row coefficients are ~1e9, a unit source row then falls below
    // the 1e-9 relative pivot test and `linalg` reports the matrix singular.
    let branches = [
        Branch {
            supply: 200.0,
            flow: 2.0e3,
            dt: 20.0,
        },
        Branch {
            supply: 160.0,
            flow: 2.0e9,
            dt: 20.0,
        },
    ];
    let got = check_converging(&branches, "mixed scale (>1e9)");
    // Same mixed temperature as the 5 : 5e6 case.
    assert!((got - 140.0).abs() < 1e-3);
}
