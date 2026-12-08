//! Tester-added V2.1-T7 coverage: AC7 and AC8 through the real `fluid-api` binary,
//! compared with the hand values of the plan (docs/PLAN.md 62.4) and the handoff.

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

fn v3(name: &str) -> String {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/v3")
        .join(name);
    std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))
}

fn near(a: &Value, want: f64, rel: f64, what: &str) {
    let a = a
        .as_f64()
        .unwrap_or_else(|| panic!("{what}: not a number: {a}"));
    assert!(
        (a - want).abs() <= rel * want.abs().max(1.0),
        "{what}: got {a}, want {want}"
    );
}

fn run(name: &str) -> Value {
    let (addr, _g) = start();
    let (code, v) = post(addr, &v3(name));
    assert_eq!(code, 200, "{name}");
    v
}

fn codes(v: &Value, key: &str) -> Vec<(String, String)> {
    v[key]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            (
                e["code"].as_str().unwrap().to_string(),
                e["object_id"].as_str().unwrap_or("").to_string(),
            )
        })
        .collect()
}

#[test]
fn ac7_rc_s_matches_the_reference_values() {
    let v = run("valid/rc-s.json");
    assert_eq!(v["status"], "ok");
    assert_eq!(v["version"], 3);
    assert!(v["errors"].as_array().unwrap().is_empty());
    assert!(v["warnings"].as_array().unwrap().is_empty());
    let r = &v["results"];
    near(&r["C1"]["mass_flow_lb_hr"], 3334.001759, 1e-6, "C1 flow");
    near(&r["C1"]["gpm"], 6.658111723, 1e-6, "C1 gpm");
    near(&r["C1"]["outlet_temp_f"], 54.77612021, 1e-6, "C1 out");
    near(&r["C1"]["load_btu_hr"], 36000.0, 1e-6, "C1 load");
    near(
        &r["C1"]["air_side"]["effectiveness"],
        0.6319702602,
        1e-6,
        "C1 eff",
    );
    near(
        &r["C1"]["air_side"]["ua_btu_hr_f"],
        2450.603788,
        1e-6,
        "C1 ua",
    );
    near(
        &r["C1"]["air_side"]["leaving_air_temp_f"],
        55.0,
        1e-9,
        "C1 leaving",
    );
    near(&r["C2"]["mass_flow_lb_hr"], 1895.448777, 1e-6, "C2 flow");
    near(&r["C2"]["air_side"]["effectiveness"], 0.6, 1e-6, "C2 eff");
    near(
        &r["C2"]["air_side"]["air_mass_flow_lb_hr"],
        4624.254473,
        1e-6,
        "C2 air",
    );
    near(&r["CH1"]["mass_flow_lb_hr"], 5229.450536, 1e-6, "CH1 flow");
    near(&r["CH1"]["inlet_temp_f"], 54.6869554, 1e-6, "CH1 in");
    near(&r["CH1"]["load_btu_hr"], 56000.0, 1e-6, "CH1 load");
    near(&r["R1"]["mass_flow_lb_hr"], 4994.194831, 1e-6, "R1");
    near(&r["R2"]["mass_flow_lb_hr"], 2937.761665, 1e-6, "R2");
    near(&r["R3"]["mass_flow_lb_hr"], 4624.254473, 1e-6, "R3");
    for (id, sp) in [("R1", 75.0), ("R2", 72.0), ("R3", 74.0)] {
        near(&r[id]["return_temp_f"], sp, 1e-9, id);
    }
    let l = |id: &str| r[id]["load_btu_hr"].as_f64().unwrap();
    assert!((l("CH1") - l("C1") - l("C2")).abs() < 1e-6);
    let c1 = &r["C1"];
    let dt = (c1["inlet_temp_f"].as_f64().unwrap() - c1["outlet_temp_f"].as_f64().unwrap()).abs();
    near(&c1["air_side"]["water_dt_f"], dt, 1e-9, "water_dt");
}

