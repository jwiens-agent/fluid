//! Tester-added P2-T2 coverage: v1 and v2 requests through the real `fluid-api` binary.

use serde_json::Value;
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

fn http(addr: SocketAddr, req: String) -> (u16, Value) {
    let mut s = TcpStream::connect(addr).unwrap();
    s.write_all(req.as_bytes()).unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    let status: u16 = out[9..12].parse().unwrap();
    let body = out.split("\r\n\r\n").nth(1).unwrap_or("");
    (status, serde_json::from_str(body).unwrap_or(Value::Null))
}

fn post(addr: SocketAddr, body: &str) -> (u16, Value) {
    http(
        addr,
        format!(
            "POST /api/v1/calculate HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        ),
    )
}

fn fixture(rel: &str) -> String {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
        .join(rel);
    std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))
}

fn json_files(dir: &str) -> Vec<String> {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
        .join(dir);
    let mut v: Vec<String> = std::fs::read_dir(p)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| n.ends_with(".json"))
        .collect();
    v.sort();
    v
}

fn b1_mass_flow(r: &Value) -> f64 {
    r["results"]["B1"]["mass_flow_lb_hr"]
        .as_f64()
        .expect("B1 result")
}

fn assert_ac5_ok(r: &Value) {
    assert_eq!(r["version"], 2, "{r}");
    assert_eq!(r["status"], "ok", "{r}");
    let m = b1_mass_flow(r);
    assert!((m - 8151.102).abs() / 8151.102 < 0.005, "B1 {m}");
    let mut pipes = 0;
    for v in r["results"].as_object().unwrap().values() {
        if v["kind"] == "pipe" {
            pipes += 1;
            assert_eq!(v["direction"], "a_to_b", "{v}");
        }
    }
    assert!(pipes > 0, "no pipe results: {r}");
}

#[test]
fn health_reports_schema_version_2() {
    let (addr, _g) = start();
    let (st, b) = http(
        addr,
        "GET /api/v1/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".into(),
    );
    assert_eq!(st, 200);
    assert_eq!(b["status"], "ok");
    assert_eq!(b["engine_version"], "0.1.0");
    assert_eq!(b["schema_version"], 4);
}

#[test]
fn v1_and_v2_ac5_give_same_numbers_with_result_version_2() {
    let (addr, _g) = start();
    let (s1, r1) = post(addr, &fixture("valid/ac5-parallel-coils.json"));
    let (s2, r2) = post(addr, &fixture("v2/valid/ac5-parallel-coils.json"));
    let (s3, r3) = post(addr, &fixture("v2/valid/ac5-bent.json"));
    assert_eq!((s1, s2, s3), (200, 200, 200));
    assert_ac5_ok(&r1);
    assert_ac5_ok(&r2);
    assert_ac5_ok(&r3);
    assert_eq!(r1["results"], r2["results"]);
    assert_eq!(r2["results"], r3["results"]);
}

#[test]
fn every_v1_and_valid_v2_fixture_calculates_ok_except_backwards() {
    let (addr, _g) = start();
    for n in json_files("valid") {
        let (st, r) = post(addr, &fixture(&format!("valid/{n}")));
        assert_eq!((st, r["status"].as_str()), (200, Some("ok")), "v1 {n}: {r}");
        assert_eq!(r["version"], 2);
    }
    for n in json_files("v2/valid") {
        let (st, r) = post(addr, &fixture(&format!("v2/valid/{n}")));
        assert_eq!(st, 200, "{n}");
        if n == "ac5-backwards.json" {
            // Solved since P2-T3: every pipe runs b to a.
            assert_eq!(r["status"], "ok", "{n}: {r}");
            for p in ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"] {
                assert_eq!(r["results"][p]["direction"], "b_to_a", "{p}: {r}");
            }
        } else {
            assert_eq!(r["status"], "ok", "v2 {n}: {r}");
        }
    }
}

#[test]
fn open_end_gives_single_pipe_open_end_error() {
    let (addr, _g) = start();
    let (st, r) = post(addr, &fixture("v2/engine-invalid/open-end.json"));
    assert_eq!(st, 200);
    assert_eq!(r["status"], "invalid");
    assert_eq!(r["results"], serde_json::json!({}));
    let e = r["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1, "{r}");
    assert_eq!(e[0]["code"], "pipe_open_end");
    assert_eq!(e[0]["object_id"], "P2");
    assert_eq!(e[0]["field"], "b");
    assert_eq!(
        e[0]["message"],
        "Pipe P2 has an open end; connect it to a connector, a junction or another pipe, or delete it."
    );
}

#[test]
fn other_engine_invalid_fixtures_are_invalid_with_empty_results() {
    let (addr, _g) = start();
    for n in json_files("v2/engine-invalid") {
        let (st, r) = post(addr, &fixture(&format!("v2/engine-invalid/{n}")));
        assert_eq!(st, 200, "{n}");
        assert_eq!(r["status"], "invalid", "{n}: {r}");
        assert_eq!(r["results"], serde_json::json!({}), "{n}");
        assert!(!r["errors"].as_array().unwrap().is_empty(), "{n}");
    }
}

#[test]
fn structural_v2_failures_are_422_schema_violation_with_path() {
    let (addr, _g) = start();
    let cases = [
        ("fractional-position", "components[0]"),
        ("null-end", "pipes[1].b"),
        ("v1-from-field", ""),
        ("unknown-field", ""),
        ("color-on-junction", ""),
        ("bad-version-string", ""),
    ];
    for (n, path) in cases {
        let (st, r) = post(addr, &fixture(&format!("v2/invalid/{n}.json")));
        assert_eq!(st, 422, "{n}: {r}");
        let e = r["errors"].as_array().unwrap();
        assert_eq!(e.len(), 1, "{n}: {r}");
        assert_eq!(e[0]["code"], "schema_violation", "{n}");
        assert!(e[0]["object_id"].is_null(), "{n}");
        let m = e[0]["message"].as_str().unwrap();
        assert!(m.contains('`'), "{n}: {m}");
        assert!(m.contains(path), "{n}: {m}");
    }
}

#[test]
fn ui_only_defects_do_not_fail_the_engine() {
    let (addr, _g) = start();
    for n in ["route-one-point", "bad-color"] {
        let (st, r) = post(addr, &fixture(&format!("v2/invalid/{n}.json")));
        assert_eq!(st, 200, "{n}: {r}");
    }
}

#[test]
fn version_dispatch_unsupported_and_v1_doc_relabelled_as_v2() {
    let (addr, _g) = start();
    let v2 = fixture("v2/valid/single-loop.json");
    let v3 = v2.replacen("\"version\": 2", "\"version\": 5", 1);
    assert_ne!(v2, v3);
    let (st, r) = post(addr, &v3);
    assert_eq!(st, 200);
    assert_eq!(r["status"], "invalid");
    assert_eq!(r["errors"][0]["code"], "unsupported_version");
    assert!(
        r["errors"][0]["message"]
            .as_str()
            .unwrap()
            .contains("versions 1, 2, 3 and 4")
    );

    let v1 = fixture("valid/ac5-parallel-coils.json");
    let relabelled = v1.replacen("\"version\": 1", "\"version\": 2", 1);
    assert_ne!(v1, relabelled);
    let (st, r) = post(addr, &relabelled);
    assert_eq!(st, 422, "{r}");
    assert_eq!(r["errors"][0]["code"], "schema_violation");
}
