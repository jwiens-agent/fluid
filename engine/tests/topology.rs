//! T6 topology and error tests: series coils, two sources in series, boiler
//! plus chiller, independent loops, an injection/recirculation loop, the
//! `not_converged` hook, temperature range errors and error invariants.
#![allow(dead_code)]
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::flow::solve_flows;
use fluid_engine::graph::{ComponentData, Graph};
use fluid_engine::model::CoilMode;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{CalculationResult, ObjectResult, Status};
use fluid_engine::solve::{MAX_ITERATIONS, calculate_with_max_iter};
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

fn rel(actual: f64, expected: f64) -> f64 {
    (actual - expected).abs() / expected.abs()
}

fn warning_codes(res: &CalculationResult) -> Vec<(String, Option<String>)> {
    res.warnings
        .iter()
        .map(|w| (w.code.as_str().to_owned(), w.object_id.clone()))
        .collect()
}

fn fixture_text(name: &str) -> String {
    fixtures("valid")
        .into_iter()
        .find(|f| f.0 == name)
        .unwrap()
        .1
}

#[test]
fn series_coils_are_solved_with_consistent_flows() {
    // Same flow for both coils (within 0.5 %): C2 takes C1's flow.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", 60000.0, 20.0, "heating"),
            coil("C2", 30000.0, 10.0, "heating"),
        ],
        vec![],
        vec![
            pipe_json("P1", "B1.out", "C1.in"),
            pipe_json("P2", "C1.out", "C2.in"),
            pipe_json("P3", "C2.out", "B1.in"),
        ],
    );
    let (text, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "series");
    let (c1, c2) = (comp(&res, "C1"), comp(&res, "C2"));
    assert_eq!(c1.mass_flow_lb_hr, c2.mass_flow_lb_hr);
    assert!((c2.inlet_temp_f - 160.0).abs() < 1e-6);
    assert!((c2.outlet_temp_f - 150.0).abs() < 0.1);
    assert_eq!(res.warnings.len(), 1, "{:?}", res.warnings);
    let w = &res.warnings[0];
    assert_eq!(w.code.as_str(), "series_dt_adjusted");
    assert_eq!(w.object_id.as_deref(), Some("C2"));
    assert!(w.message.contains("actual dT"), "{}", w.message);
}

#[test]
fn series_coils_needing_different_flows_conflict() {
    let d = doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", 60000.0, 20.0, "heating"),
            coil("C2", 60000.0, 10.0, "heating"),
        ],
        vec![],
        vec![
            pipe_json("P1", "B1.out", "C1.in"),
            pipe_json("P2", "C1.out", "C2.in"),
            pipe_json("P3", "C2.out", "B1.in"),
        ],
    );
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Invalid);
    assert_eq!(res.errors.len(), 1, "{:?}", res.errors);
    assert_eq!(res.errors[0].code.as_str(), "flow_conflict");
    assert_eq!(res.errors[0].object_id.as_deref(), Some("C2"));
    assert_eq!(res.errors[0].related_ids, vec!["C1".to_owned()]);
}

#[test]
fn two_boilers_in_series_each_add_their_share() {
    // C1 return (160 F) -> B1 (170 F) -> B2 (180 F) -> C1.
    let d = doc(
        vec![
            boiler("B1", 170.0),
            boiler("B2", 180.0),
            coil("C1", 60000.0, 20.0, "heating"),
        ],
        vec![],
        vec![
            pipe_json("P1", "B2.out", "C1.in"),
            pipe_json("P2", "C1.out", "B1.in"),
            pipe_json("P3", "B1.out", "B2.in"),
        ],
    );
    let (text, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!(res.warnings.is_empty(), "{:?}", res.warnings);
    assert_conservation(&text, &res, "two boilers in series");
    // The second boiler resets the temperature: the coil sees 180 F.
    assert!((comp(&res, "C1").inlet_temp_f - 180.0).abs() < 1e-9);
    assert!((pipe(&res, "P3").temp_f - 170.0).abs() < 1e-9);
    let (b1, b2) = (comp(&res, "B1"), comp(&res, "B2"));
    assert!((b1.inlet_temp_f - 160.0).abs() < 1e-6);
    assert!((b2.inlet_temp_f - 170.0).abs() < 1e-6);
    assert!((b1.load_btu_hr + b2.load_btu_hr - 60000.0).abs() < 1e-3);
}

#[test]
fn two_boilers_in_series_with_a_colder_second_one_reverse_its_load() {
    // B1 (180 F) feeds B2 (160 F): B2 removes heat.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            boiler("B2", 160.0),
            coil("C1", 60000.0, 20.0, "heating"),
        ],
        vec![],
        vec![
            pipe_json("P1", "B2.out", "C1.in"),
            pipe_json("P2", "C1.out", "B1.in"),
            pipe_json("P3", "B1.out", "B2.in"),
        ],
    );
    let (text, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "reversed boiler");
    assert_eq!(
        warning_codes(&res),
        vec![("source_load_reversed".to_owned(), Some("B2".to_owned()))]
    );
    assert!(comp(&res, "B2").load_btu_hr < 0.0);
}

