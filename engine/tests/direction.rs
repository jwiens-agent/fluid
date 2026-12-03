//! P2-T3 direction-free solve: swap and permutation invariance over every
//! fixture and topology document, the AC5 variants, drawn-backwards pipes,
//! source streams forced backwards, cross-connections and the stage-4
//! re-orientation (docs/PLAN.md sections 15 and 20).
#![allow(dead_code)]
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use fluid_engine::model::SystemDescription;
use fluid_engine::result::{CalculationResult, Direction, IssueCode, ObjectResult, Status};
use fluid_engine::{calculate_json, calculate_traced, parse_system, water};
use jsonschema::Validator;
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Fixtures and checks
// ---------------------------------------------------------------------------

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn result_schema() -> Validator {
    let text = fs::read_to_string(schema_dir().join("calculation-result.v2.schema.json")).unwrap();
    let schema: Value = serde_json::from_str(&text).unwrap();
    jsonschema::draft202012::new(&schema).unwrap()
}

/// `(name, document)` for every `*.json` in `schema/examples/<dir>`, sorted.
fn fixtures(dir: &str) -> Vec<(String, Value)> {
    let mut out: Vec<(String, Value)> = fs::read_dir(schema_dir().join("examples").join(dir))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| {
            let text = fs::read_to_string(&p).unwrap();
            (
                format!("{dir}/{}", p.file_stem().unwrap().to_string_lossy()),
                serde_json::from_str(&text).unwrap(),
            )
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    assert!(!out.is_empty(), "no fixtures in {dir}");
    out
}

fn fixture(dir: &str, name: &str) -> Value {
    fixtures(dir)
        .into_iter()
        .find(|f| f.0 == format!("{dir}/{name}"))
        .unwrap_or_else(|| panic!("no fixture {dir}/{name}"))
        .1
}

fn run(d: &Value) -> CalculationResult {
    calculate_json(&d.to_string())
}

fn pipe_result<'a>(res: &'a CalculationResult, id: &str) -> &'a fluid_engine::result::PipeResult {
    match res.results.get(id) {
        Some(ObjectResult::Pipe(p)) => p,
        other => panic!("{id}: not a pipe result: {other:?}"),
    }
}

fn comp_result<'a>(
    res: &'a CalculationResult,
    id: &str,
) -> &'a fluid_engine::result::ComponentResult {
    match res.results.get(id) {
        Some(ObjectResult::Boiler(c) | ObjectResult::Chiller(c) | ObjectResult::Coil(c)) => c,
        other => panic!("{id}: not a component result: {other:?}"),
    }
}

fn flip(d: Direction) -> Direction {
    match d {
        Direction::AToB => Direction::BToA,
        Direction::BToA => Direction::AToB,
    }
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

/// Conservation checks of PLAN T6 criterion 4 on a solved result, using the
/// reported directions: every junction balances, water enters a component at
/// its `in` port and leaves at its `out` port, every pipe carries a positive
/// flow, and the source loads add up to the coil loads.
fn assert_conservation(desc: &SystemDescription, res: &CalculationResult, what: &str) {
    use fluid_engine::model::{Component, Port};
    assert_eq!(res.status, Status::Ok, "{what}: {:?}", res.errors);
    assert_schema(res, what);
    let want = desc.components.len() + desc.nodes.len() + desc.pipes.len();
    assert_eq!(res.results.len(), want, "{what}: one result per object");

    let mut inflow: BTreeMap<&str, f64> = BTreeMap::new();
    let mut outflow: BTreeMap<&str, f64> = BTreeMap::new();
    let mut comp_in: BTreeMap<&str, f64> = BTreeMap::new();
    let mut comp_out: BTreeMap<&str, f64> = BTreeMap::new();
    for p in &desc.pipes {
        let r = pipe_result(res, &p.id);
        assert!(r.mass_flow_lb_hr > 0.0, "{what}: pipe {} flow", p.id);
        let (a, b) = (p.a.as_ref().unwrap(), p.b.as_ref().unwrap());
        // `up` is where the water enters, `down` where it leaves.
        let (up, down) = match r.direction {
            Direction::AToB => (a, b),
            Direction::BToA => (b, a),
        };
        *outflow.entry(up.id.as_str()).or_default() += r.mass_flow_lb_hr;
        *inflow.entry(down.id.as_str()).or_default() += r.mass_flow_lb_hr;
        // A component's `out` port must be the upstream end of its pipe.
        if let Some(port) = up.port {
            assert_eq!(port, Port::Out, "{what}: pipe {} leaves an `in` port", p.id);
            comp_out.insert(up.id.as_str(), r.mass_flow_lb_hr);
        }
        if let Some(port) = down.port {
            assert_eq!(port, Port::In, "{what}: pipe {} enters an `out` port", p.id);
            comp_in.insert(down.id.as_str(), r.mass_flow_lb_hr);
        }
    }
    for j in &desc.nodes {
        let (i, o) = (inflow[j.id.as_str()], outflow[j.id.as_str()]);
        assert!(
            (i - o).abs() <= 1e-9 * i.max(1.0),
            "{what}: junction {} imbalance {i} vs {o}",
            j.id
        );
        let ObjectResult::Junction(jr) = &res.results[&j.id] else {
            panic!("{what}: {} is not a junction result", j.id);
        };
        assert!((jr.mass_flow_lb_hr - i).abs() <= 1e-9 * i.max(1.0));
    }
    let (mut sources, mut coils) = (0.0, 0.0);
    for c in &desc.components {
        let (i, o) = (comp_in[c.id()], comp_out[c.id()]);
        assert!(
            (i - o).abs() <= 1e-9 * i.max(1.0),
            "{what}: {} flow",
            c.id()
        );
        let load = comp_result(res, c.id()).load_btu_hr;
        match c {
            Component::Boiler(_) => sources += load,
            Component::Chiller(_) => sources -= load,
            Component::Coil(k) => match k.parameters.mode {
                fluid_engine::model::CoilMode::Heating => coils += load,
                fluid_engine::model::CoilMode::Cooling => coils -= load,
            },
        }
    }
    assert!(
        (sources - coils).abs() / coils.abs().max(1.0) < 1e-6,
        "{what}: sources {sources} vs coils {coils}"
    );
}

fn conserve(d: &Value, what: &str) -> CalculationResult {
    let res = run(d);
    let desc = parse_system(&d.to_string()).unwrap();
    assert_conservation(&desc, &res, what);
    res
}

/// Every number in `a` and `b` agrees to `rel` (relative to max(|x|, 1)).
/// `direction` strings are compared separately.
fn assert_same_numbers(a: &Value, b: &Value, rel: f64, what: &str) {
    fn walk(a: &Value, b: &Value, rel: f64, path: &str, what: &str) {
        match (a, b) {
            (Value::Number(x), Value::Number(y)) => {
                let (x, y) = (x.as_f64().unwrap(), y.as_f64().unwrap());
                assert!(
                    (x - y).abs() <= rel * x.abs().max(y.abs()).max(1.0),
                    "{what}: {path}: {x} vs {y}"
                );
            }
            (Value::Object(x), Value::Object(y)) => {
                assert_eq!(
                    x.keys().collect::<Vec<_>>(),
                    y.keys().collect::<Vec<_>>(),
                    "{what}: {path}: keys"
                );
                for (k, v) in x {
                    if k != "direction" {
                        walk(v, &y[k], rel, &format!("{path}.{k}"), what);
                    }
                }
            }
            (Value::Array(x), Value::Array(y)) => {
                assert_eq!(x.len(), y.len(), "{what}: {path}: length");
                for (i, (v, w)) in x.iter().zip(y).enumerate() {
                    walk(v, w, rel, &format!("{path}[{i}]"), what);
                }
            }
            _ => assert_eq!(a, b, "{what}: {path}"),
        }
    }
    walk(a, b, rel, "", what);
}

// ---------------------------------------------------------------------------
// Document builders. `v` is the request version: 1 writes `from`/`to`, 2
// writes `a`/`b` and a dummy route.
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct B {
    v: i64,
}

impl B {
    fn boiler(self, id: &str, t: f64) -> Value {
        json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
               "parameters": {"supply_temp_f": t}})
    }

    fn chiller(self, id: &str, t: f64) -> Value {
        json!({"id": id, "type": "chiller", "position": {"x": 0, "y": 0},
               "parameters": {"supply_temp_f": t}})
    }

    fn coil(self, id: &str, load: f64, dt: f64, mode: &str) -> Value {
        json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
               "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": mode}})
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

    fn doc(self, components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
        json!({"version": self.v, "components": components, "nodes": nodes, "pipes": pipes})
    }
}

