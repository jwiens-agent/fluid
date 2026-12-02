//! Tester-added P2-T3 coverage through the real `fluid-api` binary:
//! direction-free solve on unusual topologies (two sources, series coils,
//! cross-connections), swap invariance, per-object errors, and pipe directions.
//! Documents are built here independently of the engine's own test helpers.

use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};

struct Guard(Child);
impl Drop for Guard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Port choice and bind are separate steps, so parallel tests can pick the same
/// port. Serialize start-up in this process and retry with a fresh port if the
/// child exits without announcing that it is listening.
fn start() -> (SocketAddr, Guard) {
    static START_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _serial = START_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    for _ in 0..20 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        drop(l);
        let mut child = Command::new(env!("CARGO_BIN_EXE_fluid-api"))
            .env("FLUID_ADDR", addr.to_string())
            .stdout(Stdio::piped())
            .spawn()
            .expect("spawn fluid-api");
        let stdout = child.stdout.take().unwrap();
        let guard = Guard(child);
        let mut line = String::new();
        let n = BufReader::new(stdout).read_line(&mut line).unwrap_or(0);
        if n > 0 && line.contains("listening") {
            return (addr, guard);
        }
    }
    panic!("fluid-api failed to start after 20 attempts");
}

fn post(addr: SocketAddr, doc: &Value) -> Value {
    let body = doc.to_string();
    let req = format!(
        "POST /api/v1/calculate HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    let mut s = TcpStream::connect(addr).unwrap();
    s.write_all(req.as_bytes()).unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    let st: u16 = out[9..12].parse().unwrap();
    assert_eq!(st, 200, "{out}");
    serde_json::from_str(out.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

fn fixture(rel: &str) -> Value {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
        .join(rel);
    serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap()
}

fn end(spec: &str) -> Value {
    match spec.split_once('.') {
        Some((id, port)) => json!({"id": id, "port": port}),
        None => json!({"id": spec}),
    }
}
fn pipe(id: &str, a: &str, b: &str) -> Value {
    json!({"id": id, "a": end(a), "b": end(b), "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
}
fn boiler(id: &str, t: f64) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0}, "parameters": {"supply_temp_f": t}})
}
fn coil(id: &str, load: f64, dt: f64) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": "heating"}})
}
fn junction(id: &str) -> Value {
    json!({"id": id, "position": {"x": 0, "y": 0}})
}
fn doc(components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
    json!({"version": 2, "components": components, "nodes": nodes, "pipes": pipes})
}

/// Swap `a`/`b` of the pipes whose index bit is set in `mask`.
fn swapped(d: &Value, mask: u32) -> Value {
    let mut d = d.clone();
    for (i, p) in d["pipes"].as_array_mut().unwrap().iter_mut().enumerate() {
        if mask >> i & 1 == 1 {
            let (a, b) = (p["a"].clone(), p["b"].clone());
            p["a"] = b;
            p["b"] = a;
        }
    }
    d
}

fn num(r: &Value, id: &str, f: &str) -> f64 {
    r["results"][id][f]
        .as_f64()
        .unwrap_or_else(|| panic!("{id}.{f} in {r}"))
}

fn close(a: f64, b: f64, rel: f64) -> bool {
    (a - b).abs() <= rel * a.abs().max(b.abs()).max(1e-9)
}

/// Every numeric result equal (relative 1e-9) except `direction`, which must
/// flip exactly where the pipe was swapped.
fn assert_same_numbers(base: &Value, other: &Value, base_doc: &Value, mask: u32, label: &str) {
    assert_eq!(other["status"], "ok", "{label}: {other}");
    let br = base["results"].as_object().unwrap();
    let or = other["results"].as_object().unwrap();
    assert_eq!(br.len(), or.len(), "{label}");
    for (id, v) in br {
        for (k, x) in v.as_object().unwrap() {
            if let Some(x) = x.as_f64() {
                let y = or[id][k]
                    .as_f64()
                    .unwrap_or_else(|| panic!("{label} {id}.{k}"));
                assert!(close(x, y, 1e-9), "{label}: {id}.{k} {x} vs {y}");
            }
        }
    }
    for (i, p) in base_doc["pipes"].as_array().unwrap().iter().enumerate() {
        let id = p["id"].as_str().unwrap();
        let d0 = base["results"][id]["direction"].as_str().unwrap();
        let d1 = other["results"][id]["direction"].as_str().unwrap();
        let flipped = mask >> i & 1 == 1;
        let expect = match (d0, flipped) {
            (d, false) => d,
            ("a_to_b", true) => "b_to_a",
            ("b_to_a", true) => "a_to_b",
            (d, true) => d,
        };
        assert_eq!(d1, expect, "{label}: direction of {id}");
    }
}