#[test]
fn boiler_and_chiller_in_one_loop_are_solved() {
    // The fixture: B1 (120 F) -> CH1 (44 F) -> cooling coil -> B1.
    let text = fixture_text("boiler-chiller-series");
    let res = calculate_json(&text);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "boiler+chiller");
    assert!((comp(&res, "C1").inlet_temp_f - 44.0).abs() < 1e-9);
    assert!(comp(&res, "B1").load_btu_hr > 0.0);
    assert!(comp(&res, "CH1").load_btu_hr > 0.0);
    // Both source types are upstream of the cooling coil, so no mode conflict.
    assert!(res.warnings.is_empty(), "{:?}", res.warnings);
    assert_schema(&res, "boiler+chiller");
}

#[test]
fn heating_coil_on_a_chiller_warns_mode_conflict_and_reversed_load() {
    let d = doc(
        vec![
            json!({"id": "CH1", "type": "chiller", "position": {"x": 0, "y": 0},
                   "parameters": {"supply_temp_f": 44}}),
            coil("C1", 20000.0, 10.0, "heating"),
        ],
        vec![],
        vec![
            pipe_json("P1", "CH1.out", "C1.in"),
            pipe_json("P2", "C1.out", "CH1.in"),
        ],
    );
    let (text, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "heating coil on chiller");
    let mut codes = warning_codes(&res);
    codes.sort();
    assert_eq!(
        codes,
        vec![
            ("mode_conflict".to_owned(), Some("C1".to_owned())),
            ("source_load_reversed".to_owned(), Some("CH1".to_owned())),
        ]
    );
    assert!(comp(&res, "CH1").load_btu_hr < 0.0);
}

#[test]
fn cooling_coil_on_a_boiler_warns_mode_conflict() {
    let d = doc(
        vec![boiler("B1", 100.0), coil("C1", 20000.0, 10.0, "cooling")],
        vec![],
        vec![
            pipe_json("P1", "B1.out", "C1.in"),
            pipe_json("P2", "C1.out", "B1.in"),
        ],
    );
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    let codes = warning_codes(&res);
    assert!(codes.contains(&("mode_conflict".to_owned(), Some("C1".to_owned()))));
    assert!(codes.contains(&("source_load_reversed".to_owned(), Some("B1".to_owned()))));
}

#[test]
fn two_independent_loops_are_solved_independently() {
    let text = fixture_text("two-loops");
    let res = calculate_json(&text);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "two loops");
    assert!(res.warnings.is_empty(), "{:?}", res.warnings);

    // Each loop alone gives the same numbers as in the combined system.
    let hot = doc(
        vec![boiler("B1", 180.0), coil("C1", 60000.0, 20.0, "heating")],
        vec![],
        vec![
            pipe_json("P1", "B1.out", "C1.in"),
            pipe_json("P2", "C1.out", "B1.in"),
        ],
    );
    let (_, alone) = run(&hot);
    for id in ["B1", "C1", "P1", "P2"] {
        assert_eq!(alone.results[id], res.results[id], "{id}");
    }
}

/// B1 feeds J1; C1 serves the load; C2 recirculates part of the return back
/// into J1 (J1 mixes B1's supply with C2's outlet).
fn injection_loop() -> Value {
    doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", 100_000.0, 20.0, "heating"),
            coil("C2", 20_000.0, 10.0, "heating"),
        ],
        vec![junction_json("J1"), junction_json("J2")],
        vec![
            pipe_json("P1", "B1.out", "J1"),
            pipe_json("P2", "J1", "C1.in"),
            pipe_json("P3", "C1.out", "J2"),
            pipe_json("P4", "J2", "B1.in"),
            pipe_json("P5", "J2", "C2.in"),
            pipe_json("P6", "C2.out", "J1"),
        ],
    )
}

