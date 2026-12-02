//! Independent tester regression coverage for T2 round 2 string-only enums.

use fluid_engine::calculate_json;
use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{IssueCode, Status};
use serde_json::{Value, json};

fn single_loop() -> Value {
    serde_json::from_str(include_str!("../../schema/examples/valid/single-loop.json"))
        .expect("single-loop fixture is JSON")
}

fn assert_structural_rejection(mutated: Value, label: &str) {
    let body = mutated.to_string();
    let issue = parse_system(&body).expect_err(label);
    assert_eq!(issue.code, IssueCode::SchemaViolation, "{label}");

    let result = calculate_json(&body);
    assert_eq!(result.status, Status::Invalid, "{label}");
    assert_eq!(result.errors.len(), 1, "{label}: {:?}", result.errors);
    assert_eq!(result.errors[0].code, IssueCode::SchemaViolation, "{label}");
    assert!(
        result
            .errors
            .iter()
            .all(|issue| issue.code != IssueCode::InternalError),
        "{label}: {result:?}"
    );
}

#[test]
fn string_only_port_and_mode_contract_survives_public_parse_and_output() {
    let parsed = parse_system(&single_loop().to_string()).expect("valid strings parse");
    let output = serde_json::to_value(parsed).expect("parsed system serializes");
    assert_eq!(output["pipes"][0]["from"]["port"], json!("out"));
    assert_eq!(output["pipes"][0]["to"]["port"], json!("in"));
    assert_eq!(
        output["components"][1]["parameters"]["mode"],
        json!("heating")
    );

    let mut from_object = single_loop();
    from_object["pipes"][0]["from"]["port"] = json!({"out": null});
    assert_structural_rejection(from_object, "externally-tagged from.port");

    let mut to_object = single_loop();
    to_object["pipes"][0]["to"]["port"] = json!({"in": null});
    assert_structural_rejection(to_object, "externally-tagged to.port");

    let mut mode_object = single_loop();
    mode_object["components"][1]["parameters"]["mode"] = json!({"heating": null});
    assert_structural_rejection(mode_object, "externally-tagged coil mode");

    let mut port_number = single_loop();
    port_number["pipes"][0]["from"]["port"] = json!(0);
    assert_structural_rejection(port_number, "numeric port");

    let mut unknown_port = single_loop();
    unknown_port["pipes"][0]["from"]["port"] = json!("left");
    assert_structural_rejection(unknown_port, "unknown port string");

    let mut unknown_mode = single_loop();
    unknown_mode["components"][1]["parameters"]["mode"] = json!("warming");
    assert_structural_rejection(unknown_mode, "unknown mode string");

    let mut omitted_junction_port = single_loop();
    omitted_junction_port["pipes"][0]["to"]
        .as_object_mut()
        .expect("endpoint object")
        .remove("port");
    assert!(parse_system(&omitted_junction_port.to_string()).is_ok());

    // The historical value-invalid fixtures deliberately retain reversed
    // string ports so T4 can report per-pipe validation errors. Strict enum
    // decoding must not turn those semantic cases into structural failures.
    for (fixture, body) in [
        (
            "pipe-from-in-port.json",
            include_str!("../../schema/examples/invalid/pipe-from-in-port.json"),
        ),
        (
            "pipe-to-out-port.json",
            include_str!("../../schema/examples/invalid/pipe-to-out-port.json"),
        ),
    ] {
        assert!(parse_system(body).is_ok(), "{fixture} must still parse");
    }
}