/// Mass balance at every junction using the reported directions.
fn assert_junction_balance(d: &Value, r: &Value) {
    for n in d["nodes"].as_array().unwrap() {
        let nid = n["id"].as_str().unwrap();
        let (mut inflow, mut outflow) = (0.0, 0.0);
        for p in d["pipes"].as_array().unwrap() {
            let pid = p["id"].as_str().unwrap();
            let m = num(r, pid, "mass_flow_lb_hr");
            let dir = r["results"][pid]["direction"].as_str().unwrap();
            let (from_a, a_is, b_is) = (dir == "a_to_b", p["a"]["id"] == nid, p["b"]["id"] == nid);
            if (a_is && from_a) || (b_is && !from_a) {
                outflow += m;
            }
            if (b_is && from_a) || (a_is && !from_a) {
                inflow += m;
            }
        }
        assert!(
            close(inflow, outflow, 1e-6),
            "{nid}: in {inflow} out {outflow}"
        );
    }
}

fn errors(r: &Value) -> Vec<(String, Option<String>)> {
    let mut v: Vec<_> = r["errors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            (
                e["code"].as_str().unwrap().to_string(),
                e["object_id"].as_str().map(String::from),
            )
        })
        .collect();
    v.sort();
    v
}

// ---------- AC5 / AC6 / every pipe has a direction ----------

#[test]
fn ac5_with_any_subset_of_pipes_swapped_gives_the_v1_numbers() {
    let (addr, _g) = start();
    let base_doc = fixture("v2/valid/ac5-parallel-coils.json");
    let base = post(addr, &base_doc);
    assert_eq!(base["status"], "ok");
    assert!(close(num(&base, "B1", "mass_flow_lb_hr"), 8151.102, 0.005));
    // v1 file as the oracle too.
    let v1 = post(addr, &fixture("valid/ac5-parallel-coils.json"));
    assert_eq!(v1["results"], base["results"]);
    // 8 pipes: all 256 subsets.
    for mask in 0u32..256 {
        let r = post(addr, &swapped(&base_doc, mask));
        assert_same_numbers(&base, &r, &base_doc, mask, &format!("mask {mask:08b}"));
        assert_eq!(r["warnings"], json!([]), "mask {mask}");
        for (id, flow) in [("C1", 2994.925), ("C2", 2661.556), ("C3", 2494.621)] {
            assert!(
                close(num(&r, id, "mass_flow_lb_hr"), flow, 0.005),
                "{id} mask {mask}"
            );
        }
        assert!(close(num(&r, "B1", "inlet_temp_f"), 164.6938, 0.005));
    }
}

#[test]
fn every_pipe_of_every_valid_fixture_has_a_direction_and_junctions_balance() {
    let (addr, _g) = start();
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v2/valid");
    let mut n = 0;
    for e in std::fs::read_dir(dir).unwrap() {
        let name = e.unwrap().file_name().into_string().unwrap();
        let d = fixture(&format!("v2/valid/{name}"));
        let r = post(addr, &d);
        assert_eq!(r["status"], "ok", "{name}: {r}");
        for p in d["pipes"].as_array().unwrap() {
            let id = p["id"].as_str().unwrap();
            let dir = r["results"][id]["direction"].as_str();
            assert!(
                matches!(dir, Some("a_to_b" | "b_to_a")),
                "{name} {id}: {dir:?}"
            );
        }
        assert_junction_balance(&d, &r);
        n += 1;
    }
    assert_eq!(n, 8);
}