#[test]
fn injection_recirculation_loop_is_solved_and_balanced() {
    let (text, res) = run(&injection_loop());
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "injection loop");

    let (c1, c2, b1) = (comp(&res, "C1"), comp(&res, "C2"), comp(&res, "B1"));
    // The source flow is the difference of the coil flows.
    assert!(
        (b1.mass_flow_lb_hr - (c1.mass_flow_lb_hr - c2.mass_flow_lb_hr)).abs()
            < 1e-9 * c1.mass_flow_lb_hr
    );
    // C1 sees a mix colder than the 180 F supply, and C2 is fed by C1's outlet.
    assert!(c1.inlet_temp_f < 180.0 - 1.0);
    assert!((c2.inlet_temp_f - c1.outlet_temp_f).abs() < 1e-9);
    // Hand energy balance at J1 with the engine's own temperatures.
    let j1_in = b1.mass_flow_lb_hr * h(180.0) + c2.mass_flow_lb_hr * h(c2.outlet_temp_f);
    let j1_out = c1.mass_flow_lb_hr * h(c1.inlet_temp_f);
    assert!(rel(j1_in, j1_out) < 1e-9, "{j1_in} vs {j1_out}");
    // Both coils are governing coils.
    assert!((c1.outlet_temp_f - (c1.inlet_temp_f - 20.0)).abs() < 1e-6);
    assert!((c2.outlet_temp_f - (c2.inlet_temp_f - 10.0)).abs() < 1e-6);
    // Source load equals the sum of the coil loads.
    assert!((b1.load_btu_hr - 120_000.0).abs() < 1e-3);
}

#[test]
fn forced_single_iteration_on_a_recirculation_case_is_not_converged() {
    let d = injection_loop();
    let desc = parse_system(&d.to_string()).unwrap();
    for limit in [0, 1] {
        let res = calculate_with_max_iter(&desc, limit);
        assert_eq!(res.status, Status::Invalid, "max_iter {limit}");
        assert!(res.results.is_empty());
        assert_eq!(res.errors.len(), 1);
        assert_eq!(res.errors[0].code.as_str(), "not_converged");
        assert_eq!(res.errors[0].object_id, None);
        assert_schema(&res, "not_converged");
    }
    // The normal limit converges.
    let ok = calculate_with_max_iter(&desc, MAX_ITERATIONS);
    assert_eq!(ok.status, Status::Ok, "{:?}", ok.errors);
    assert_eq!(ok, calculate_json(&d.to_string()));
}

#[test]
fn one_iteration_is_enough_when_the_seed_is_exact() {
    // A single source feeding parallel coils: inlet temperature = supply, so
    // the seed already satisfies the fixed point.
    let text = fixture_text("ac5-parallel-coils");
    let desc = parse_system(&text).unwrap();
    assert_eq!(calculate_with_max_iter(&desc, 1).status, Status::Ok);
}

#[test]
fn heating_coil_on_a_40_f_supply_with_dt_20_is_out_of_range() {
    let d = doc(
        vec![boiler("B1", 40.0), coil("C1", 10000.0, 20.0, "heating")],
        vec![],
        vec![
            pipe_json("P1", "B1.out", "C1.in"),
            pipe_json("P2", "C1.out", "B1.in"),
        ],
    );
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Invalid);
    assert_eq!(res.errors.len(), 1, "{:?}", res.errors);
    assert_eq!(res.errors[0].code.as_str(), "temperature_out_of_range");
    assert_eq!(res.errors[0].object_id.as_deref(), Some("C1"));
    assert!(res.errors[0].message.contains("C1"));
}

#[test]
fn cooling_coil_pushing_past_250_f_is_out_of_range() {
    let d = doc(
        vec![
            json!({"id": "CH1", "type": "chiller", "position": {"x": 0, "y": 0},
                   "parameters": {"supply_temp_f": 240}}),
            coil("C1", 10000.0, 20.0, "cooling"),
        ],
        vec![],
        vec![
            pipe_json("P1", "CH1.out", "C1.in"),
            pipe_json("P2", "C1.out", "CH1.in"),
        ],
    );
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Invalid);
    assert_eq!(res.errors[0].code.as_str(), "temperature_out_of_range");
    assert_eq!(res.errors[0].object_id.as_deref(), Some("C1"));
}