fn h(t: f64) -> f64 {
    water::enthalpy_btu_lb(t).unwrap()
}

/// A single boiler/coil loop plus a flow-through junction pair.
fn single_loop(b: B) -> Value {
    b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", 60000.0, 20.0, "heating"),
        ],
        vec![b.node("J1"), b.node("J2")],
        vec![
            b.pipe("P1", "B1.out", "J1"),
            b.pipe("P2", "J1", "C1.in"),
            b.pipe("P3", "C1.out", "J2"),
            b.pipe("P4", "J2", "B1.in"),
        ],
    )
}

fn injection_loop(b: B, c1_load: f64, c2_load: f64) -> Value {
    b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", c1_load, 20.0, "heating"),
            b.coil("C2", c2_load, 10.0, "heating"),
        ],
        vec![b.node("J1"), b.node("J2")],
        vec![
            b.pipe("P1", "B1.out", "J1"),
            b.pipe("P2", "J1", "C1.in"),
            b.pipe("P3", "C1.out", "J2"),
            b.pipe("P4", "J2", "B1.in"),
            b.pipe("P5", "J2", "C2.in"),
            b.pipe("P6", "C2.out", "J1"),
        ],
    )
}

struct Branch {
    supply: f64,
    flow: f64,
    dt: f64,
}

/// Boiler + coil branches converging on `J1`, through `PM` to `J2`, with the
/// return split back to every boiler (the AC6 mixing layout).
fn converging(b: B, branches: &[Branch]) -> Value {
    let (mut components, mut pipes) = (Vec::new(), Vec::new());
    for (i, br) in branches.iter().enumerate() {
        let n = i + 1;
        let load = br.flow * (h(br.supply) - h(br.supply - br.dt));
        components.push(b.boiler(&format!("B{n}"), br.supply));
        components.push(b.coil(&format!("C{n}"), load, br.dt, "heating"));
        pipes.push(b.pipe(&format!("Pa{n}"), &format!("B{n}.out"), &format!("C{n}.in")));
        pipes.push(b.pipe(&format!("Pb{n}"), &format!("C{n}.out"), "J1"));
        pipes.push(b.pipe(&format!("Pr{n}"), "J2", &format!("B{n}.in")));
    }
    pipes.push(b.pipe("PM", "J1", "J2"));
    b.doc(components, vec![b.node("J1"), b.node("J2")], pipes)
}

/// B1 feeds `J1`; C1 (J1 to Ja) and C2 (J1 to Jb) are fed from it; C3 runs
/// Jb to `J2`; a free pipe `P6` joins Ja to `J2` and the free cross pipe `X`
/// joins Ja to Jb. At Jb: X = C3 - C2, so X's direction follows the coil
/// flows, and it carries a small fraction of the total flow when they are
/// close.
fn cross_connection(b: B, q1: f64, q2: f64, q3: f64) -> Value {
    b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", q1, 20.0, "heating"),
            b.coil("C2", q2, 20.0, "heating"),
            b.coil("C3", q3, 20.0, "heating"),
        ],
        vec![b.node("J1"), b.node("J2"), b.node("Ja"), b.node("Jb")],
        vec![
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
        ],
    )
}

/// The topology documents of `topology.rs`, `mixing.rs` and `acceptance.rs`,
/// plus the cross-connection cases, in version `v` form.
fn corpus(v: i64) -> Vec<(String, Value)> {
    let b = B { v };
    let mut out: Vec<(String, Value)> = Vec::new();
    let mut add = |n: &str, d: Value| out.push((format!("v{v}:{n}"), d));

    add("single-loop", single_loop(b));
    add(
        "series-coils",
        b.doc(
            vec![
                b.boiler("B1", 180.0),
                b.coil("C1", 60000.0, 20.0, "heating"),
                b.coil("C2", 30000.0, 10.0, "heating"),
            ],
            vec![],
            vec![
                b.pipe("P1", "B1.out", "C1.in"),
                b.pipe("P2", "C1.out", "C2.in"),
                b.pipe("P3", "C2.out", "B1.in"),
            ],
        ),
    );
    add(
        "two-boilers-in-series",
        b.doc(
            vec![
                b.boiler("B1", 170.0),
                b.boiler("B2", 180.0),
                b.coil("C1", 60000.0, 20.0, "heating"),
            ],
            vec![],
            vec![
                b.pipe("P1", "B2.out", "C1.in"),
                b.pipe("P2", "C1.out", "B1.in"),
                b.pipe("P3", "B1.out", "B2.in"),
            ],
        ),
    );
    add(
        "colder-second-boiler",
        b.doc(
            vec![
                b.boiler("B1", 180.0),
                b.boiler("B2", 160.0),
                b.coil("C1", 60000.0, 20.0, "heating"),
            ],
            vec![],
            vec![
                b.pipe("P1", "B2.out", "C1.in"),
                b.pipe("P2", "C1.out", "B1.in"),
                b.pipe("P3", "B1.out", "B2.in"),
            ],
        ),
    );
    add(
        "heating-coil-on-chiller",
        b.doc(
            vec![
                b.chiller("CH1", 44.0),
                b.coil("C1", 60000.0, 10.0, "heating"),
            ],
            vec![],
            vec![
                b.pipe("P1", "CH1.out", "C1.in"),
                b.pipe("P2", "C1.out", "CH1.in"),
            ],
        ),
    );
    add(
        "cooling-coil-on-boiler",
        b.doc(
            vec![
                b.boiler("B1", 120.0),
                b.coil("C1", 30000.0, 10.0, "cooling"),
            ],
            vec![],
            vec![
                b.pipe("P1", "B1.out", "C1.in"),
                b.pipe("P2", "C1.out", "B1.in"),
            ],
        ),
    );
    add("injection-loop", injection_loop(b, 100_000.0, 20_000.0));
    add(
        "ac6-two-inlets",
        converging(
            b,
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
        ),
    );
    add(
        "three-inlet-mix",
        converging(
            b,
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
        ),
    );
    add(
        "mixed-scale",
        converging(
            b,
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
        ),
    );
    add(
        "hot-250",
        b.doc(
            vec![
                b.boiler("B1", 250.0),
                b.coil("C1", 10000.0, 20.0, "heating"),
            ],
            vec![],
            vec![
                b.pipe("P1", "B1.out", "C1.in"),
                b.pipe("P2", "C1.out", "B1.in"),
            ],
        ),
    );
    add(
        "cold-32",
        b.doc(
            vec![
                b.chiller("CH1", 32.0),
                b.coil("C1", 10000.0, 10.0, "cooling"),
            ],
            vec![],
            vec![
                b.pipe("P1", "CH1.out", "C1.in"),
                b.pipe("P2", "C1.out", "CH1.in"),
            ],
        ),
    );
    add(
        "cross-connection-a-to-b",
        cross_connection(b, 60000.0, 40000.0, 60000.0),
    );
    add(
        "cross-connection-b-to-a",
        cross_connection(b, 60000.0, 60000.0, 40000.0),
    );
    out
}

