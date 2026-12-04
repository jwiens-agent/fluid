//! P3-T2: the engine accepts the optional `connectors` field of boilers,
//! chillers and coils and ignores it. Results never depend on the layout.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::result::{IssueCode, Status};
use fluid_engine::{calculate_json, parse_system};
use jsonschema::Validator;
use serde_json::{Value, json};

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn v2_schema() -> Validator {
    let text = fs::read_to_string(schema_dir().join("system-description.v2.schema.json")).unwrap();
    let schema: Value = serde_json::from_str(&text).unwrap();
    jsonschema::draft202012::new(&schema).unwrap()
}

/// `(file name, raw text)` for every `*.json` in `schema/examples/<dir>`, sorted.
fn fixtures(dir: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = fs::read_dir(schema_dir().join("examples").join(dir))
        .unwrap_or_else(|e| panic!("{dir}: {e}"))
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| {
            (
                p.file_name().unwrap().to_string_lossy().into_owned(),
                fs::read_to_string(&p).unwrap(),
            )
        })
        .collect();
    out.sort();
    assert!(!out.is_empty(), "no fixtures in {dir}");
    out
}

fn fixture(dir: &str, name: &str) -> String {
    fixtures(dir)
        .into_iter()
        .find(|f| f.0 == name)
        .unwrap_or_else(|| panic!("{dir}/{name} missing"))
        .1
}

/// Serialized result: the byte-identity comparison of the plan.
fn result_bytes(text: &str) -> Vec<u8> {
    serde_json::to_vec(&calculate_json(text)).unwrap()
}

/// The 12 layouts: each of the six `sides` values with `switched` false and
/// true.
fn layouts() -> Vec<Value> {
    let sides = ["left-right", "top-bottom", "top", "right", "bottom", "left"];
    sides
        .iter()
        .flat_map(|s| {
            [
                json!({"sides": s, "switched": false}),
                json!({"sides": s, "switched": true}),
            ]
        })
        .collect()
}

#[test]
fn valid_and_geometry_invalid_fixtures_pass_schema_and_parse() {
    let schema = v2_schema();
    for dir in ["v2/connectors/valid", "v2/connectors/geometry-invalid"] {
        for (name, text) in fixtures(dir) {
            let value: Value = serde_json::from_str(&text).unwrap();
            let errors: Vec<String> = schema.iter_errors(&value).map(|e| e.to_string()).collect();
            assert!(errors.is_empty(), "{dir}/{name}: schema: {errors:?}");
            parse_system(&text).unwrap_or_else(|e| panic!("{dir}/{name}: {}", e.message));
        }
    }
}

#[test]
fn invalid_fixtures_fail_schema_and_give_schema_violation_with_path() {
    let schema = v2_schema();
    for (name, path_part, cause) in [
        ("bad-sides.json", "connectors.sides", "diagonal"),
        ("null-connectors.json", "`connectors`", "null"),
        ("unknown-connectors-field.json", "connectors.flip", "`flip`"),
        (
            "switched-string.json",
            "connectors.switched",
            "expected a boolean",
        ),
        (
            "connectors-on-junction.json",
            "nodes[0].connectors",
            "unknown field",
        ),
        (
            "connectors-on-pipe.json",
            "pipes[0].connectors",
            "unknown field",
        ),
    ] {
        let text = fixture("v2/connectors/invalid", name);
        let value: Value = serde_json::from_str(&text).unwrap();
        assert!(!schema.is_valid(&value), "{name}: schema should fail");
        let issue = parse_system(&text).expect_err(name);
        assert_eq!(issue.code, IssueCode::SchemaViolation, "{name}");
        assert!(
            issue.message.contains(path_part),
            "{name}: message should name {path_part:?}: {}",
            issue.message
        );
        assert!(
            issue.message.contains(cause),
            "{name}: message should say {cause:?}: {}",
            issue.message
        );
        if !name.contains("junction") && !name.contains("pipe") {
            assert!(
                issue.message.contains("components[1]"),
                "{name}: message should name components[1]: {}",
                issue.message
            );
        }
        let r = calculate_json(&text);
        assert_eq!(r.errors.len(), 1, "{name}");
        assert_eq!(r.errors[0].code, IssueCode::SchemaViolation, "{name}");
    }
    // Every file in the directory is covered above.
    assert_eq!(fixtures("v2/connectors/invalid").len(), 6);
}