#[test]
fn temperatures_exactly_at_32_and_250_f_are_accepted() {
    let hot = doc(
        vec![boiler("B1", 250.0), coil("C1", 10000.0, 20.0, "heating")],
        vec![],
        vec![
            pipe_json("P1", "B1.out", "C1.in"),
            pipe_json("P2", "C1.out", "B1.in"),
        ],
    );
    let (text, res) = run(&hot);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "250 F");
    assert!((comp(&res, "B1").outlet_temp_f - 250.0).abs() < 1e-9);

    let cold = doc(
        vec![
            json!({"id": "CH1", "type": "chiller", "position": {"x": 0, "y": 0},
                   "parameters": {"supply_temp_f": 32}}),
            coil("C1", 10000.0, 10.0, "cooling"),
        ],
        vec![],
        vec![
            pipe_json("P1", "CH1.out", "C1.in"),
            pipe_json("P2", "C1.out", "CH1.in"),
        ],
    );
    let (text, res) = run(&cold);
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert_conservation(&text, &res, "32 F");
    assert!((comp(&res, "CH1").outlet_temp_f - 32.0).abs() < 1e-9);
}

#[test]
fn flow_errors_surface_as_invalid_with_empty_results() {
    // Two boilers in parallel on a common header: flow_undetermined.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            boiler("B2", 180.0),
            coil("C1", 60000.0, 20.0, "heating"),
        ],
        vec![junction_json("J1"), junction_json("J2")],
        vec![
            pipe_json("P1", "B1.out", "J1"),
            pipe_json("P2", "B2.out", "J1"),
            pipe_json("P3", "J1", "C1.in"),
            pipe_json("P4", "C1.out", "J2"),
            pipe_json("P5", "J2", "B1.in"),
            pipe_json("P6", "J2", "B2.in"),
        ],
    );
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Invalid);
    assert!(
        res.errors
            .iter()
            .any(|e| e.code.as_str() == "flow_undetermined")
    );
    assert!(res.warnings.is_empty());
}

#[test]
fn validation_errors_surface_as_invalid_with_empty_results() {
    let d = doc(vec![coil("C1", 60000.0, 0.0, "heating")], vec![], vec![]);
    let (_, res) = run(&d);
    assert_eq!(res.status, Status::Invalid);
    assert!(!res.errors.is_empty());
}

// ---------------------------------------------------------------------------
// Coil outlets exactly on the 32 / 250 F bounds (inclusive range)
// ---------------------------------------------------------------------------

/// Boiler or chiller at `supply`, one coil with `dt`, in a single loop.
fn bound_loop(source: &str, supply: f64, dt: f64, mode: &str) -> Value {
    let src = if source == "boiler" {
        boiler("S1", supply)
    } else {
        json!({"id": "S1", "type": "chiller", "position": {"x": 0, "y": 0},
               "parameters": {"supply_temp_f": supply}})
    };
    doc(
        vec![src, coil("C1", 50000.0, dt, mode)],
        vec![],
        vec![
            pipe_json("P1", "S1.out", "C1.in"),
            pipe_json("P2", "C1.out", "S1.in"),
        ],
    )
}

fn assert_out_of_range_on_c1(res: &CalculationResult, what: &str) {
    assert_eq!(res.status, Status::Invalid, "{what}");
    assert!(
        res.errors
            .iter()
            .any(|e| e.code.as_str() == "temperature_out_of_range"
                && e.object_id.as_deref() == Some("C1")),
        "{what}: {:?}",
        res.errors
    );
}

#[test]
fn heating_coil_outlet_exactly_32_f_solves() {
    let (text, res) = run(&bound_loop("boiler", 52.0, 20.0, "heating"));
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!((comp(&res, "C1").outlet_temp_f - 32.0).abs() < 1e-6);
    assert_conservation(&text, &res, "32 F outlet");
}

#[test]
fn cooling_coil_outlet_exactly_250_f_solves() {
    let (text, res) = run(&bound_loop("chiller", 230.0, 20.0, "cooling"));
    assert_eq!(res.status, Status::Ok, "{:?}", res.errors);
    assert!((comp(&res, "C1").outlet_temp_f - 250.0).abs() < 1e-6);
    assert_conservation(&text, &res, "250 F outlet");
}

#[test]
fn coil_outlets_beyond_the_bounds_are_still_rejected() {
    // dT 20.01 puts the outlet 0.01 F outside: far more than round-off.
    let (_, res) = run(&bound_loop("boiler", 52.0, 20.01, "heating"));
    assert_out_of_range_on_c1(&res, "heating, 31.99 F outlet");
    let (_, res) = run(&bound_loop("chiller", 230.0, 20.01, "cooling"));
    assert_out_of_range_on_c1(&res, "cooling, 250.01 F outlet");
}