/// Every fixture, each as its own document.
fn fixture_corpus() -> Vec<(String, Value)> {
    let mut out = fixtures("valid");
    out.extend(fixtures("v2/valid"));
    out
}

// ---------------------------------------------------------------------------
// Transformations
// ---------------------------------------------------------------------------

fn pipes_mut(d: &mut Value) -> &mut Vec<Value> {
    d["pipes"].as_array_mut().unwrap()
}

/// Swaps the ends of the pipes at the indices selected by `pick`.
fn swap_ends(d: &Value, pick: impl Fn(usize) -> bool) -> (Value, Vec<bool>) {
    let mut d = d.clone();
    let (ka, kb) = if d["version"] == 1 {
        ("from", "to")
    } else {
        ("a", "b")
    };
    let mut swapped = Vec::new();
    for (i, p) in pipes_mut(&mut d).iter_mut().enumerate() {
        let s = pick(i);
        swapped.push(s);
        if s {
            let (a, b) = (p[ka].take(), p[kb].take());
            p[ka] = b;
            p[kb] = a;
            if let Some(r) = p.get_mut("route").and_then(Value::as_array_mut) {
                r.reverse();
            }
        }
    }
    (d, swapped)
}

fn reverse_order(d: &Value, components_too: bool) -> Value {
    let mut d = d.clone();
    pipes_mut(&mut d).reverse();
    if components_too {
        d["components"].as_array_mut().unwrap().reverse();
        d["nodes"].as_array_mut().unwrap().reverse();
        pipes_mut(&mut d).rotate_left(1);
    }
    d
}

