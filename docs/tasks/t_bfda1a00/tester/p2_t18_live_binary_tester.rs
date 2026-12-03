//! Tester-added P2-T18 coverage through the real `fluid-api` binary: drawings
//! R, R0, H, H' (v1 and v2, both X orientations) and the source-stream
//! exception. Documents are built here independently of the engine's helpers.

use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};

struct Guard(Child);
impl Drop for Guard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Serialize start-up in this process and retry with a fresh port if the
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

fn num(r: &Value, id: &str, f: &str) -> f64 {
    r["results"][id][f]
        .as_f64()
        .unwrap_or_else(|| panic!("{id}.{f} in {r}"))
}

fn close(a: f64, b: f64, rel: f64) -> bool {
    (a - b).abs() <= rel * a.abs().max(b.abs()).max(1e-9)
}

fn end(spec: &str) -> Value {
    match spec.split_once('.') {
        Some((id, port)) => json!({"id": id, "port": port}),
        None => json!({"id": spec}),
    }
}
fn pipe(v: i64, id: &str, a: &str, b: &str) -> Value {
    if v == 1 {
        json!({"id": id, "from": end(a), "to": end(b)})
    } else {
        json!({"id": id, "a": end(a), "b": end(b), "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
    }
}
fn boiler(id: &str) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0}, "parameters": {"supply_temp_f": 180.0}})
}
fn coil(id: &str, load: f64, dt: f64) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": "heating"}})
}
fn doc(v: i64, comps: Vec<Value>, nodes: &[&str], pipes: Vec<Value>) -> Value {
    let nodes: Vec<Value> = nodes
        .iter()
        .map(|n| json!({"id": n, "position": {"x": 0, "y": 0}}))
        .collect();
    json!({"version": v, "components": comps, "nodes": nodes, "pipes": pipes})
}

/// Drawing R. `ja` names the junction at X's Ja end; `c3` is C3's (load, dt).
fn r(v: i64, c3: (f64, f64), ja: &str, x_forward: bool) -> Value {
    let x = if x_forward {
        pipe(v, "X", ja, "Jb")
    } else {
        pipe(v, "X", "Jb", ja)
    };
    doc(
        v,
        vec![
            boiler("B1"),
            coil("C1", 60000.0, 20.0),
            coil("C2", 40000.0, 20.0),
            coil("C3", c3.0, c3.1),
        ],
        &[ja, "Jb", "Jr"],
        vec![
            pipe(v, "P1", "B1.out", ja),
            pipe(v, "P2", ja, "C1.in"),
            pipe(v, "P3", "C1.out", "Jr"),
            pipe(v, "P4", ja, "C2.in"),
            pipe(v, "P5", "C2.out", "Jb"),
            pipe(v, "P6", "Jr", "B1.in"),
            pipe(v, "P7", "Jb", "C3.in"),
            pipe(v, "P8", "C3.out", "Jr"),
            x,
        ],
    )
}

/// Drawing H; `swap` exchanges the ids J1 and J2 (H').
fn hung(v: i64, swap: bool, x_forward: bool) -> Value {
    let (j1, j2) = if swap { ("J2", "J1") } else { ("J1", "J2") };
    let x = if x_forward {
        pipe(v, "X", j1, j2)
    } else {
        pipe(v, "X", j2, j1)
    };
    doc(
        v,
        vec![
            boiler("B1"),
            coil("C1", 60000.0, 20.0),
            coil("CA", 10000.0, 20.0),
            coil("CB", 10000.0, 20.0),
        ],
        &["J1", "J2"],
        vec![
            pipe(v, "S1", "B1.out", j2),
            pipe(v, "S2", j2, "C1.in"),
            pipe(v, "S3", "C1.out", "B1.in"),
            pipe(v, "L1", j1, "CA.in"),
            pipe(v, "L2", "CA.out", "CB.in"),
            pipe(v, "L3", "CB.out", j1),
            x,
        ],
    )
}

const X_FLOW: f64 = 4.640771319312989;

fn errors(r: &Value) -> Vec<(String, Option<String>)> {
    r["errors"]
        .as_array()
        .unwrap_or_else(|| panic!("no errors in {r}"))
        .iter()
        .map(|e| {
            (
                e["code"].as_str().unwrap().to_string(),
                e["object_id"].as_str().map(str::to_string),
            )
        })
        .collect()
}