#[test]
fn ac6_mixing_temperature_holds_when_drawn_backwards() {
    let (addr, _g) = start();
    // Two boiler/coil branches converging on J1, mixed through PM to J2,
    // return split back to both boilers (AC6 layout), built independently.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            boiler("B2", 140.0),
            coil("C1", 50000.0, 20.0),
            coil("C2", 50000.0, 20.0),
        ],
        vec![junction("J1"), junction("J2")],
        vec![
            pipe("Pa1", "B1.out", "C1.in"),
            pipe("Pb1", "C1.out", "J1"),
            pipe("Pr1", "J2", "B1.in"),
            pipe("Pa2", "B2.out", "C2.in"),
            pipe("Pb2", "C2.out", "J1"),
            pipe("Pr2", "J2", "B2.in"),
            pipe("PM", "J1", "J2"),
        ],
    );
    let base = post(addr, &d);
    assert_eq!(base["status"], "ok", "{base}");
    // Mixed temperature lies strictly between the two branch return temps and
    // is flow weighted (enthalpy balance), not a plain average.
    let (m1, t1) = (
        num(&base, "C1", "mass_flow_lb_hr"),
        num(&base, "C1", "outlet_temp_f"),
    );
    let (m2, t2) = (
        num(&base, "C2", "mass_flow_lb_hr"),
        num(&base, "C2", "outlet_temp_f"),
    );
    let tj = num(&base, "J1", "temp_f");
    let weighted = (m1 * t1 + m2 * t2) / (m1 + m2);
    assert!(
        (tj - weighted).abs() < 0.05,
        "J1 {tj} vs weighted {weighted}"
    );
    assert_junction_balance(&d, &base);
    for mask in [0b1111111u32, 0b1010101, 0b0000001, 0b1000000, 0b0111000] {
        let r = post(addr, &swapped(&d, mask));
        assert_same_numbers(&base, &r, &d, mask, &format!("mask {mask:07b}"));
    }
    // The shipped mixing fixture still mixes (chiller + boiler).
    let ch = post(addr, &fixture("v2/valid/chiller-parallel.json"));
    assert_eq!(ch["status"], "ok");
}

// ---------- unusual topologies ----------

#[test]
fn two_independent_sources_each_loop_solves_whatever_way_it_is_drawn() {
    let (addr, _g) = start();
    let d = doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", 40000.0, 20.0),
            boiler("B2", 150.0),
            coil("C2", 90000.0, 30.0),
        ],
        vec![],
        vec![
            pipe("A1", "B1.out", "C1.in"),
            pipe("A2", "C1.out", "B1.in"),
            pipe("B1p", "B2.out", "C2.in"),
            pipe("B2p", "C2.out", "B2.in"),
        ],
    );
    let base = post(addr, &d);
    assert_eq!(base["status"], "ok", "{base}");
    for (c, load, dt) in [("C1", 40000.0, 20.0), ("C2", 90000.0, 30.0)] {
        // load = m * cp * dt with cp near 1 BTU/lb F
        let m = num(&base, c, "mass_flow_lb_hr");
        assert!(close(m * dt, load, 0.02), "{c}: m {m}");
    }
    for mask in 0u32..16 {
        let r = post(addr, &swapped(&d, mask));
        assert_same_numbers(&base, &r, &d, mask, &format!("mask {mask:04b}"));
    }
}

#[test]
fn series_coils_chain_temperatures_and_directions_for_every_drawing() {
    let (addr, _g) = start();
    let d = doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", 60000.0, 20.0),
            coil("C2", 30000.0, 10.0),
            coil("C3", 15000.0, 5.0),
        ],
        vec![],
        vec![
            pipe("P1", "B1.out", "C1.in"),
            pipe("P2", "C1.out", "C2.in"),
            pipe("P3", "C2.out", "C3.in"),
            pipe("P4", "C3.out", "B1.in"),
        ],
    );
    let base = post(addr, &d);
    assert_eq!(base["status"], "ok", "{base}");
    // One loop: every pipe and every component carries the same flow.
    let m = num(&base, "B1", "mass_flow_lb_hr");
    for id in ["C1", "C2", "C3", "P1", "P2", "P3", "P4"] {
        assert!(close(num(&base, id, "mass_flow_lb_hr"), m, 1e-9), "{id}");
    }
    assert!(close(
        num(&base, "C2", "inlet_temp_f"),
        num(&base, "C1", "outlet_temp_f"),
        1e-9
    ));
    assert!(close(
        num(&base, "C3", "inlet_temp_f"),
        num(&base, "C2", "outlet_temp_f"),
        1e-9
    ));
    for mask in 0u32..16 {
        let r = post(addr, &swapped(&d, mask));
        assert_same_numbers(&base, &r, &d, mask, &format!("mask {mask:04b}"));
    }
}

/// B1 feeds J1; C1 (J1 to Ja) and C2 (J1 to Jb); C3 from Jb to J2; Ja to J2
/// via P6; cross pipe X between Ja and Jb. At Jb: X = C3 - C2 (mass).
fn cross(q1: f64, q2: f64, q3: f64) -> Value {
    doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", q1, 20.0),
            coil("C2", q2, 20.0),
            coil("C3", q3, 20.0),
        ],
        vec![
            junction("J1"),
            junction("J2"),
            junction("Ja"),
            junction("Jb"),
        ],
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
    )
}