/// The invariance checks for one document that solves: identical numbers
/// (relative 1e-12) under all ends swapped, alternate pipes swapped, reversed
/// pipe order, and fully reversed record order; directions flip exactly where
/// ends were swapped.
fn assert_invariant(name: &str, d: &Value) {
    let base = run(d);
    assert_eq!(base.status, Status::Ok, "{name}: {:?}", base.errors);
    let desc = parse_system(&d.to_string()).unwrap();
    assert_conservation(&desc, &base, name);
    let mut base_json = serde_json::to_value(&base).unwrap();
    base_json.as_object_mut().unwrap().remove("warnings");
    let ids: Vec<String> = desc.pipes.iter().map(|p| p.id.clone()).collect();

    type Variant = (&'static str, Value, Vec<bool>);
    let n = ids.len();
    let (all, all_flags) = swap_ends(d, |_| true);
    let (alt, alt_flags) = swap_ends(d, |i| i % 2 == 1);
    let variants: Vec<Variant> = vec![
        ("all ends swapped", all, all_flags),
        ("alternate pipes swapped", alt, alt_flags),
        (
            "pipe order reversed",
            reverse_order(d, false),
            vec![false; n],
        ),
        (
            "all records reversed",
            reverse_order(d, true),
            vec![false; n],
        ),
    ];
    for (label, doc, flags) in variants {
        let what = format!("{name} ({label})");
        let res = run(&doc);
        assert_eq!(res.status, Status::Ok, "{what}: {:?}", res.errors);
        let mut got = serde_json::to_value(&res).unwrap();
        got.as_object_mut().unwrap().remove("warnings");
        assert_same_numbers(&base_json, &got, 1e-12, &what);
        // Warnings follow component record order (v1 behaviour), so compare
        // them as sets.
        let sorted = |w: &[fluid_engine::result::Issue]| {
            let mut v: Vec<_> = w
                .iter()
                .map(|i| (i.code.as_str(), i.object_id.clone(), i.related_ids.clone()))
                .collect();
            v.sort();
            v
        };
        assert_eq!(
            sorted(&base.warnings),
            sorted(&res.warnings),
            "{what}: warnings"
        );
        // The reversed-order documents keep their pipes at other indices, so
        // the flip flags are looked up by pipe id.
        let flipped: BTreeMap<&str, bool> = if label == "pipe order reversed" {
            ids.iter().map(|i| (i.as_str(), false)).collect()
        } else if label == "all records reversed" {
            ids.iter().map(|i| (i.as_str(), false)).collect()
        } else {
            ids.iter()
                .map(String::as_str)
                .zip(flags.iter().copied())
                .collect()
        };
        for id in &ids {
            let want = if flipped[id.as_str()] {
                flip(pipe_result(&base, id).direction)
            } else {
                pipe_result(&base, id).direction
            };
            assert_eq!(pipe_result(&res, id).direction, want, "{what}: pipe {id}");
        }
    }
}

// ---------------------------------------------------------------------------
// Criterion 2: swap and permutation invariance
// ---------------------------------------------------------------------------

#[test]
fn swap_and_permutation_invariance_over_every_fixture() {
    let docs = fixture_corpus();
    assert_eq!(docs.len(), 14, "6 v1 + 8 v2 valid fixtures");
    for (name, d) in &docs {
        assert_invariant(name, d);
    }
}

#[test]
fn swap_and_permutation_invariance_over_the_topology_documents_v1_and_v2() {
    let mut count = 0;
    for v in [1, 2] {
        for (name, d) in corpus(v) {
            assert_invariant(&name, &d);
            count += 1;
        }
    }
    assert_eq!(count, 28, "14 documents in each of two versions");
}

#[test]
fn a_v1_document_and_its_v2_form_give_identical_results() {
    for ((n1, d1), (_, d2)) in corpus(1).into_iter().zip(corpus(2)) {
        let (r1, r2) = (
            serde_json::to_value(run(&d1)).unwrap(),
            serde_json::to_value(run(&d2)).unwrap(),
        );
        assert_same_numbers(&r1, &r2, 1e-12, &n1);
        assert_eq!(r1["results"], r2["results"], "{n1}: exact");
    }
}

// ---------------------------------------------------------------------------
// Criterion 1: AC5, AC6 and the chiller case
// ---------------------------------------------------------------------------

fn close(got: f64, want: f64) -> bool {
    ((got - want) / want).abs() < 0.005
}

#[test]
fn the_three_ac5_variants_match_section_5_and_each_other() {
    let names = ["ac5-parallel-coils", "ac5-backwards", "ac5-bent"];
    let results: Vec<Value> = names
        .iter()
        .map(|n| {
            let d = fixture("v2/valid", n);
            let r = conserve(&d, n);
            assert!(r.warnings.is_empty(), "{n}: {:?}", r.warnings);
            let b = comp_result(&r, "B1");
            assert!(close(b.mass_flow_lb_hr, 8151.102), "{n}");
            assert!(close(b.gpm, 16.7734), "{n}");
            assert!(close(b.inlet_temp_f, 164.6938), "{n}");
            assert!(close(b.load_btu_hr, 125_000.0), "{n}");
            assert!(
                close(comp_result(&r, "C1").mass_flow_lb_hr, 2994.925),
                "{n}"
            );
            assert!(
                close(comp_result(&r, "C2").mass_flow_lb_hr, 2661.556),
                "{n}"
            );
            assert!(
                close(comp_result(&r, "C3").mass_flow_lb_hr, 2494.621),
                "{n}"
            );
            serde_json::to_value(&r).unwrap()
        })
        .collect();
    assert_same_numbers(&results[0], &results[1], 1e-12, "ac5 vs backwards");
    assert_same_numbers(&results[0], &results[2], 1e-12, "ac5 vs bent");
    // The v1 fixture gives the same numbers too.
    let v1 = serde_json::to_value(run(&fixture("valid", "ac5-parallel-coils"))).unwrap();
    assert_same_numbers(&results[0], &v1, 1e-12, "ac5 v2 vs v1");
}

#[test]
fn ac5_backwards_reports_every_pipe_b_to_a() {
    let r = run(&fixture("v2/valid", "ac5-backwards"));
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    for p in 1..=8 {
        assert_eq!(
            pipe_result(&r, &format!("P{p}")).direction,
            Direction::BToA,
            "P{p}"
        );
    }
    let plain = run(&fixture("v2/valid", "ac5-parallel-coils"));
    for p in 1..=8 {
        assert_eq!(
            pipe_result(&plain, &format!("P{p}")).direction,
            Direction::AToB,
            "P{p}"
        );
    }
}

#[test]
fn ac6_mixing_and_the_chiller_case_still_match() {
    // AC6: 1000 lb/hr at 180 F and 3000 lb/hr at 140 F mix to 150.0115 F.
    for v in [1, 2] {
        let d = converging(
            B { v },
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
        );
        let r = conserve(&d, "AC6");
        let ObjectResult::Junction(j) = &r.results["J1"] else {
            panic!("J1");
        };
        assert!((j.temp_f - 150.0115).abs() < 0.01, "v{v}: {}", j.temp_f);
        assert!(
            j.temp_f - 150.0 > 0.005,
            "enthalpy mixing, not a plain mean"
        );
    }
    // The chiller fixture, in both versions and drawn backwards.
    for (dir, name) in [
        ("valid", "chiller-parallel"),
        ("v2/valid", "chiller-parallel"),
    ] {
        let d = fixture(dir, name);
        for doc in [d.clone(), swap_ends(&d, |_| true).0] {
            let r = conserve(&doc, name);
            let ch = comp_result(&r, "CH1");
            assert!(close(ch.mass_flow_lb_hr, 15969.549), "{dir}");
            assert!(close(ch.inlet_temp_f, 55.25), "{dir}");
            assert!(close(ch.load_btu_hr, 180_000.0), "{dir}");
            assert!(close(comp_result(&r, "C1").mass_flow_lb_hr, 9981.721));
            assert!(close(comp_result(&r, "C2").mass_flow_lb_hr, 5987.828));
        }
    }
}

// ---------------------------------------------------------------------------
// Criterion 3: pipes drawn backwards solve
// ---------------------------------------------------------------------------

#[test]
fn a_v1_pipe_drawn_against_the_flow_now_solves_as_b_to_a() {
    // v1 gave `reverse_flow` for the free bypass-style pipe PM drawn from J2
    // to J1 (against the flow). It is the same drawing for both versions.
    for v in [1, 2] {
        let b = B { v };
        let mut d = converging(
            b,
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
        );
        let pm = pipes_mut(&mut d)
            .iter_mut()
            .find(|p| p["id"] == "PM")
            .unwrap();
        *pm = b.pipe("PM", "J2", "J1");
        let r = conserve(&d, "backwards PM");
        assert_eq!(pipe_result(&r, "PM").direction, Direction::BToA, "v{v}");
        assert_eq!(pipe_result(&r, "Pa1").direction, Direction::AToB, "v{v}");
    }
}

#[test]
fn component_pipes_drawn_from_the_in_port_solve_too() {
    // v1 gave `invalid_port` (`from` on an `in` port). Either end may be
    // either port now.
    let mut d = single_loop(B { v: 2 });
    let b = B { v: 2 };
    let p = pipes_mut(&mut d);
    p[1] = b.pipe("P2", "C1.in", "J1");
    let r = conserve(&d, "C1.in on end a");
    assert_eq!(pipe_result(&r, "P2").direction, Direction::BToA);
    assert_eq!(pipe_result(&r, "P1").direction, Direction::AToB);
}

#[test]
fn every_solved_pipe_has_a_direction_in_the_json() {
    for (name, d) in corpus(2).into_iter().chain(fixture_corpus()) {
        let r = serde_json::to_value(run(&d)).unwrap();
        for (id, obj) in r["results"].as_object().unwrap() {
            if obj["kind"] == "pipe" {
                let dir = obj["direction"].as_str();
                assert!(
                    matches!(dir, Some("a_to_b" | "b_to_a")),
                    "{name}: pipe {id}: {obj}"
                );
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Criterion 4: errors, cross-connections and re-orientation
// ---------------------------------------------------------------------------

fn codes(r: &CalculationResult) -> Vec<(IssueCode, Option<String>)> {
    r.errors
        .iter()
        .map(|e| (e.code, e.object_id.clone()))
        .collect()
}

#[test]
fn every_engine_invalid_fixture_gives_exactly_its_code() {
    let expect: &[(&str, IssueCode)] = &[
        ("open-end", IssueCode::PipeOpenEnd),
        ("two-out-ports", IssueCode::DirectionConflict),
        ("junction-only-receives", IssueCode::NodeNoOutlet),
        ("junction-dead-end", IssueCode::JunctionDeadEnd),
        ("parallel-sources-header", IssueCode::FlowUndetermined),
        ("no-source", IssueCode::NoSource),
    ];
    assert_eq!(fixtures("v2/engine-invalid").len(), expect.len());
    for (name, code) in expect {
        let r = run(&fixture("v2/engine-invalid", name));
        assert_eq!(r.status, Status::Invalid, "{name}");
        assert!(r.results.is_empty(), "{name}");
        assert!(!r.errors.is_empty(), "{name}");
        // `junction-only-receives` also reports the mirrored `node_no_inlet`
        // on its return junction (docs/SCHEMA.md section 6.2).
        let allowed = |c: IssueCode| {
            c == *code || (*name == "junction-only-receives" && c == IssueCode::NodeNoInlet)
        };
        assert!(
            r.errors.iter().all(|e| allowed(e.code)),
            "{name}: {:?}",
            codes(&r)
        );
        assert!(r.errors.iter().any(|e| e.code == *code), "{name}");
        assert_schema(&r, name);
    }
}

#[test]
fn a_pipe_joining_out_to_out_is_a_direction_conflict_on_it() {
    let b = B { v: 2 };
    // Boiler out to coil out directly.
    let d = b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", 60000.0, 20.0, "heating"),
        ],
        vec![],
        vec![
            b.pipe("P1", "B1.out", "C1.out"),
            b.pipe("P2", "C1.in", "B1.in"),
        ],
    );
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    let on_p1 = r
        .errors
        .iter()
        .find(|e| e.object_id.as_deref() == Some("P1"))
        .unwrap();
    assert_eq!(on_p1.code, IssueCode::DirectionConflict);
    assert_eq!(on_p1.related_ids, vec!["B1".to_owned(), "C1".to_owned()]);
}

#[test]
fn a_direction_conflict_through_a_two_pipe_junction_flags_every_pipe_between() {
    let b = B { v: 2 };
    // B1.out - P1 - J1 - P2 - C1.out: J1 has two pipes, so the stretch is
    // P1 + P2, and both are reported.
    let d = b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", 60000.0, 20.0, "heating"),
        ],
        vec![b.node("J1")],
        vec![
            b.pipe("P1", "B1.out", "J1"),
            b.pipe("P2", "J1", "C1.out"),
            b.pipe("P3", "C1.in", "B1.in"),
        ],
    );
    let r = run(&d);
    assert_eq!(r.status, Status::Invalid);
    let flagged: Vec<&str> = r
        .errors
        .iter()
        .filter(|e| e.code == IssueCode::DirectionConflict)
        .map(|e| e.object_id.as_deref().unwrap())
        .collect();
    assert!(
        flagged.contains(&"P1") && flagged.contains(&"P2"),
        "{flagged:?}"
    );
    for e in r
        .errors
        .iter()
        .filter(|e| e.code == IssueCode::DirectionConflict)
    {
        assert_eq!(e.related_ids, vec!["B1".to_owned(), "C1".to_owned()]);
    }
}

#[test]
fn a_source_stream_forced_backwards_is_reverse_flow() {
    // C2 recirculates more than C1 takes, so the boiler's own flow would be
    // 1000 - 1500 < 0.
    for v in [1, 2] {
        let d = injection_loop(B { v }, 20_000.0, 15_000.0 * 2.0);
        // C1: 20000/20 = 1000. C2: 30000/10 = 3000. Source flow = -2000.
        let r = run(&d);
        assert_eq!(r.status, Status::Invalid, "v{v}");
        assert!(
            r.errors.iter().all(|e| e.code == IssueCode::ReverseFlow),
            "{:?}",
            codes(&r)
        );
        let mut ids: Vec<&str> = r
            .errors
            .iter()
            .map(|e| e.object_id.as_deref().unwrap())
            .collect();
        ids.sort_unstable();
        assert_eq!(ids, ["P1", "P4"], "the boiler's own pipes");
        assert!(r.errors.iter().all(|e| e.related_ids == ["B1"]));
        assert!(r.results.is_empty());
    }
}

#[test]
fn a_free_cross_connection_runs_in_whichever_direction_the_flows_say() {
    for v in [1, 2] {
        let b = B { v };
        // X = C3 - C2 at Jb. C3 > C2: Ja to Jb (a_to_b as drawn).
        let r = conserve(&cross_connection(b, 60000.0, 40000.0, 60000.0), "X a_to_b");
        assert_eq!(pipe_result(&r, "X").direction, Direction::AToB, "v{v}");
        assert!(close(pipe_result(&r, "X").mass_flow_lb_hr, 1000.0), "v{v}");
        // C3 < C2: Jb to Ja (b_to_a as drawn). v1 gave `reverse_flow` here.
        let r = conserve(&cross_connection(b, 60000.0, 60000.0, 40000.0), "X b_to_a");
        assert_eq!(pipe_result(&r, "X").direction, Direction::BToA, "v{v}");
        assert!(close(pipe_result(&r, "X").mass_flow_lb_hr, 1000.0), "v{v}");
        // The coil streams are untouched by either answer.
        for p in ["P2", "P3", "P4", "P5", "P7", "P8"] {
            assert_eq!(pipe_result(&r, p).direction, Direction::AToB, "{p}");
        }
    }
}

#[test]
fn a_cross_connection_with_equal_coil_flows_carries_no_flow() {
    let r = run(&cross_connection(B { v: 2 }, 60000.0, 40000.0, 40000.0));
    assert_eq!(r.status, Status::Invalid);
    assert!(
        r.errors
            .iter()
            .any(|e| e.code == IssueCode::ZeroFlow && e.object_id.as_deref() == Some("X")),
        "{:?}",
        codes(&r)
    );
}

/// A cross-connection whose flow is a tiny fraction of the total, built so
/// that the `Q / dT` proxy flows and the real coil flows disagree about its
/// direction. The proxies say Jb to Ja, but the real flow of C3 (whose inlet
/// is the colder water at Jb) is a little larger than C2's, so the water must
/// run Ja to Jb. This needs the stage-4 re-orientation.
fn near_balanced(v: i64) -> Value {
    let b = B { v };
    // Real flow per BTU/hr at 180 F and at 160 F inlet, dT 20 F.
    let (r180, r160) = (h(180.0) - h(160.0), h(160.0) - h(140.0));
    assert!(r180 > r160, "water's enthalpy per F rises with temperature");
    let q2 = 40_000.0;
    // Proxy: q3 / 20 < q2 / 20 (Jb to Ja). Real: q3 / r160 > q2 / r180.
    let q3 = q2 * (1.0 + r160 / r180) / 2.0;
    assert!(q3 < q2 && q3 / r160 > q2 / r180);
    cross_connection(b, 60_000.0, q2, q3)
}

#[test]
fn a_near_balanced_cross_connection_is_re_oriented_in_stage_4() {
    for v in [1, 2] {
        let d = near_balanced(v);
        let desc = parse_system(&d.to_string()).unwrap();
        let (r, reorientations) = calculate_traced(&desc, 50);
        assert_eq!(r.status, Status::Ok, "v{v}: {:?}", r.errors);
        assert!(reorientations >= 1, "v{v}: stage 4 did not run");
        assert!(reorientations <= 2, "v{v}: {reorientations}");
        // The real flows settle on Ja to Jb, against the proxy answer.
        assert_eq!(pipe_result(&r, "X").direction, Direction::AToB, "v{v}");
        let x = pipe_result(&r, "X").mass_flow_lb_hr;
        let total = pipe_result(&r, "P1").mass_flow_lb_hr;
        assert!(x > 0.0 && x < 0.005 * total, "v{v}: X is {x} of {total}");
        assert_conservation(&desc, &r, "near balanced");
        // The same system drawn backwards and in another order gives the
        // same numbers.
        assert_invariant(&format!("near-balanced v{v}"), &d);
    }
}

#[test]
fn ordinary_systems_need_no_re_orientation() {
    for (name, d) in corpus(2).into_iter().chain(fixture_corpus()) {
        let desc = parse_system(&d.to_string()).unwrap();
        let (r, n) = calculate_traced(&desc, 50);
        if r.status == Status::Ok && !name.contains("cross-connection") {
            assert_eq!(n, 0, "{name}");
        }
    }
}

// ---------------------------------------------------------------------------
// Criterion 6: speed
// ---------------------------------------------------------------------------

#[test]
fn two_hundred_coils_in_parallel_with_mixed_ends_in_under_a_second() {
    let b = B { v: 2 };
    let mut components = vec![b.boiler("B1", 180.0)];
    let mut pipes = vec![b.pipe("PS", "B1.out", "JS"), b.pipe("PR", "B1.in", "JR")];
    for i in 0..200 {
        let load = 10_000.0 + 500.0 * i as f64;
        let dt = 10.0 + (i % 11) as f64;
        components.push(b.coil(&format!("C{i}"), load, dt, "heating"));
        let (pa, pb) = (format!("PA{i}"), format!("PB{i}"));
        let (c_in, c_out) = (format!("C{i}.in"), format!("C{i}.out"));
        // Alternate the end order, so half the pipes are "backwards".
        pipes.push(if i % 2 == 0 {
            b.pipe(&pa, "JS", &c_in)
        } else {
            b.pipe(&pa, &c_in, "JS")
        });
        pipes.push(if i % 3 == 0 {
            b.pipe(&pb, &c_out, "JR")
        } else {
            b.pipe(&pb, "JR", &c_out)
        });
    }
    let d = b.doc(components, vec![b.node("JS"), b.node("JR")], pipes);
    let text = d.to_string();
    let start = Instant::now();
    let r = calculate_json(&text);
    let elapsed = start.elapsed();
    println!("200 coils, mixed ends: {elapsed:?}");
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    assert!(elapsed.as_secs_f64() < 1.0, "took {elapsed:?}");
    assert_conservation(&parse_system(&text).unwrap(), &r, "200 coils");
}

// ---------------------------------------------------------------------------
// Stage-4 determinism and sign failures (architect decision on PR #26)
// ---------------------------------------------------------------------------

/// The reviewer's topology, ids suffixed with `sfx`: `B1.out -> Ja`; branches
/// `Ja -> C1 -> Jr` and `Ja -> C2 -> Jb -> C3 -> Jr`; `Jr -> B1.in`; and the
/// free pipe `X: Ja -> Jb`. The eight non-X pipes are `P1..P8` in the order
/// B1.out->Ja, Ja->C1.in, C1.out->Jr, Ja->C2.in, C2.out->Jb, Jr->B1.in,
/// Jb->C3.in, C3.out->Jr. With `recirc`, a tiny coil `CR` recirculates Jb
/// through pipes `R1` and `R2`.
fn reviewer_parts(sfx: &str, c3: (f64, f64), recirc: bool) -> (Vec<Value>, Vec<Value>, Vec<Value>) {
    let b = B { v: 2 };
    let n = |s: &str| format!("{s}{sfx}");
    let mut components = vec![
        b.boiler(&n("B1"), 180.0),
        b.coil(&n("C1"), 60_000.0, 20.0, "heating"),
        b.coil(&n("C2"), 40_000.0, 20.0, "heating"),
        b.coil(&n("C3"), c3.0, c3.1, "heating"),
    ];
    let nodes = vec![b.node(&n("Ja")), b.node(&n("Jb")), b.node(&n("Jr"))];
    // Suffix the object id of an end spec, keeping its port.
    let e = |spec: &str| match spec.split_once('.') {
        Some((id, port)) => format!("{}.{port}", n(id)),
        None => n(spec),
    };
    let p = |id: &str, a: &str, c: &str| b.pipe(&n(id), &e(a), &e(c));
    let mut pipes = vec![
        p("P1", "B1.out", "Ja"),
        p("P2", "Ja", "C1.in"),
        p("P3", "C1.out", "Jr"),
        p("P4", "Ja", "C2.in"),
        p("P5", "C2.out", "Jb"),
        p("P6", "Jr", "B1.in"),
        p("P7", "Jb", "C3.in"),
        p("P8", "C3.out", "Jr"),
        p("X", "Ja", "Jb"),
    ];
    if recirc {
        components.push(b.coil(&n("CR"), 100.0, 0.0001, "heating"));
        pipes.push(p("R1", "Jb", "CR.in"));
        pipes.push(p("R2", "CR.out", "Jb"));
    }
    (components, nodes, pipes)
}

fn reviewer_doc(c3: (f64, f64), recirc: bool) -> Value {
    let (c, n, p) = reviewer_parts("", c3, recirc);
    B { v: 2 }.doc(c, n, p)
}

/// Pipes of `d` in the order given by `ids`.
fn with_pipe_order(d: &Value, ids: &[&str]) -> Value {
    let mut d = d.clone();
    let all = pipes_mut(&mut d);
    let mut ordered = Vec::new();
    for id in ids {
        let at = all.iter().position(|p| p["id"] == *id).unwrap();
        ordered.push(all.remove(at));
    }
    assert!(all.is_empty(), "order must name every pipe");
    *all = ordered;
    d
}

/// Deterministic xorshift for the seeded permutations.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            v.swap(i, (self.next() % (i as u64 + 1)) as usize);
        }
    }
}

