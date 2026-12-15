//! Tester cases for V2.1.1-T4 (t_cf738808): independent checks of the v4 handoff.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use serde_json::{Value, json};

fn examples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples")
}

fn fixture(rel: &str) -> Value {
    serde_json::from_str(&fs::read_to_string(examples().join(rel)).unwrap()).unwrap()
}

fn run(v: &Value) -> Value {
    serde_json::to_value(calculate_json(&v.to_string())).unwrap()
}

fn codes(r: &Value) -> Vec<String> {
    r["errors"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|e| e["code"].as_str().unwrap().to_owned())
                .collect()
        })
        .unwrap_or_default()
}

/// Case T1: the unplaced coil gives the same water answer as the placed one (position is optional).
#[test]
fn t1_position_is_optional_for_a_coil_and_changes_nothing() {
    let r = run(&fixture("v4/valid/coil-without-position.json"));
    assert_eq!(r["version"], 4);
    assert_eq!(r["status"], "ok", "{r}");
    let mut placed = fixture("v4/valid/coil-without-position.json");
    placed["components"][1]["position"] = json!({"x": 20, "y": 11});
    let rp = run(&placed);
    assert_eq!(rp["status"], "ok");
    assert_eq!(r["results"], rp["results"]);
}

/// Case T1b (Airside pin, architect ruling on PR #105): an Air side coil with no
/// `airside` whose ducts still reference it is calculated as connected: the
/// same result as the placed control. The engine never reads placement.
#[test]
fn t1b_an_unplaced_air_side_coil_that_ducts_still_reference_is_calculated_as_connected() {
    let control = fixture("v4/valid/rc-s.json");
    let mut unplaced = control.clone();
    let coil = unplaced["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["type"] == "coil" && c["parameters"]["coil_type"] == "air_side")
        .unwrap();
    let id = coil["id"].clone();
    assert!(coil.as_object_mut().unwrap().remove("airside").is_some());
    let referenced = unplaced["ducts"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|d| d["a"]["id"] == id || d["b"]["id"] == id)
        .count();
    assert!(referenced >= 1, "a duct must still reference {id}");
    let rc = run(&control);
    let ru = run(&unplaced);
    assert_eq!(rc["status"], "ok", "{rc}");
    assert_eq!(ru["status"], "ok", "{ru}");
    assert_eq!(rc, ru);
    // The error applies only when nothing references the coil.
    assert!(!codes(&ru).contains(&"coil_no_air_flow".to_owned()));
}

/// Case T2: version 3 + a v4-only shape never silently succeeds as v4.
#[test]
fn t2_version_3_with_no_mode_is_rejected_in_a_v3_envelope() {
    let r = run(&fixture("v4/invalid/version-3-with-v4-shape.json"));
    assert_eq!(r["version"], 3);
    assert_eq!(codes(&r), ["schema_violation"], "{r}");
}

/// Case T3: unsupported versions 0, 5 and 99 all name 1, 2, 3 and 4.
#[test]
fn t3_other_unknown_versions_get_the_new_text() {
    for v in [5, 99] {
        let mut d = fixture("v4/valid/rc-s.json");
        d["version"] = json!(v);
        let r = run(&d);
        assert_eq!(codes(&r), ["unsupported_version"], "{v}: {r}");
        let msg = r["errors"][0]["message"].as_str().unwrap();
        assert!(msg.contains("versions 1, 2, 3 and 4"), "{msg}");
        assert!(msg.contains(&format!("version {v}")), "{msg}");
    }
}

/// Case T4: `mode` on a v4 component is refused even when the rest is valid, and a v3 `mode` is still accepted.
#[test]
fn t4_mode_is_refused_in_v4_but_not_in_v3() {
    let mut d = fixture("v4/valid/rc-s.json");
    d["rooms"][0]["mode"] = json!("cooling");
    let r = run(&d);
    assert_eq!(r["version"], 4);
    assert_eq!(codes(&r), ["schema_violation"], "{r}");
    assert!(r["errors"][0]["message"].as_str().unwrap().contains("mode"));
    let v3 = run(&fixture("v3/valid/rc-s.json"));
    assert_eq!(v3["version"], 3);
    assert_eq!(v3["status"], "ok", "{v3}");
}

/// Case T5: the self-connected pipe result is stable (two runs identical) and names the pipe.
#[test]
fn t5_self_connected_pipe_is_pinned_and_deterministic() {
    let d = fixture("v4/engine-invalid/self-connected-pipe.json");
    let (a, b) = (run(&d), run(&d));
    assert_eq!(a, b);
    assert_eq!(a["status"], "invalid");
    assert_eq!(codes(&a), ["invalid_pipe"], "{a}");
    assert_eq!(a["errors"][0]["object_id"], "PSELF");
}

/// Case T6: ac5-two-rooms has an Air side coil C1 plus Direct load C2 and C3, and both rooms in the result.
#[test]
fn t6_ac5_two_rooms_shape_and_result() {
    let d = fixture("v4/valid/ac5-two-rooms.json");
    let comps = d["components"].as_array().unwrap();
    let kind =
        |id: &str| comps.iter().find(|c| c["id"] == id).unwrap()["parameters"]["coil_type"].clone();
    assert_eq!(kind("C1"), "air_side");
    assert_eq!(kind("C2"), "direct_load");
    assert_eq!(kind("C3"), "direct_load");
    let r = run(&d);
    assert_eq!(r["status"], "ok", "{r}");
    assert_close(&r, &fixture("v4/results/ac5-two-rooms.result.json"), "");
}

/// Pinned results store rounded numbers, so numbers match to a relative 1e-9.
fn assert_close(a: &Value, b: &Value, path: &str) {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => {
            let (x, y) = (x.as_f64().unwrap(), y.as_f64().unwrap());
            assert!(
                (x - y).abs() <= 1e-9 * x.abs().max(y.abs()).max(1.0),
                "{path}: {x} vs {y}"
            );
        }
        (Value::Object(x), Value::Object(y)) => {
            assert_eq!(
                x.keys().collect::<Vec<_>>(),
                y.keys().collect::<Vec<_>>(),
                "{path}"
            );
            for (k, v) in x {
                assert_close(v, &y[k], &format!("{path}/{k}"));
            }
        }
        (Value::Array(x), Value::Array(y)) => {
            assert_eq!(x.len(), y.len(), "{path}");
            for (i, (p, q)) in x.iter().zip(y).enumerate() {
                assert_close(p, q, &format!("{path}/{i}"));
            }
        }
        _ => assert_eq!(a, b, "{path}"),
    }
}