#[test]
fn cross_connection_direction_follows_the_flows_and_any_drawing_agrees() {
    let (addr, _g) = start();
    // (q1, q2, q3, expected X direction when drawn Ja -> Jb)
    let cases = [
        (40000.0, 20000.0, 50000.0, "a_to_b"),
        (40000.0, 50000.0, 20000.0, "b_to_a"),
    ];
    for (q1, q2, q3, want) in cases {
        let d = cross(q1, q2, q3);
        let base = post(addr, &d);
        assert_eq!(base["status"], "ok", "{base}");
        assert_eq!(base["results"]["X"]["direction"], want, "{base}");
        let x = num(&base, "X", "mass_flow_lb_hr");
        let (m2, m3) = (
            num(&base, "C2", "mass_flow_lb_hr"),
            num(&base, "C3", "mass_flow_lb_hr"),
        );
        assert!(
            close(x, (m3 - m2).abs(), 1e-6),
            "X {x} vs |C3-C2| {}",
            (m3 - m2).abs()
        );
        assert_junction_balance(&d, &base);
        // Swap only X, swap everything, and a few mixed drawings.
        for mask in [0b1000000000u32, 0b1111111111, 0b0101010101, 0b1010101010] {
            let r = post(addr, &swapped(&d, mask));
            assert_same_numbers(&base, &r, &d, mask, &format!("{want} mask {mask:010b}"));
            assert_junction_balance(&swapped(&d, mask), &r);
        }
    }
}

#[test]
fn balanced_cross_connection_reports_zero_flow_on_x_only() {
    let (addr, _g) = start();
    let r = post(addr, &cross(40000.0, 30000.0, 30000.0));
    // C2 and C3 equal: X carries nothing. Documented: `zero_flow` on X only.
    assert_eq!(r["status"], "invalid", "{r}");
    assert_eq!(
        errors(&r),
        vec![("zero_flow".to_string(), Some("X".to_string()))],
        "{r}"
    );
    assert_eq!(r["results"], json!({}));
}

// ---------- documented per-object errors ----------

#[test]
fn engine_invalid_fixtures_report_the_documented_codes() {
    let (addr, _g) = start();
    type Want = Vec<(&'static str, Option<&'static str>)>;
    let cases: [(&str, Want); 6] = [
        ("open-end", vec![("pipe_open_end", Some("P2"))]),
        (
            "two-out-ports",
            vec![
                ("direction_conflict", Some("P1")),
                ("direction_conflict", Some("P2")),
            ],
        ),
        (
            "junction-only-receives",
            vec![
                ("node_no_inlet", Some("J2")),
                ("node_no_outlet", Some("J1")),
            ],
        ),
        ("junction-dead-end", vec![("junction_dead_end", Some("J2"))]),
        (
            "parallel-sources-header",
            vec![
                ("flow_undetermined", Some("P1")),
                ("flow_undetermined", Some("P2")),
                ("flow_undetermined", Some("P5")),
                ("flow_undetermined", Some("P6")),
            ],
        ),
        (
            "no-source",
            vec![
                ("no_source", Some("C1")),
                ("no_source", Some("C2")),
                ("no_source", Some("P1")),
                ("no_source", Some("P2")),
            ],
        ),
    ];
    for (name, want) in cases {
        let r = post(addr, &fixture(&format!("v2/engine-invalid/{name}.json")));
        assert_eq!(r["status"], "invalid", "{name}");
        assert_eq!(r["results"], json!({}), "{name}");
        let mut want: Vec<(String, Option<String>)> = want
            .into_iter()
            .map(|(c, o)| (c.to_string(), o.map(String::from)))
            .collect();
        want.sort();
        assert_eq!(errors(&r), want, "{name}: {r}");
    }
}

#[test]
fn errors_do_not_depend_on_how_the_pipes_are_drawn() {
    let (addr, _g) = start();
    for name in ["junction-dead-end", "no-source", "two-out-ports"] {
        let d = fixture(&format!("v2/engine-invalid/{name}.json"));
        let base = errors(&post(addr, &d));
        // Swapping a pipe that has no open end keeps the same error set
        // (for open-end, ends are named, so swapping keeps the open end).
        for mask in [0b1111111111u32, 0b0101010101] {
            let r = post(addr, &swapped(&d, mask));
            assert_eq!(errors(&r), base, "{name} mask {mask:b}");
        }
    }
}