#[test]
fn ac5_layouts_result_is_byte_identical_to_the_default_layout() {
    let with = fixture("v2/connectors/valid", "ac5-layouts.json");
    let without = fixture("v2/valid", "ac5-parallel-coils.json");
    let r = calculate_json(&with);
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    assert_eq!(result_bytes(&with), result_bytes(&without));
}

#[test]
fn geometry_invalid_fixture_calculates_like_ac5() {
    // The engine ignores geometry, so only the UI refuses this file.
    let text = fixture(
        "v2/connectors/geometry-invalid",
        "default-anchor-with-layout.json",
    );
    let r = calculate_json(&text);
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    let ac5 = fixture("v2/valid", "ac5-parallel-coils.json");
    assert_eq!(result_bytes(&text), result_bytes(&ac5));
}

#[test]
fn layout_invariance_over_every_v2_valid_fixture_and_layout() {
    let fixtures = fixtures("v2/valid");
    assert_eq!(fixtures.len(), 8);
    let layouts = layouts();
    assert_eq!(layouts.len(), 12);
    for (name, text) in fixtures {
        let expected = result_bytes(&text);
        for layout in &layouts {
            let mut doc: Value = serde_json::from_str(&text).unwrap();
            for c in doc["components"].as_array_mut().unwrap() {
                c["connectors"] = layout.clone();
            }
            let edited = doc.to_string();
            assert_eq!(
                result_bytes(&edited),
                expected,
                "{name} with layout {layout}"
            );
        }
    }
}

#[test]
fn omitted_switched_and_mixed_layouts_do_not_change_results() {
    let text = fixture("v2/valid", "ac5-parallel-coils.json");
    let expected = result_bytes(&text);
    let mut doc: Value = serde_json::from_str(&text).unwrap();
    let comps = doc["components"].as_array_mut().unwrap();
    comps[0]["connectors"] = json!({"sides": "top"});
    comps[1]["connectors"] = json!({"sides": "left", "switched": true});
    assert_eq!(result_bytes(&doc.to_string()), expected);
}

#[test]
fn all_layouts_gives_exactly_24_open_end_errors_and_nothing_else() {
    let text = fixture("v2/connectors/valid", "all-layouts.json");
    let r = calculate_json(&text);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors.len(), 24, "{:?}", r.errors);
    assert!(
        r.errors.iter().all(|e| e.code == IssueCode::PipeOpenEnd),
        "{:?}",
        r.errors
    );
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
}

/// AC5 drawing with C1's `connectors` replaced.
fn ac5_with_c1_connectors(connectors: Value) -> String {
    let mut doc: Value =
        serde_json::from_str(&fixture("v2/valid", "ac5-parallel-coils.json")).unwrap();
    let c1 = doc["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == "C1")
        .expect("C1");
    c1["connectors"] = connectors;
    serde_json::to_string(&doc).unwrap()
}

#[test]
fn sides_object_form_is_rejected_and_string_form_is_accepted() {
    let schema = v2_schema();
    let bad = ac5_with_c1_connectors(json!({"sides": {"top": null}}));
    let value: Value = serde_json::from_str(&bad).unwrap();
    assert!(
        !schema.is_valid(&value),
        "schema must reject the object form"
    );
    let issue = parse_system(&bad).expect_err("object-valued sides");
    assert_eq!(issue.code, IssueCode::SchemaViolation);
    assert!(
        issue.message.contains("connectors.sides"),
        "{}",
        issue.message
    );

    let good = ac5_with_c1_connectors(json!({"sides": "top"}));
    let value: Value = serde_json::from_str(&good).unwrap();
    assert!(schema.is_valid(&value));
    parse_system(&good).unwrap_or_else(|e| panic!("{}", e.message));
}
