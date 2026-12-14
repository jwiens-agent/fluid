//! Tester (independent) black-box checks for V2.1.1-T3, through
//! `calculate_json` only, with inputs different from the developer's tests.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use fluid_engine::result::{CalculationResult, IssueCode, ObjectResult, Status};
use serde_json::{Value, json};

fn dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3/valid")
}

fn valid(name: &str) -> Value {
    serde_json::from_str(&fs::read_to_string(dir().join(name)).unwrap()).unwrap()
}

fn set(v: &mut Value, id: &str, path: &[&str], value: Value) {
    for key in ["rooms", "components"] {
        if let Some(list) = v[key].as_array_mut()
            && let Some(c) = list.iter_mut().find(|c| c["id"] == id)
        {
            let mut at = &mut c["parameters"];
            for k in &path[..path.len() - 1] {
                at = &mut at[*k];
            }
            at[path[path.len() - 1]] = value;
            return;
        }
    }
    panic!("no object {id}");
}

fn run(v: &Value) -> CalculationResult {
    calculate_json(&v.to_string())
}

fn json_of(r: &CalculationResult) -> String {
    serde_json::to_string(r).unwrap()
}

/// AC2 with other numbers: 50 F water, 58 F setpoint, 75 F air still cools.
#[test]
fn ac2_cooling_other_numbers_and_mode_swap_identical() {
    let mut v = valid("rc-r1.json");
    set(&mut v, "CH1", &["supply_temp_f"], json!(50));
    set(&mut v, "C1", &["leaving_air_temp_f"], json!(58));
    let a = run(&v);
    assert_eq!(a.status, Status::Ok, "{:#?}", a.errors);
    match &a.results["C1"] {
        ObjectResult::AirSideCoil(c) => {
            assert!((c.air_side.leaving_air_temp_f - 58.0).abs() < 1e-9);
            assert!(c.air_side.entering_air_temp_f > 58.0);
            assert!(c.water.outlet_temp_f > c.water.inlet_temp_f);
        }
        o => panic!("{o:?}"),
    }
    set(&mut v, "C1", &["mode"], json!("heating"));
    assert_eq!(json_of(&a), json_of(&run(&v)));
}

/// AC2 byte identity: for every v3 valid fixture with an air_side coil, the
/// result does not depend on the `mode` field.
#[test]
fn ac2_mode_is_ignored_on_every_v3_fixture() {
    let mut seen = 0;
    for e in fs::read_dir(dir()).unwrap() {
        let p = e.unwrap().path();
        if p.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let base: Value = serde_json::from_str(&fs::read_to_string(&p).unwrap()).unwrap();
        let ids: Vec<String> = base["components"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|c| {
                c["parameters"]["coil_type"] == "air_side" && c["parameters"]["mode"].is_string()
            })
            .map(|c| c["id"].as_str().unwrap().to_string())
            .collect();
        if ids.is_empty() {
            continue;
        }
        let mut flipped = base.clone();
        for id in &ids {
            let cur = base["components"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["id"] == id.as_str())
                .unwrap()["parameters"]["mode"]
                .as_str()
                .unwrap()
                .to_string();
            let other = if cur == "cooling" {
                "heating"
            } else {
                "cooling"
            };
            set(&mut flipped, id, &["mode"], json!(other));
        }
        assert_eq!(json_of(&run(&base)), json_of(&run(&flipped)), "{p:?}");
        seen += 1;
    }
    assert!(
        seen >= 2,
        "only {seen} fixtures had an air side coil with a mode"
    );
}

/// AC3 with other numbers: cooling needed, water 70 F, either mode.
#[test]
fn ac3_unusable_water_one_issue_no_mode_word() {
    let mut v = valid("rc-r1.json");
    set(&mut v, "CH1", &["supply_temp_f"], json!(70));
    for mode in ["cooling", "heating"] {
        set(&mut v, "C1", &["mode"], json!(mode));
        let r = run(&v);
        assert_eq!(r.status, Status::Invalid);
        let hits: Vec<_> = r
            .errors
            .iter()
            .filter(|e| e.code == IssueCode::CoilWaterTempUnusable)
            .collect();
        assert_eq!(hits.len(), 1, "{:#?}", r.errors);
        assert_eq!(hits[0].object_id.as_deref(), Some("C1"));
        let m = hits[0].message.to_lowercase();
        assert!(
            m.contains("entering water") && m.contains("towards the setpoint"),
            "{m}"
        );
        assert!(!m.contains("mode"), "{m}");
    }
}