#[test]
fn boiler_out_to_coil_out_through_a_junction_flags_both_pipes() {
    let (addr, _g) = start();
    let d = doc(
        vec![boiler("B1", 180.0), coil("C1", 40000.0, 20.0)],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.out"),
            pipe("P3", "C1.in", "B1.in"),
        ],
    );
    let r = post(addr, &d);
    assert_eq!(r["status"], "invalid", "{r}");
    let e = errors(&r);
    assert!(
        e.contains(&("direction_conflict".into(), Some("P1".into()))),
        "{r}"
    );
    assert!(
        e.contains(&("direction_conflict".into(), Some("P2".into()))),
        "{r}"
    );
    assert!(!e.iter().any(|(c, _)| c == "node_no_inlet"), "{r}");
}

#[test]
fn a_dead_end_stub_on_a_working_loop_is_a_junction_dead_end() {
    let (addr, _g) = start();
    let d = doc(
        vec![boiler("B1", 180.0), coil("C1", 40000.0, 20.0)],
        vec![junction("J1"), junction("Jstub")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.in"),
            pipe("P3", "C1.out", "B1.in"),
            pipe("Pstub", "J1", "Jstub"),
        ],
    );
    let r = post(addr, &d);
    assert_eq!(r["status"], "invalid", "{r}");
    assert_eq!(
        errors(&r),
        vec![("junction_dead_end".to_string(), Some("Jstub".to_string()))],
        "{r}"
    );
}

#[test]
fn reversed_source_stream_is_reverse_flow_not_a_crash() {
    let (addr, _g) = start();
    // The recirculating coil C2 wants more flow than the supply stream
    // minus C1 can give, so the boiler would carry a negative flow.
    let d = doc(
        vec![
            boiler("B1", 180.0),
            coil("C1", 20000.0, 20.0),
            coil("C2", 30000.0, 10.0),
        ],
        vec![junction("J1")],
        vec![
            pipe("P1", "B1.out", "J1"),
            pipe("P2", "J1", "C1.in"),
            pipe("P3", "C1.out", "B1.in"),
            pipe("P4", "C2.out", "J1"),
            pipe("P5", "C2.in", "J1"),
        ],
    );
    let r = post(addr, &d);
    // Whatever the engine decides, it must answer in the documented shape:
    // either solved with directions or invalid with per-object errors.
    assert!(r["status"] == "ok" || r["status"] == "invalid", "{r}");
    if r["status"] == "invalid" {
        assert!(!r["errors"].as_array().unwrap().is_empty());
        assert_eq!(r["results"], json!({}));
    } else {
        assert_junction_balance(&d, &r);
    }
}

/// The reviewer's order-dependence reproduction (PR #26): a recirculation coil
/// on a nearly balanced cross-connection. Permuting only the pipe order must
/// not change the answer; before the stage-4 fix the second order gave
/// `not_converged`.
#[test]
fn pipe_order_does_not_change_a_stage_four_solve() {
    let (addr, _g) = start();
    let mut pipes = std::collections::BTreeMap::new();
    for (id, a, b) in [
        ("P1", "B1.out", "Ja"),
        ("P2", "Ja", "C1.in"),
        ("P3", "C1.out", "Jr"),
        ("P4", "Ja", "C2.in"),
        ("P5", "C2.out", "Jb"),
        ("P6", "Jr", "B1.in"),
        ("P7", "Jb", "C3.in"),
        ("P8", "C3.out", "Jr"),
        ("X", "Ja", "Jb"),
        ("R1", "Jb", "CR.in"),
        ("R2", "CR.out", "Jb"),
    ] {
        pipes.insert(id, pipe(id, a, b));
    }
    let build = |order: &[&str]| {
        doc(
            vec![
                boiler("B1", 180.0),
                coil("C1", 60000.0, 20.0),
                coil("C2", 40000.0, 20.0),
                coil("C3", 39900.0, 20.0),
                coil("CR", 100.0, 0.0001),
            ],
            vec![junction("Ja"), junction("Jb"), junction("Jr")],
            order.iter().map(|id| pipes[id].clone()).collect(),
        )
    };
    let natural = post(
        addr,
        &build(&[
            "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "X", "R1", "R2",
        ]),
    );
    let permuted = post(
        addr,
        &build(&[
            "P7", "P6", "X", "P4", "P2", "P3", "R1", "P8", "R2", "P5", "P1",
        ]),
    );
    assert_eq!(natural["status"], "ok", "{natural}");
    assert_eq!(permuted["status"], "ok", "{permuted}");
    assert_eq!(natural["results"], permuted["results"]);
}