/// The reviewer's order failure: a recirculation coil with an almost zero
/// temperature change makes the stage-4 iteration hypersensitive to summation
/// order. Both orders must now give the same answer, bit for bit.
#[test]
fn the_recirculation_case_is_identical_under_the_reviewers_two_orders() {
    let d = reviewer_doc((39_900.0, 20.0), true);
    let natural = with_pipe_order(
        &d,
        &[
            "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "X", "R1", "R2",
        ],
    );
    let permuted = with_pipe_order(
        &d,
        &[
            "P7", "P6", "X", "P4", "P2", "P3", "R1", "P8", "R2", "P5", "P1",
        ],
    );
    let (a, b) = (run(&natural), run(&permuted));
    assert_eq!(a.status, Status::Ok, "{:?}", a.errors);
    assert_eq!(b.status, Status::Ok, "{:?}", b.errors);
    assert_eq!(
        serde_json::to_value(&a.results).unwrap(),
        serde_json::to_value(&b.results).unwrap(),
        "pipe order changed the numbers"
    );
}

/// Results with each pipe's direction expressed against the base document's
/// ends: `swapped[id]` says the document has that pipe's ends swapped.
fn canonical_results(res: &CalculationResult, swapped: &BTreeMap<String, bool>) -> Value {
    let mut v = serde_json::to_value(&res.results).unwrap();
    for (id, s) in swapped {
        if *s {
            let dir = &mut v[id]["direction"];
            *dir = json!(match dir.as_str().unwrap() {
                "a_to_b" => "b_to_a",
                _ => "a_to_b",
            });
        }
    }
    v
}