#[test]
fn ac7_rc_k_error_and_solve() {
    let v = run("engine-invalid/rc-k-capacity-exceeded.json");
    assert_eq!(v["status"], "invalid");
    assert_eq!(v["results"], json!({}));
    let e = v["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0]["code"], "coil_capacity_exceeded");
    assert_eq!(e[0]["object_id"], "C1");
    assert_eq!(e[0]["field"], "parameters.leaving_air_temp_f");
    assert_eq!(
        e[0]["message"],
        "Coil C1: even at its maximum water flow of 20.00 GPM (2 \u{d7} nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint."
    );
    let v = run("valid/rc-k-110.json");
    assert_eq!(v["status"], "ok");
    let c = &v["results"]["C1"];
    near(&c["mass_flow_lb_hr"], 7218.052805, 1e-6, "flow");
    near(
        &c["mass_flow_lb_hr"],
        4859.599123 * 1.485318567,
        1e-6,
        "ratio",
    );
    near(&c["gpm"], 14.80061423, 1e-6, "gpm");
    near(&c["air_side"]["effectiveness"], 0.4285714286, 1e-6, "eff");
    near(&c["air_side"]["ua_btu_hr_f"], 1284.445959, 1e-6, "ua");
    near(&c["outlet_temp_f"], 156.7089011, 1e-6, "out");
}

#[test]
fn ac7_rc_k_max() {
    let v = run("engine-invalid/rc-k-max-14-5.json");
    assert_eq!(v["status"], "invalid");
    let e = v["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0]["code"], "coil_capacity_exceeded");
    assert_eq!(e[0]["object_id"], "C1");
    assert!(e[0]["message"].as_str().unwrap().starts_with(
        "Coil C1: even at its maximum water flow of 14.50 GPM (set on the coil) it can only heat the air to 109.7 F, short of its 110.0 F leaving air temperature."
    ));
    let v = run("valid/rc-k-max-15.json");
    assert_eq!(v["status"], "ok");
    near(
        &v["results"]["C1"]["mass_flow_lb_hr"],
        7218.052805,
        1e-6,
        "flow",
    );
    let v = run("engine-invalid/rc-k-max-9-99.json");
    let e = v["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0]["code"], "invalid_parameter");
    assert_eq!(e[0]["field"], "parameters.max_water_gpm");
}

#[test]
fn ac4_other_errors() {
    let v = run("engine-invalid/coil-water-temp-unusable.json");
    let e = v["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0]["code"], "coil_water_temp_unusable");
    assert_eq!(e[0]["object_id"], "C1");
    assert_eq!(e[0]["related_ids"], json!(["CH1"]));
    assert_eq!(
        e[0]["message"],
        "Coil C1: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature."
    );
    let v = run("engine-invalid/airside-coils-in-series.json");
    assert_eq!(v["status"], "invalid");
    let e = v["errors"].as_array().unwrap();
    assert_eq!(e.len(), 2);
    for (i, (me, other)) in [("C1", "C2"), ("C2", "C1")].iter().enumerate() {
        assert_eq!(e[i]["code"], "airside_coils_in_series");
        assert_eq!(e[i]["object_id"], *me);
        assert_eq!(e[i]["related_ids"], json!([other]));
        assert_eq!(
            e[i]["message"],
            format!(
                "Coil {me}: it is in series with Air side coil {other} on the water side. Air side coils in series are not supported yet; put them in parallel."
            )
        );
    }
}

#[test]
fn ac8_rooms_in_series_end_to_end() {
    let v = run("valid/rc-v1-series-pair.json");
    assert_eq!(v["status"], "ok");
    let r = &v["results"];
    near(&r["R1"]["mass_flow_lb_hr"], 5875.523331, 1e-6, "R1");
    near(&r["R2"]["mass_flow_lb_hr"], 5875.523331, 1e-6, "R2");
    near(&r["R2"]["cfm"], 1312.594514, 1e-6, "R2 cfm");
    near(&r["C1"]["load_btu_hr"], 28000.0, 1e-6, "C1 load");

    let v = run("valid/rc-v4-setpoint-miss.json");
    assert_eq!(v["status"], "ok");
    assert_eq!(
        codes(&v, "warnings"),
        vec![("room_setpoint_missed".to_string(), "R2".to_string())]
    );
    assert!(
        v["warnings"][0]["message"]
            .as_str()
            .unwrap()
            .contains("it reaches 76.3 F, not its 75.0 F setpoint")
    );
    near(&v["results"]["C1"]["load_btu_hr"], 30100.0, 1e-6, "C1 load");

    let v = run("valid/rc-v9-series-transfer.json");
    assert_eq!(v["status"], "ok");
    near(
        &v["results"]["R2"]["return_temp_f"],
        74.83333333,
        1e-6,
        "R2 return",
    );

    let v = run("engine-invalid/rc-v12-all-transfer-ring.json");
    assert_eq!(v["status"], "invalid");
    assert_eq!(
        codes(&v, "errors"),
        vec![
            ("flow_undetermined".to_string(), "R1".to_string()),
            ("flow_undetermined".to_string(), "R2".to_string())
        ]
    );
}

// ---------------------------------------------------------------------------
// Fix round 1 (architect ruling on PR #89), through the real binary
// ---------------------------------------------------------------------------

fn pipe_json(id: &str, a: &str, ap: &str, b: &str, bp: &str) -> Value {
    json!({
        "id": id,
        "a": { "id": a, "port": ap },
        "b": { "id": b, "port": bp },
        "route": [{ "x": 0, "y": 0 }, { "x": 2, "y": 0 }]
    })
}

fn live(v: &Value) -> Value {
    let (addr, _g) = start();
    let (code, r) = post(addr, &v.to_string());
    assert_eq!(code, 200);
    r
}

fn shared(c0_first: bool, load: f64, max_gpm: Option<f64>) -> Value {
    let mut v: Value = serde_json::from_str(&v3("valid/rc-k-110.json")).unwrap();
    v["components"].as_array_mut().unwrap().push(json!({
        "id": "C0", "type": "coil", "position": { "x": 30, "y": 20 },
        "airside": { "position": { "x": 30, "y": 20 } },
        "parameters": { "coil_type": "direct_load", "load_btu_hr": load,
                        "dt_f": 0.01, "mode": "heating" }
    }));
    if let Some(g) = max_gpm {
        v["components"][1]["parameters"]["max_water_gpm"] = json!(g);
    }
    v["pipes"] = if c0_first {
        json!([
            pipe_json("P1", "B1", "out", "C0", "in"),
            pipe_json("P2", "C0", "out", "C1", "in"),
            pipe_json("P3", "C1", "out", "B1", "in")
        ])
    } else {
        json!([
            pipe_json("P1", "B1", "out", "C1", "in"),
            pipe_json("P2", "C1", "out", "C0", "in"),
            pipe_json("P3", "C0", "out", "B1", "in")
        ])
    };
    v
}

#[test]
fn r1_shared_stream_never_exceeds_the_cap() {
    // 72.4: inside 0.5 % of C1's own flow; 72.6136...: the reviewer's value.
    for load in [72.4, 72.61361121605006] {
        for first in [true, false] {
            let r = live(&shared(first, load, Some(14.86)));
            if r["status"] == "ok" {
                let c1 = &r["results"]["C1"];
                assert!(
                    c1["gpm"].as_f64().unwrap() <= 14.86,
                    "{load} {first}: {} GPM",
                    c1["gpm"]
                );
                near(&c1["load_btu_hr"], 96000.0, 1e-9, "C1 load");
                near(&c1["mass_flow_lb_hr"], 7218.052805, 2e-3, "C1 flow");
                near(
                    &r["results"]["C0"]["mass_flow_lb_hr"],
                    c1["mass_flow_lb_hr"].as_f64().unwrap(),
                    1e-12,
                    "C0 follows C1",
                );
            } else {
                assert_eq!(r["status"], "invalid", "{load} {first}: {r}");
                assert!(load != 72.4, "72.4 must solve: {r}");
                let e = r["errors"].as_array().unwrap();
                assert_eq!(e.len(), 1);
                assert_eq!(e[0]["code"], "flow_conflict");
                assert_eq!(e[0]["object_id"], "C0");
                assert_eq!(e[0]["related_ids"], json!(["C1"]));
            }
        }
    }
    // 72.4 must be ok in both orders (checked explicitly).
    for first in [true, false] {
        assert_eq!(live(&shared(first, 72.4, Some(14.86)))["status"], "ok");
    }
}

#[test]
fn r1_beyond_tolerance_is_flow_conflict_on_the_direct_coil() {
    for first in [true, false] {
        for max in [None, Some(14.86)] {
            let r = live(&shared(first, 73.5, max));
            assert_eq!(r["status"], "invalid", "{first} {max:?}: {r}");
            let e = r["errors"].as_array().unwrap();
            assert_eq!(e.len(), 1, "{e:?}");
            assert_eq!(e[0]["code"], "flow_conflict");
            assert_eq!(e[0]["object_id"], "C0");
            assert_eq!(e[0]["related_ids"], json!(["C1"]));
        }
    }
}

#[test]
fn r1_saturated_coil_gives_its_own_error() {
    let mut v: Value =
        serde_json::from_str(&v3("engine-invalid/rc-k-capacity-exceeded.json")).unwrap();
    let p = &mut v["components"][1]["parameters"]["nominal"];
    p["water_gpm"] = json!(0.5);
    p["capacity_btu_hr"] = json!(15000);
    let r = live(&v);
    assert_eq!(r["status"], "invalid");
    let e = r["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1, "{e:?}");
    assert_eq!(e[0]["code"], "coil_capacity_exceeded");
    assert_eq!(e[0]["object_id"], "C1");
    assert_eq!(e[0]["field"], "parameters.leaving_air_temp_f");
    assert!(
        e[0]["message"]
            .as_str()
            .unwrap()
            .contains("1.00 GPM (2 × nominal)")
    );

    for t in [58, 200, 249] {
        let mut v: Value =
            serde_json::from_str(&v3("engine-invalid/coil-water-temp-unusable.json")).unwrap();
        v["components"][0]["parameters"]["supply_temp_f"] = json!(t);
        let r = live(&v);
        let e = r["errors"].as_array().unwrap();
        assert_eq!(e.len(), 1, "{t}: {e:?}");
        assert_eq!(e[0]["code"], "coil_water_temp_unusable", "{t}");
        assert_eq!(e[0]["object_id"], "C1");
        assert_eq!(e[0]["related_ids"], json!(["CH1"]));
    }
}

#[test]
fn r1_genuine_range_error_is_kept() {
    let mut v = shared(true, 7218.0 * 150.0, None);
    v["components"][2]["parameters"]["dt_f"] = json!(150);
    let r = live(&v);
    let codes: Vec<&str> = r["errors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["code"].as_str().unwrap())
        .collect();
    assert!(codes.contains(&"temperature_out_of_range"), "{codes:?}");
    assert!(!codes.contains(&"coil_capacity_exceeded"), "{codes:?}");
    assert!(!codes.contains(&"coil_water_temp_unusable"), "{codes:?}");
}

#[test]
fn r1_one_point_duct_route_and_rating_preflight() {
    let (addr, _g) = start();
    let (_, r) = post(addr, &v3("invalid/duct-route-one-point.json"));
    assert_eq!(r["status"], "ok", "{r}");

    let mut v: Value = serde_json::from_str(&v3("valid/rc-k-110.json")).unwrap();
    v["components"][1]["parameters"]["configuration"] = json!("parallel_flow");
    v["components"][1]["parameters"]["nominal"]["capacity_btu_hr"] = json!(200000);
    let (_, alone) = post(addr, &v.to_string());
    assert_eq!(alone["errors"].as_array().unwrap().len(), 1, "{alone}");
    v["ducts"] = json!([]);
    let (_, both) = post(addr, &v.to_string());
    let e = both["errors"].as_array().unwrap();
    assert!(
        e.iter().any(|x| x["code"] == "invalid_parameter"
            && x["field"] == "parameters.nominal.capacity_btu_hr"),
        "{e:?}"
    );
    assert!(e.iter().any(|x| x["code"] != "invalid_parameter"), "{e:?}");
}

// ---------------------------------------------------------------------------
// Fix round 2 (architect ruling on PR #89), through the real binary
// ---------------------------------------------------------------------------

fn only_error(r: &Value) -> Value {
    let e = r["errors"].as_array().unwrap();
    assert_eq!(e.len(), 1, "{e:?}");
    e[0].clone()
}

fn rc_b_in_rc_k() -> Value {
    let mut v: Value = serde_json::from_str(&v3("valid/rc-k-110.json")).unwrap();
    v["components"][1]["parameters"]["configuration"] = json!("parallel_flow");
    v["components"][1]["parameters"]["nominal"]["capacity_btu_hr"] = json!(200000);
    v
}

#[test]
fn r2_bad_rating_is_never_masked_by_an_air_error() {
    let (addr, _g) = start();
    // 1(a): RC-B alone, then with R1 setpoint 109.95 F: the same single error.
    let (_, alone) = post(addr, &rc_b_in_rc_k().to_string());
    let a = only_error(&alone);
    assert_eq!(a["code"], "invalid_parameter");
    assert_eq!(a["object_id"], "C1");
    assert_eq!(a["field"], "parameters.nominal.capacity_btu_hr");

    let mut v = rc_b_in_rc_k();
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(109.95);
    let (_, masked) = post(addr, &v.to_string());
    let b = only_error(&masked);
    assert_eq!(b["code"], "invalid_parameter");
    assert_eq!(b["object_id"], "C1");
    assert_eq!(b["field"], "parameters.nominal.capacity_btu_hr");
    assert_eq!(b["message"], a["message"]);

    // 1(b): control, valid rating: the air error is still reported.
    let mut v: Value = serde_json::from_str(&v3("valid/rc-k-110.json")).unwrap();
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(109.95);
    let (_, ctl) = post(addr, &v.to_string());
    let c = only_error(&ctl);
    assert_eq!(c["code"], "room_dt_too_small");
    assert_eq!(c["object_id"], "R1");

    // Rating + no ducts: still the rating error, plus a structural one.
    let mut v = rc_b_in_rc_k();
    v["ducts"] = json!([]);
    let (_, both) = post(addr, &v.to_string());
    let e = both["errors"].as_array().unwrap();
    assert!(
        e.iter().any(|x| x["code"] == "invalid_parameter"
            && x["field"] == "parameters.nominal.capacity_btu_hr"),
        "{e:?}"
    );
    assert!(e.iter().any(|x| x["code"] != "invalid_parameter"), "{e:?}");
}

#[test]
fn r2_first_saturation_in_a_pass_gives_no_range_error() {
    // 2(a), 2(b): B1 249 F, C1 nominal 175,000, heating Direct load C0 (dT 140)
    // before C1.
    for load in [99562.24, 100000.0] {
        let mut v = shared(true, load, None);
        v["components"][0]["parameters"]["supply_temp_f"] = json!(249);
        v["components"][1]["parameters"]["nominal"]["capacity_btu_hr"] = json!(175000);
        v["components"][2]["parameters"]["dt_f"] = json!(140);
        let r = live(&v);
        let e = only_error(&r);
        assert_eq!(e["code"], "flow_conflict", "{load}: {r}");
        assert_eq!(e["object_id"], "C0", "{load}");
        assert_eq!(e["related_ids"], json!(["C1"]), "{load}");
    }
}

#[test]
fn r2_c_results_stay_as_they_were() {
    // 2(c): 0.5 GPM / 15,000 -> one coil_capacity_exceeded; CH1 58/200/249 ->
    // coil_water_temp_unusable; Direct load 170 -> 20 F is a genuine range error.
    let mut v: Value =
        serde_json::from_str(&v3("engine-invalid/rc-k-capacity-exceeded.json")).unwrap();
    v["components"][1]["parameters"]["nominal"]["water_gpm"] = json!(0.5);
    v["components"][1]["parameters"]["nominal"]["capacity_btu_hr"] = json!(15000);
    let e = only_error(&live(&v));
    assert_eq!(e["code"], "coil_capacity_exceeded");
    assert!(
        e["message"]
            .as_str()
            .unwrap()
            .contains("1.00 GPM (2 × nominal)")
    );

    for t in [58, 200, 249] {
        let mut v: Value =
            serde_json::from_str(&v3("engine-invalid/coil-water-temp-unusable.json")).unwrap();
        v["components"][0]["parameters"]["supply_temp_f"] = json!(t);
        let e = only_error(&live(&v));
        assert_eq!(e["code"], "coil_water_temp_unusable", "{t}");
        assert_eq!(e["object_id"], "C1");
    }

    let mut v = shared(true, 7218.0 * 150.0, None);
    v["components"][2]["parameters"]["dt_f"] = json!(150);
    let r = live(&v);
    let codes: Vec<&str> = r["errors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["code"].as_str().unwrap())
        .collect();
    assert!(codes.contains(&"temperature_out_of_range"), "{codes:?}");

    // Every ok case unchanged: the shipped valid RC-K examples still solve.
    for name in ["valid/rc-k-110.json", "valid/rc-k-max-15.json"] {
        let (addr, _g) = start();
        let (_, r) = post(addr, &v3(name));
        assert_eq!(r["status"], "ok", "{name}: {r}");
    }
}