fn assert_single_zero_flow_on_x(res: &Value, label: &str) {
    assert_eq!(res["status"], "invalid", "{label}: {res}");
    let e = errors(res);
    assert_eq!(e.len(), 1, "{label}: {res}");
    assert_eq!(e[0].0, "zero_flow", "{label}: {res}");
    assert_eq!(e[0].1.as_deref(), Some("X"), "{label}: {res}");
    assert!(
        res["results"].as_object().is_none_or(|m| m.is_empty()),
        "{label}: {res}"
    );
}

#[test]
fn ac1_r_solves_like_v1_whichever_way_x_is_drawn() {
    let (addr, _g) = start();
    let mut seen = Vec::new();
    for v in [2, 1] {
        for fwd in [true, false] {
            let label = format!("R v{v} fwd={fwd}");
            let res = post(addr, &r(v, (80000.0, 40.0), "Ja", fwd));
            assert_eq!(res["status"], "ok", "{label}: {res}");
            let x = num(&res, "X", "mass_flow_lb_hr");
            assert!(close(x, X_FLOW, 1e-7), "{label}: X={x}");
            assert!((x - 4.6408).abs() < 1e-3, "{label}: X={x}");
            if v == 2 {
                let want = if fwd { "a_to_b" } else { "b_to_a" };
                assert_eq!(res["results"]["X"]["direction"], want, "{label}");
            }
            seen.push((label, res));
        }
    }
    for (label, res) in &seen[1..] {
        for id in ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "X"] {
            let (a, b) = (
                num(&seen[0].1, id, "mass_flow_lb_hr"),
                num(res, id, "mass_flow_lb_hr"),
            );
            assert!(close(a, b, 1e-12), "{label} {id}: {a} vs {b}");
        }
    }
}

#[test]
fn ac2_r_with_renamed_junction_still_solves() {
    let (addr, _g) = start();
    let res = post(addr, &r(2, (80000.0, 40.0), "Jc", true));
    assert_eq!(res["status"], "ok", "{res}");
    assert!(
        close(num(&res, "X", "mass_flow_lb_hr"), X_FLOW, 1e-7),
        "{res}"
    );
    assert_eq!(res["results"]["X"]["direction"], "a_to_b", "{res}");
}

#[test]
fn ac3_r0_is_zero_flow_on_x_only() {
    let (addr, _g) = start();
    for v in [2, 1] {
        for fwd in [true, false] {
            let res = post(addr, &r(v, (40000.0, 20.0), "Ja", fwd));
            assert_single_zero_flow_on_x(&res, &format!("R0 v{v} fwd={fwd}"));
        }
    }
}

#[test]
fn ac4_hung_loop_h_and_h_prime_report_zero_flow_on_x() {
    let (addr, _g) = start();
    for v in [2, 1] {
        for swap in [false, true] {
            for fwd in [true, false] {
                let res = post(addr, &hung(v, swap, fwd));
                let label = format!("H v{v} swap={swap} fwd={fwd}");
                assert_single_zero_flow_on_x(&res, &label);
                let s = res.to_string();
                assert!(
                    !s.contains("no_source") && !s.contains("internal_error"),
                    "{label}: {s}"
                );
            }
        }
    }
}

#[test]
fn ac5_source_streams_keep_stage_3_zero_flow() {
    let (addr, _g) = start();
    for fwd in [true, false] {
        let mut d = r(2, (80000.0, 40.0), "Ja", true);
        d["pipes"].as_array_mut().unwrap().pop();
        d["components"].as_array_mut().unwrap().push(boiler("B2"));
        let (q1, q2) = if fwd {
            (("Ja", "B2.in"), ("B2.out", "Jb"))
        } else {
            (("Jb", "B2.in"), ("B2.out", "Ja"))
        };
        let ps = d["pipes"].as_array_mut().unwrap();
        ps.push(pipe(2, "Q1", q1.0, q1.1));
        ps.push(pipe(2, "Q2", q2.0, q2.1));
        let res = post(addr, &d);
        assert_eq!(res["status"], "invalid", "{res}");
        let e = errors(&res);
        assert!(
            !e.is_empty() && e.iter().all(|(c, _)| c == "zero_flow"),
            "{res}"
        );
        let mut ids: Vec<String> = e.into_iter().filter_map(|(_, i)| i).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids, vec!["Q1".to_string(), "Q2".to_string()], "{res}");
    }
}