/// Seeded random permutations of components, nodes and pipes with random end
/// swaps: the serialized results are exactly equal, not just close.
#[test]
fn random_record_orders_and_end_swaps_give_bit_identical_results() {
    for (what, d) in [
        ("79950/40", reviewer_doc((79_950.0, 40.0), false)),
        ("recirculation", reviewer_doc((39_900.0, 20.0), true)),
    ] {
        let base = run(&d);
        assert_eq!(base.status, Status::Ok, "{what}: {:?}", base.errors);
        let none = BTreeMap::new();
        let want = canonical_results(&base, &none);
        let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
        for round in 0..60 {
            let mut p = d.clone();
            rng.shuffle(p["components"].as_array_mut().unwrap());
            rng.shuffle(p["nodes"].as_array_mut().unwrap());
            rng.shuffle(pipes_mut(&mut p));
            let picks: Vec<bool> = (0..pipes_mut(&mut p).len())
                .map(|_| rng.next().is_multiple_of(2))
                .collect();
            let (p, swapped) = swap_ends(&p, |i| picks[i]);
            let swapped: BTreeMap<String, bool> = pipes_mut(&mut p.clone())
                .iter()
                .zip(swapped)
                .map(|(pipe, s)| (pipe["id"].as_str().unwrap().to_owned(), s))
                .collect();
            let res = run(&p);
            assert_eq!(res.status, Status::Ok, "{what} #{round}: {:?}", res.errors);
            assert_eq!(
                canonical_results(&res, &swapped),
                want,
                "{what} #{round}: results depend on the record order"
            );
        }
    }
}