/// AC4 via JSON: entering air equal to setpoint is off. No coil issue, no panic.
#[test]
fn ac4_zero_duty_has_no_coil_issue() {
    let mut v = valid("rc-r1.json");
    // Entering air is the 75 F room (see AC2 test); set the setpoint to it.
    set(&mut v, "C1", &["leaving_air_temp_f"], json!(75));
    let r = run(&v);
    assert!(
        !r.errors
            .iter()
            .any(|e| e.code == IssueCode::CoilWaterTempUnusable
                && e.object_id.as_deref() == Some("C1")),
        "{:#?}",
        r.errors
    );
    // Risk 72.1-2: with the coil off the room cannot reach its setpoint, so
    // the result is invalid on the room (existing rule), not on the coil.
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors.len(), 1, "{:#?}", r.errors);
    assert_ne!(r.errors[0].object_id.as_deref(), Some("C1"));
    eprintln!(
        "zero-duty issue: {:?} on {:?}",
        r.errors[0].code, r.errors[0].object_id
    );
    if let Some(ObjectResult::AirSideCoil(c)) = r.results.get("C1") {
        assert!((c.air_side.leaving_air_temp_f - c.air_side.entering_air_temp_f).abs() < 1e-9);
        assert!(c.water.gpm.abs() < 1e-9, "flow {}", c.water.gpm);
    }
}

/// AC5: equal nominal temps refused; swapped-direction ratings accepted.
#[test]
fn ac5_nominal_equal_refused_and_reverse_direction_accepted() {
    let mut v = valid("rc-r1.json");
    set(
        &mut v,
        "C1",
        &["nominal", "entering_water_temp_f"],
        json!(70),
    );
    set(&mut v, "C1", &["nominal", "entering_air_temp_f"], json!(70));
    let r = run(&v);
    assert_eq!(r.status, Status::Invalid);
    assert!(
        r.errors
            .iter()
            .any(|e| e.code == IssueCode::InvalidParameter
                && e.object_id.as_deref() == Some("C1")
                && e.field.as_deref() == Some("parameters.nominal"))
    );

    // A cooling coil rated like a heating coil (hot water, cool air): accepted.
    let mut v = valid("rc-r1.json");
    set(
        &mut v,
        "C1",
        &["nominal", "entering_water_temp_f"],
        json!(180),
    );
    set(&mut v, "C1", &["nominal", "entering_air_temp_f"], json!(60));
    let r = run(&v);
    assert!(
        !r.errors
            .iter()
            .any(|e| e.field.as_deref() == Some("parameters.nominal")),
        "{:#?}",
        r.errors
    );
}

/// AC6: sweep the setpoint through the entering air at tiny offsets.
#[test]
fn ac6_crossing_sweep_never_panics() {
    for base in ["rc-r1.json", "rc-k-110.json"] {
        for d in [-1.0, -1e-3, -1e-9, -1e-12, 0.0, 1e-12, 1e-9, 1e-3, 1.0] {
            let mut v = valid(base);
            let t = v["components"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["id"] == "C1")
                .unwrap()["parameters"]["leaving_air_temp_f"]
                .as_f64()
                .unwrap();
            let _ = t;
            // 75 F room for rc-r1; read the room setpoint for the other.
            let room = v["rooms"][0]["parameters"]["setpoint_f"]
                .as_f64()
                .unwrap_or(75.0);
            set(&mut v, "C1", &["leaving_air_temp_f"], json!(room + d));
            let r = run(&v); // must return
            assert!(matches!(r.status, Status::Ok | Status::Invalid));
        }
    }
}

/// AC7: no `CoilMode` identifier anywhere in engine/src (word match).
#[test]
fn ac7_no_coilmode_in_engine_src() {
    fn walk(p: &Path, out: &mut Vec<PathBuf>) {
        for e in fs::read_dir(p).unwrap() {
            let p = e.unwrap().path();
            if p.is_dir() {
                walk(&p, out);
            } else if p.extension().and_then(|s| s.to_str()) == Some("rs") {
                out.push(p);
            }
        }
    }
    let mut files = vec![];
    walk(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
        &mut files,
    );
    assert!(!files.is_empty());
    for f in files {
        let t = fs::read_to_string(&f).unwrap();
        for w in t.split(|c: char| !c.is_alphanumeric() && c != '_') {
            assert_ne!(w, "CoilMode", "{f:?}");
        }
    }
}
