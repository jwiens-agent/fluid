//! Tester-added V2.1-T17 coverage: example R, R0 and RC-V20 through the real `fluid-api` binary.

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

fn post(addr: SocketAddr, body: &str) -> (u16, Value) {
    let req = format!(
        "POST /api/v1/calculate HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    let mut s = TcpStream::connect(addr).unwrap();
    s.write_all(req.as_bytes()).unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    let status: u16 = out[9..12].parse().unwrap();
    let body = out.split("\r\n\r\n").nth(1).unwrap_or("");
    (status, serde_json::from_str(body).unwrap_or(Value::Null))
}

fn fixture(rel: &str) -> String {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
        .join(rel);
    std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))
}

fn end(s: &str) -> Value {
    match s.split_once('.') {
        Some((i, p)) => json!({"id": i, "port": p}),
        None => json!({"id": s}),
    }
}

/// Example R in version `v` (1 or 2); `x` is X's (from, to) ends; `c3` is (load, dT).
fn example_r(v: i64, x: (&str, &str), c3: (f64, f64)) -> String {
    let pos = json!({"x": 0, "y": 0});
    let coil = |id: &str, l: f64, d: f64| {
        json!({"id": id, "type": "coil", "position": pos,
               "parameters": {"load_btu_hr": l, "dt_f": d, "mode": "heating"}})
    };
    let pipe = |id: &str, a: &str, b: &str| {
        if v == 1 {
            json!({"id": id, "from": end(a), "to": end(b)})
        } else {
            json!({"id": id, "a": end(a), "b": end(b),
                   "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
        }
    };
    json!({"version": v,
      "components": [
        {"id": "B1", "type": "boiler", "position": pos, "parameters": {"supply_temp_f": 180.0}},
        coil("C1", 60000.0, 20.0), coil("C2", 40000.0, 20.0), coil("C3", c3.0, c3.1)],
      "nodes": [{"id": "Ja", "position": pos}, {"id": "Jb", "position": pos}, {"id": "Jr", "position": pos}],
      "pipes": [pipe("P1","B1.out","Ja"), pipe("P2","Ja","C1.in"), pipe("P3","C1.out","Jr"),
        pipe("P4","Ja","C2.in"), pipe("P5","C2.out","Jb"), pipe("P6","Jb","C3.in"),
        pipe("P7","C3.out","Jr"), pipe("P8","Jr","B1.in"), pipe("X", x.0, x.1)]
    })
    .to_string()
}

fn x_result(body: &Value) -> Value {
    let r = &body["results"];
    if let Some(a) = r.as_array() {
        a.iter()
            .find(|e| e["id"] == "X")
            .cloned()
            .unwrap_or(Value::Null)
    } else {
        r["X"].clone()
    }
}

#[test]
fn example_r_v1_and_v2_both_drawings_solve_over_http() {
    let (addr, _g) = start();
    for v in [1, 2] {
        for (x, dir) in [(("Ja", "Jb"), "a_to_b"), (("Jb", "Ja"), "b_to_a")] {
            let (st, body) = post(addr, &example_r(v, x, (80000.0, 40.0)));
            eprintln!("R v{v} {x:?}: {st} X={}", x_result(&body));
            assert_eq!(st, 200);
            assert_eq!(body["status"], "ok", "v{v} {x:?}: {body}");
            let r = x_result(&body);
            assert_eq!(r["direction"], dir, "v{v} {x:?}: {r}");
            let f = r["mass_flow_lb_hr"].as_f64().unwrap();
            assert!((f - 4.640771319312989).abs() < 1e-9, "v{v} {x:?}: {f}");
        }
    }
}

#[test]
fn example_r0_is_zero_flow_on_x_only_over_http() {
    let (addr, _g) = start();
    for v in [1, 2] {
        let (_, body) = post(addr, &example_r(v, ("Ja", "Jb"), (40000.0, 20.0)));
        eprintln!("R0 v{v}: {body}");
        assert_eq!(body["status"], "invalid", "{body}");
        let errs = body["errors"].as_array().expect("errors");
        assert_eq!(errs.len(), 1, "{body}");
        assert_eq!(errs[0]["code"], "zero_flow");
        assert_eq!(errs[0]["object_id"], "X");
    }
}

#[test]
fn rc_v20_over_http_is_not_refused_by_orientation() {
    let (addr, _g) = start();
    let (_, body) = post(addr, &fixture("v3/valid/rc-v20-equal-room-loads.json"));
    eprintln!("RC-V20: {body}");
    // Not refused by orientation, and since V2.1-T7 it calculates (it ended
    // in the 59.4 interim error before): `ok` with the one warning on R3.
    assert_eq!(body["status"], "ok", "{body}");
    let warnings = body["warnings"].as_array().expect("warnings");
    assert_eq!(warnings.len(), 1, "{body}");
    assert_eq!(warnings[0]["code"], "room_setpoint_missed");
    assert_eq!(warnings[0]["object_id"], "R3");
}