/// Two loops with disjoint ids. The first solves alone (C3 79950 at 40 F); in
/// the second the real seeded flows of C2 and C3 are equal, so its free pipe
/// `X_2` carries no flow.
fn two_loops() -> Value {
    let (mut c, mut n, mut p) = reviewer_parts("", (79_950.0, 40.0), false);
    let (c2, n2, p2) = reviewer_parts("_2", (79_929.902_596_240_72, 40.0), false);
    c.extend(c2);
    n.extend(n2);
    p.extend(p2);
    B { v: 2 }.doc(c, n, p)
}

/// A free-stream reversal fixed by re-orientation must not leak as
/// `reverse_flow` next to an unrelated real `zero_flow` (section 14.4).
#[test]
fn a_free_reversal_does_not_leak_next_to_an_unrelated_zero_flow() {
    let alone = reviewer_doc((79_950.0, 40.0), false);
    assert_eq!(run(&alone).status, Status::Ok);
    let r = run(&two_loops());
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty());
    assert_eq!(
        codes(&r),
        [(IssueCode::ZeroFlow, Some("X_2".to_owned()))],
        "{:#?}",
        r.errors
    );
    // The same answer in any record order.
    let mut rng = Rng(7);
    for _ in 0..20 {
        let mut d = two_loops();
        rng.shuffle(d["components"].as_array_mut().unwrap());
        rng.shuffle(pipes_mut(&mut d));
        assert_eq!(codes(&run(&d)), codes(&r));
    }
}

// ---------------------------------------------------------------------------
// P2-T18: proxy-zero free streams are decided by the real flows (PLAN 15.1)
// ---------------------------------------------------------------------------

/// X's flow in the reviewer example R, as the v1 pipeline measured it.
const R_X_FLOW: f64 = 4.640_771_319_312_989;

/// The reviewer example R (request version `v`). `ja` names the junction at
/// the head of the supply (renaming it `Jc` puts the reference sense of X
/// against the flow). `x_reversed` draws X from Jb to `ja`. C3 is
/// `(load, dT)`: `(80000, 40)` is R, `(40000, 20)` is R0.
fn proxy_r(v: i64, x_reversed: bool, ja: &str, c3: (f64, f64)) -> Value {
    let b = B { v };
    let (x_a, x_b) = if x_reversed { ("Jb", ja) } else { (ja, "Jb") };
    b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", 60_000.0, 20.0, "heating"),
            b.coil("C2", 40_000.0, 20.0, "heating"),
            b.coil("C3", c3.0, c3.1, "heating"),
        ],
        vec![b.node(ja), b.node("Jb"), b.node("Jr")],
        vec![
            b.pipe("P1", "B1.out", ja),
            b.pipe("P2", ja, "C1.in"),
            b.pipe("P3", "C1.out", "Jr"),
            b.pipe("P4", ja, "C2.in"),
            b.pipe("P5", "C2.out", "Jb"),
            b.pipe("P6", "Jr", "B1.in"),
            b.pipe("P7", "Jb", "C3.in"),
            b.pipe("P8", "C3.out", "Jr"),
            b.pipe("X", x_a, x_b),
        ],
    )
}

/// The hung loop H: a coil loop `CA -> CB` on junction `jl`, tied to the main
/// loop (at `jm`) only by the free pipe X. Zero flow in X, whatever the ids.
fn hung_loop(jl: &str, jm: &str, x_reversed: bool) -> Value {
    let b = B { v: 2 };
    let (x_a, x_b) = if x_reversed { (jm, jl) } else { (jl, jm) };
    b.doc(
        vec![
            b.boiler("B1", 180.0),
            b.coil("C1", 60_000.0, 20.0, "heating"),
            b.coil("CA", 10_000.0, 20.0, "heating"),
            b.coil("CB", 10_000.0, 20.0, "heating"),
        ],
        vec![b.node(jl), b.node(jm)],
        vec![
            b.pipe("P1", "B1.out", jm),
            b.pipe("P2", jm, "C1.in"),
            b.pipe("P3", "C1.out", "B1.in"),
            b.pipe("L1", jl, "CA.in"),
            b.pipe("L2", "CA.out", "CB.in"),
            b.pipe("L3", "CB.out", jl),
            b.pipe("X", x_a, x_b),
        ],
    )
}

/// The hub Z: three separate boiler loops `Bi -> Ji -> Ci -> Bi`, each tied to
/// the hub junction `hub` by a free pipe Xi (drawn `hub -> Ji` when
/// `x_reversed`). Every Xi carries exactly zero flow.
fn hub(v: i64, hub: &str, x_reversed: bool) -> Value {
    let b = B { v };
    let mut components = Vec::new();
    let mut nodes = vec![b.node(hub)];
    let mut pipes = Vec::new();
    for i in 1..=3 {
        let (bo, co, j, x) = (
            format!("B{i}"),
            format!("C{i}"),
            format!("J{i}"),
            format!("X{i}"),
        );
        components.push(b.boiler(&bo, 180.0));
        components.push(b.coil(&co, 60_000.0, 20.0, "heating"));
        nodes.push(b.node(&j));
        pipes.push(b.pipe(&format!("P{i}a"), &format!("{bo}.out"), &j));
        pipes.push(b.pipe(&format!("P{i}b"), &j, &format!("{co}.in")));
        pipes.push(b.pipe(&format!("P{i}c"), &format!("{co}.out"), &format!("{bo}.in")));
        pipes.push(if x_reversed {
            b.pipe(&x, hub, &j)
        } else {
            b.pipe(&x, &j, hub)
        });
    }
    b.doc(components, nodes, pipes)
}

fn assert_hub_zero_flows(d: &Value, what: &str) {
    let (r, n) = traced(d);
    assert_eq!(r.status, Status::Invalid, "{what}: {:#?}", r.errors);
    assert!(r.results.is_empty(), "{what}");
    assert_eq!(
        codes(&r),
        [
            (IssueCode::ZeroFlow, Some("X1".to_owned())),
            (IssueCode::ZeroFlow, Some("X2".to_owned())),
            (IssueCode::ZeroFlow, Some("X3".to_owned())),
        ],
        "{what}: {:#?}",
        r.errors
    );
    assert_eq!(n, 0, "{what}: re-orientations");
}

#[test]
fn p2_t18_a_hub_of_provisional_streams_gives_zero_flow_never_internal_error() {
    // Z (hub JZ sorts last), Z' (J0 sorts first) and Z'' (J2b sorts between
    // J2 and J3), X drawn both ways, as v2; Z also as v1.
    for (name, id) in [("Z", "JZ"), ("Z'", "J0"), ("Z''", "J2b")] {
        for x_reversed in [false, true] {
            let what = format!("{name} v2 reversed={x_reversed}");
            assert_hub_zero_flows(&hub(2, id, x_reversed), &what);
        }
    }
    for x_reversed in [false, true] {
        assert_hub_zero_flows(
            &hub(1, "JZ", x_reversed),
            &format!("Z v1 reversed={x_reversed}"),
        );
    }
}

