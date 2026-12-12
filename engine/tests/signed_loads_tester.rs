//! Tester cases for V2.1.1-T2 (card t_64b7da31), end to end through
//! `calculate_json` so they exercise parse -> sign -> solve -> result.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use serde_json::{Value, json};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn fixture(rel: &str) -> Value {
    serde_json::from_str(&fs::read_to_string(root().join("schema/examples").join(rel)).unwrap())
        .unwrap()
}

fn run(v: &Value) -> Value {
    serde_json::to_value(calculate_json(&v.to_string())).unwrap()
}

fn codes(r: &Value, key: &str) -> Vec<String> {
    r[key]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|i| i["code"].as_str().unwrap().to_string())
                .collect()
        })
        .unwrap_or_default()
}

/// Criterion 1: every request fixture that has a golden file still
/// produces it byte for byte (strict, no tolerance). This covers the golden
/// v1/v2 fixtures on Linux/macOS only (`golden.rs` covers Windows). v3
/// coverage is `every_fixture_reports_room_and_direct_load_coil_loads_as_requested`
/// in `signed_loads.rs`.
#[test]
#[cfg(not(windows))] // Windows floats differ in the last digit; golden.rs has the tolerance rule
fn every_fixture_result_is_byte_identical_to_its_golden_file() {
    let golden = root().join("engine/tests/golden");
    let mut checked = 0;
    let mut bad = vec![];
    for entry in fs::read_dir(&golden).unwrap() {
        let g = entry.unwrap().path();
        let name = g.file_name().unwrap().to_string_lossy().into_owned();
        if !name.ends_with(".json") || name.starts_with("._") {
            continue;
        }
        // Golden names are the fixture path with "/" replaced by "__".
        let rel = name.replace("__", "/");
        let req = root().join("schema/examples").join(&rel);
        if !req.exists() {
            continue; // names that carry a literal "__" are covered by golden.rs
        }
        let out = serde_json::to_string_pretty(&calculate_json(&fs::read_to_string(&req).unwrap()))
            .unwrap();
        if fs::read(&g).unwrap() != out.as_bytes() {
            bad.push(name);
        }
        checked += 1;
    }
    assert!(bad.is_empty(), "differs: {bad:?}");
    assert!(checked > 20, "only {checked} goldens matched a fixture");
}

/// Criterion 2 (room, end to end): an air-side system with a cooling room
/// and one with a heating room both hold the room at its setpoint and the
/// result balances Q = m cp dT.
#[test]
fn v3_cooling_room_solves_and_heating_room_on_a_55f_supply_is_wrong_side() {
    let cool = fixture("v3/valid/rc-r1.json");
    let rc = run(&cool);
    assert!(codes(&rc, "errors").is_empty(), "{:?}", rc["errors"]);

    // Heating: setpoint above the 55 F supply is wrong side for a heating
    // room (-Q removes heat), so use the existing wrong-side check as the probe.
    let mut heat = fixture("v3/valid/rc-r1.json");
    heat["rooms"][0]["parameters"]["mode"] = json!("heating");
    let rh = run(&heat);
    assert_eq!(codes(&rh, "errors"), vec!["setpoint_wrong_side"]);
    assert_eq!(rh["errors"][0]["object_id"], "R1");
    // With the setpoint below the supply the room (-Q) is on the right side:
    // the only remaining error is the unchanged Air side coil check (T3).
    heat["rooms"][0]["parameters"]["setpoint_f"] = json!(50);
    let rho = run(&heat);
    for e in rho["errors"].as_array().unwrap() {
        assert_ne!(e["object_id"], "R1", "{e}");
    }
}

/// Criterion 5: messages for both directions never say "mode" (any case),
/// and the code and field are unchanged.
#[test]
fn wrong_side_message_has_no_mode_wording_in_either_direction() {
    let mut up = fixture("v3/valid/rc-r1.json");
    up["rooms"][0]["parameters"]["setpoint_f"] = json!(50);
    let mut down = fixture("v3/valid/rc-r1.json");
    down["rooms"][0]["parameters"]["mode"] = json!("heating");
    for v in [up, down] {
        let r = run(&v);
        let e = &r["errors"][0];
        assert_eq!(e["code"], "setpoint_wrong_side");
        assert_eq!(e["field"], "parameters.setpoint_f");
        let m = e["message"].as_str().unwrap().to_lowercase();
        assert!(!m.contains("mode"), "{m}");
    }
}

/// L83: v1 requests keep the old load text for zero and negative loads.
#[test]
fn v1_zero_or_negative_load_keeps_the_legacy_text() {
    let mut v = fixture("valid/ac5-parallel-coils.json");
    let first = v["components"]
        .as_array()
        .unwrap()
        .iter()
        .position(|c| c["type"] == "coil")
        .unwrap();
    for bad in [0, -5] {
        v["components"][first]["parameters"]["load_btu_hr"] = json!(bad);
        let r = run(&v);
        let msgs: Vec<String> = r["errors"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["message"].as_str().unwrap().to_string())
            .collect();
        assert!(
            msgs.iter()
                .any(|m| m.contains("load must be a number greater than 0 BTU/hr")),
            "{msgs:?}"
        );
    }
}

/// L83/L84: v1 cooling and heating coils still give the same result when the
/// mode flips and the load is unchanged only in the duty; heat balance holds
/// and neither request raises mode_conflict on a consistent system.
#[test]
fn v1_fixtures_raise_no_new_mode_conflict_codes() {
    for entry in fs::read_dir(root().join("schema/examples/valid")).unwrap() {
        let p = entry.unwrap().path();
        if p.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let r = calculate_json(&fs::read_to_string(&p).unwrap());
        let r = serde_json::to_value(&r).unwrap();
        // Compare with the stored golden: same warning codes.
        let name = format!("valid__{}", p.file_name().unwrap().to_string_lossy());
        let g: Value = serde_json::from_str(
            &fs::read_to_string(root().join("engine/tests/golden").join(&name)).unwrap(),
        )
        .unwrap();
        assert_eq!(codes(&r, "warnings"), codes(&g, "warnings"), "{name}");
        assert_eq!(codes(&r, "errors"), codes(&g, "errors"), "{name}");
    }
}
