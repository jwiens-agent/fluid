//! Independent regression coverage for T2 round-1 parser-contract fixes.

use std::fs;
use std::path::Path;

use fluid_engine::calculate_json;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{IssueCode, Status};
use jsonschema::Validator;
use serde_json::{Value, json};

fn single_loop() -> Value {
    serde_json::from_str(
        &fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/valid/single-loop.json"),
        )
        .unwrap(),
    )
    .unwrap()
}

fn request_schema() -> Validator {
    let schema: Value = serde_json::from_str(
        &fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../schema/system-description.v1.schema.json"),
        )
        .unwrap(),
    )
    .unwrap();
    jsonschema::draft202012::new(&schema).unwrap()
}

fn assert_structural_rejection(body: &str, label: &str) {
    let issue = parse_system(body).expect_err(label);
    assert_eq!(issue.code, IssueCode::SchemaViolation, "{label}");
    assert!(issue.object_id.is_none(), "{label}");

    let result = calculate_json(body);
    assert_eq!(result.status, Status::Invalid, "{label}");
    assert_eq!(result.errors.len(), 1, "{label}: {:#?}", result.errors);
    assert_eq!(result.errors[0].code, IssueCode::SchemaViolation, "{label}");
    assert!(
        result
            .errors
            .iter()
            .all(|e| e.code != IssueCode::InternalError)
    );
}

#[test]
fn parser_requires_exactly_one_document_and_reports_a_path() {
    let document = single_loop().to_string();
    assert!(parse_system(&format!(" \t{document}\r\n")).is_ok());

    for (label, suffix) in [("trailing text", "garbage"), ("second value", "\n{}")] {
        let body = format!("{document}{suffix}");
        assert_structural_rejection(&body, label);
        assert!(parse_system(&body).unwrap_err().message.contains("at `.`"));
    }

    let nested = document.replacen("\"x\":100", "\"x\":,", 1);
    assert_structural_rejection(&nested, "nested syntax error");
    assert!(
        parse_system(&nested)
            .unwrap_err()
            .message
            .contains("not valid JSON at `components[0]")
    );
}

#[test]
fn parser_matches_schema_for_object_shapes_and_explicit_nulls() {
    let schema = request_schema();
    let mut cases: Vec<(&str, Value)> = vec![("document array", json!([1, [], [], []]))];

    let mut position = single_loop();
    position["components"][0]["position"] = json!([100, 200]);
    cases.push(("position array", position));

    let mut parameters = single_loop();
    parameters["components"][1]["parameters"] = json!([60000, 20, "heating"]);
    cases.push(("parameters array", parameters));

    let mut endpoint = single_loop();
    endpoint["pipes"][0]["from"] = json!(["B1", "out"]);
    cases.push(("endpoint array", endpoint));

    let mut name = single_loop();
    name["components"][0]["name"] = Value::Null;
    cases.push(("name null", name));

    let mut port = single_loop();
    port["pipes"][0]["from"]["port"] = Value::Null;
    cases.push(("port null", port));

    for (label, case) in cases {
        assert!(
            !schema.is_valid(&case),
            "{label} must fail the request schema"
        );
        assert_structural_rejection(&case.to_string(), label);
    }

    let mut omitted = single_loop();
    omitted["components"][0]
        .as_object_mut()
        .unwrap()
        .remove("name");
    assert!(
        parse_system(&omitted.to_string()).is_ok(),
        "omitted name is allowed"
    );

    let value_invalid = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/invalid/dt-zero.json"),
    )
    .unwrap();
    assert!(
        parse_system(&value_invalid).is_ok(),
        "value errors remain parseable"
    );
}

#[test]
fn version_is_a_signed_integral_i64_at_the_parser_boundary() {
    let document = single_loop().to_string();
    for (literal, expected) in [("1", 1_i64), ("1.0", 1), ("-1", -1), ("2", 2)] {
        let input = document.replacen("\"version\":1", &format!("\"version\":{literal}"), 1);
        assert_eq!(parse_system(&input).unwrap().version, expected, "{literal}");
    }
    for literal in ["1.5", "\"1\""] {
        let input = document.replacen("\"version\":1", &format!("\"version\":{literal}"), 1);
        assert_structural_rejection(&input, literal);
    }
}