fn traced(d: &Value) -> (CalculationResult, usize) {
    calculate_traced(&parse_system(&d.to_string()).unwrap(), 50)
}

fn assert_only_zero_flow_on_x(d: &Value, what: &str) {
    let (r, n) = traced(d);
    assert_eq!(r.status, Status::Invalid, "{what}");
    assert!(r.results.is_empty(), "{what}");
    assert_eq!(
        codes(&r),
        [(IssueCode::ZeroFlow, Some("X".to_owned()))],
        "{what}: {:#?}",
        r.errors
    );
    assert_eq!(n, 0, "{what}: re-orientations");
}

#[test]
fn p2_t18_r_solves_as_in_v1_whichever_way_x_is_drawn() {
    let mut runs = Vec::new();
    for v in [1, 2] {
        for x_reversed in [false, true] {
            let what = format!("R v{v} reversed={x_reversed}");
            let d = proxy_r(v, x_reversed, "Ja", (80_000.0, 40.0));
            let (r, n) = traced(&d);
            assert_eq!(r.status, Status::Ok, "{what}: {:?}", r.errors);
            assert_eq!(n, 0, "{what}: re-orientations");
            let x = pipe_result(&r, "X");
            assert!(
                (x.mass_flow_lb_hr - R_X_FLOW).abs() <= 1e-7 * R_X_FLOW,
                "{what}: {}",
                x.mass_flow_lb_hr
            );
            // The water runs Ja to Jb.
            let want = if x_reversed {
                Direction::BToA
            } else {
                Direction::AToB
            };
            assert_eq!(x.direction, want, "{what}");
            conserve(&d, &what);
            runs.push((what, serde_json::to_value(&r).unwrap()));
        }
    }
    for (what, r) in &runs[1..] {
        assert_same_numbers(&runs[0].1, r, 1e-12, what);
    }
}

#[test]
fn p2_t18_a_wrong_provisional_sense_costs_one_re_orientation() {
    // With Ja renamed Jc the reference sense of X (Jb to Jc) runs against
    // the flow.
    for v in [1, 2] {
        let d = proxy_r(v, false, "Jc", (80_000.0, 40.0));
        let (r, n) = traced(&d);
        assert_eq!(r.status, Status::Ok, "v{v}: {:?}", r.errors);
        assert_eq!(n, 1, "v{v}: re-orientations");
        let x = pipe_result(&r, "X");
        assert!((x.mass_flow_lb_hr - R_X_FLOW).abs() <= 1e-7 * R_X_FLOW);
        // Drawn Jc -> Jb, and the water runs Jc to Jb.
        assert_eq!(x.direction, Direction::AToB, "v{v}");
        conserve(&d, "R with Jc");
    }
}

#[test]
fn p2_t18_a_genuine_zero_is_still_zero_flow_on_x() {
    for v in [1, 2] {
        for x_reversed in [false, true] {
            let d = proxy_r(v, x_reversed, "Ja", (40_000.0, 20.0));
            assert_only_zero_flow_on_x(&d, &format!("R0 v{v} reversed={x_reversed}"));
        }
    }
}

#[test]
fn p2_t18_a_hung_loop_is_repaired_not_cut_off() {
    // H: the loop junction has the smaller id, so the reference sense of X
    // would cut the coil loop off. H': the ids are swapped.
    for (jl, jm, what) in [("J1", "J2", "H"), ("J2", "J1", "H'")] {
        for x_reversed in [false, true] {
            let d = hung_loop(jl, jm, x_reversed);
            assert_only_zero_flow_on_x(&d, &format!("{what} reversed={x_reversed}"));
        }
    }
}

#[test]
fn p2_t18_source_streams_keep_their_stage_3_rules() {
    // R with X replaced by a second boiler B2: its proxy flow is zero.
    let b = B { v: 2 };
    let mut d = proxy_r(2, false, "Ja", (80_000.0, 40.0));
    pipes_mut(&mut d).pop();
    d["components"]
        .as_array_mut()
        .unwrap()
        .push(b.boiler("B2", 180.0));
    pipes_mut(&mut d).push(b.pipe("Q1", "Ja", "B2.in"));
    pipes_mut(&mut d).push(b.pipe("Q2", "B2.out", "Jb"));
    let (r, n) = traced(&d);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(n, 0);
    let mut got = codes(&r);
    got.sort_by(|a, b| a.1.cmp(&b.1));
    let want = vec![
        (IssueCode::ZeroFlow, Some("Q1".to_owned())),
        (IssueCode::ZeroFlow, Some("Q2".to_owned())),
    ];
    assert_eq!(got, want, "{:#?}", r.errors);

    // A source stream forced backwards is still `reverse_flow`, naming its
    // sources (see also `a_source_stream_forced_backwards_is_reverse_flow`).
    let r = run(&injection_loop(B { v: 2 }, 20_000.0, 30_000.0));
    assert!(r.errors.iter().all(|e| e.code == IssueCode::ReverseFlow));
    assert!(r.errors.iter().all(|e| e.related_ids == ["B1"]));
}

/// R, R0, H and Z in every seeded record order and end swap: R's serialized
/// results are bit-identical, and the error lists of R0 and H are identical.
#[test]
fn p2_t18_record_orders_and_end_swaps_do_not_change_the_answer() {
    let cases = [
        ("R", proxy_r(2, false, "Ja", (80_000.0, 40.0))),
        ("R0", proxy_r(2, false, "Ja", (40_000.0, 20.0))),
        ("H", hung_loop("J1", "J2", false)),
        ("H'", hung_loop("J2", "J1", false)),
        ("Z", hub(2, "JZ", false)),
        ("Z reversed", hub(2, "JZ", true)),
    ];
    for (what, d) in cases {
        let base = run(&d);
        let want_ok = what == "R";
        assert_eq!(
            base.status == Status::Ok,
            want_ok,
            "{what}: {:?}",
            base.errors
        );
        let want_results = canonical_results(&base, &BTreeMap::new());
        let want_errors = serde_json::to_value(&base.errors).unwrap();
        let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
        for round in 0..60 {
            let mut p = d.clone();
            rng.shuffle(p["components"].as_array_mut().unwrap());
            rng.shuffle(p["nodes"].as_array_mut().unwrap());
            rng.shuffle(pipes_mut(&mut p));
            let picks: Vec<bool> = (0..pipes_mut(&mut p).len())
                .map(|_| rng.next().is_multiple_of(2))
                .collect();
            let (p, swapped) = swap_ends(&p, |i| picks[i]);
            let swapped: BTreeMap<String, bool> = pipes_mut(&mut p.clone())
                .iter()
                .zip(swapped)
                .map(|(pipe, s)| (pipe["id"].as_str().unwrap().to_owned(), s))
                .collect();
            let res = run(&p);
            assert_eq!(res.status, base.status, "{what} #{round}: {:?}", res.errors);
            if want_ok {
                assert_eq!(
                    canonical_results(&res, &swapped),
                    want_results,
                    "{what} #{round}: results depend on the record order"
                );
            } else {
                assert_eq!(
                    serde_json::to_value(&res.errors).unwrap(),
                    want_errors,
                    "{what} #{round}: errors depend on the record order"
                );
            }
        }
    }
}
