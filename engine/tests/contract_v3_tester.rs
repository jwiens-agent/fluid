//! Tester edge cases for V2.1-T4 (t_e22bcc23): hand cases from TEST_HANDOFF.

use fluid_engine::calculate_json;
use fluid_engine::result::{IssueCode, Status};
use serde_json::{Value, json};
use std::fs;
use std::path::Path;

fn load(rel: &str) -> Value {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
        .join(rel);
    serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap()
}

fn coil_mut(doc: &mut Value) -> &mut Value {
    doc["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == "C1")
        .unwrap()
}

fn run(doc: &Value) -> Value {
    serde_json::to_value(calculate_json(&doc.to_string())).unwrap()
}

fn only_schema_violation(v: &Value) {
    assert_eq!(v["version"], 3);
    assert_eq!(v["status"], "invalid");
    let errs = v["errors"].as_array().unwrap();
    assert_eq!(errs.len(), 1, "{v}");
    assert_eq!(errs[0]["code"], "schema_violation");
}

#[test]
fn max_water_gpm_wrong_types_are_schema_violations() {
    for bad in [json!("20"), json!(true), json!([20])] {
        let mut d = load("v3/valid/rc-s.json");
        coil_mut(&mut d)["parameters"]["max_water_gpm"] = bad.clone();
        only_schema_violation(&run(&d));
    }
}

#[test]
fn coil_parameters_as_array_is_schema_violation() {
    let mut d = load("v3/valid/rc-s.json");
    coil_mut(&mut d)["parameters"] = json!([]);
    only_schema_violation(&run(&d));
}

#[test]
fn room_connector_sides_diagonal_names_sides() {
    let mut d = load("v3/valid/rc-s.json");
    d["rooms"][0]["connectors"] = json!({"sides": "diagonal"});
    let v = run(&d);
    only_schema_violation(&v);
    assert!(
        v["errors"][0]["message"]
            .as_str()
            .unwrap()
            .contains("sides"),
        "{v}"
    );
}

#[test]
fn v2_shaped_doc_with_version_3_is_schema_violation() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v2/valid");
    let mut files: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    files.sort();
    let mut d: Value = serde_json::from_str(&fs::read_to_string(&files[0]).unwrap()).unwrap();
    d["version"] = json!(3);
    only_schema_violation(&run(&d));
}

#[test]
fn v2_shaped_version_5_is_unsupported_with_exact_message() {
    let mut d = load("v2/valid/ac5-bent.json");
    d["version"] = json!(5);
    let r = calculate_json(&d.to_string());
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion);
    assert_eq!(
        r.errors[0].message,
        "This engine understands system description versions 1, 2, 3 and 4, but the document says version 5. Set `version` to 4."
    );
    assert!(r.errors[0].object_id.is_none());
}

#[test]
fn duct_end_naming_a_water_pipe_is_invalid_port() {
    let mut d = load("v3/valid/rc-s.json");
    d["ducts"][0]["a"]["id"] = json!("P1");
    let v = run(&d);
    assert_eq!(v["status"], "invalid");
    assert!(
        v["errors"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["code"] == "invalid_port"),
        "{v}"
    );
}
