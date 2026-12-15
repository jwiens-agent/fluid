//! Contract tests (T2): every schema fixture is checked against both JSON
//! Schemas and against the Rust serde model, so drift between the three shows
//! up as a failing test. The TypeScript side runs the same fixtures in
//! `ui/src/model/schema.test.ts`.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::model::v1::parse_system as parse_v1;
use fluid_engine::model::v1::{Component, SystemDescription};
use fluid_engine::result::{
    CalculationResult, ComponentResult, Direction, Issue, IssueCode, JunctionResult, ObjectResult,
    PipeResult, Severity, Status,
};
use fluid_engine::{calculate, calculate_json, parse_system};
use jsonschema::Validator;
use serde_json::{Value, json};

/// A named in-place edit applied to a copy of a valid fixture.
type Edit = Box<dyn Fn(&mut Value)>;

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn read_json(path: &Path) -> Value {
    let text = fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn validator(file: &str) -> Validator {
    let schema = read_json(&schema_dir().join(file));
    jsonschema::draft202012::new(&schema).unwrap_or_else(|e| panic!("{file}: {e}"))
}

fn request_schema() -> Validator {
    validator("system-description.v1.schema.json")
}

fn result_schema() -> Validator {
    validator("calculation-result.v2.schema.json")
}

/// `(file name without extension, raw text, parsed JSON)` for every `*.json`
/// in `schema/examples/<dir>`, sorted by name.
fn fixtures(dir: &str) -> Vec<(String, String, Value)> {
    let mut out: Vec<_> = fs::read_dir(schema_dir().join("examples").join(dir))
        .unwrap_or_else(|e| panic!("{dir}: {e}"))
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| {
            let name = p.file_name().unwrap().to_str().unwrap().to_owned();
            let text = fs::read_to_string(&p).unwrap();
            let value = serde_json::from_str(&text).unwrap();
            (name, text, value)
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

fn names(fx: &[(String, String, Value)]) -> BTreeSet<String> {
    fx.iter().map(|f| f.0.clone()).collect()
}

fn assert_valid(v: &Validator, instance: &Value, what: &str) {
    if let Err(e) = v.validate(instance) {
        panic!("{what} should pass its schema but failed: {e}");
    }
}

/// JSON equality that treats `100` and `100.0` as the same number (serde
/// serializes every `f64` with a fraction, fixtures often do not).
fn json_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| json_eq(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .all(|(k, v)| y.get(k).is_some_and(|w| json_eq(v, w)))
        }
        _ => a == b,
    }
}

// ---------------------------------------------------------------- request

#[test]
fn required_valid_fixtures_exist() {
    let have = names(&fixtures("valid"));
    for want in [
        "single-loop.json",
        "ac5-parallel-coils.json",
        "chiller-parallel.json",
        "series-coils.json",
        "two-loops.json",
        "boiler-chiller-series.json",
    ] {
        assert!(have.contains(want), "missing valid fixture {want}");
    }
}

#[test]
fn every_valid_fixture_passes_schema_and_parses() {
    let schema = request_schema();
    for (name, text, value) in fixtures("valid") {
        assert_valid(&schema, &value, &name);
        let desc = parse_v1(&text).unwrap_or_else(|i| panic!("{name}: {}", i.message));
        assert_eq!(desc.version, 1, "{name}");
        assert!(!desc.components.is_empty(), "{name}");
    }
}

#[test]
fn serde_round_trip_of_every_valid_fixture_is_lossless() {
    for (name, text, value) in fixtures("valid") {
        let desc = parse_v1(&text).unwrap();
        let back = serde_json::to_value(&desc).unwrap();
        assert!(json_eq(&value, &back), "{name}: serialized form differs");
        // And the re-serialized text parses back to an equal model.
        let again: SystemDescription = parse_v1(&serde_json::to_string(&desc).unwrap()).unwrap();
        assert_eq!(desc, again, "{name}");
    }
}

#[test]
fn ac5_fixture_has_the_section_5_inputs() {
    let text =
        fs::read_to_string(schema_dir().join("examples/valid/ac5-parallel-coils.json")).unwrap();
    let desc = parse_v1(&text).unwrap();
    let mut coils = Vec::new();
    for c in &desc.components {
        match c {
            Component::Boiler(b) => assert_eq!(b.parameters.supply_temp_f, 180.0),
            Component::Coil(c) => {
                coils.push((c.id.clone(), c.parameters.load_btu_hr, c.parameters.dt_f))
            }
            Component::Chiller(_) => panic!("no chiller expected"),
        }
    }
    coils.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(
        coils,
        vec![
            ("C1".to_string(), 60000.0, 20.0),
            ("C2".to_string(), 40000.0, 15.0),
            ("C3".to_string(), 25000.0, 10.0),
        ]
    );
}

#[test]
fn required_invalid_fixtures_exist() {
    let have = names(&fixtures("invalid"));
    for want in [
        "dt-zero.json",
        "negative-load.json",
        "missing-parameters.json",
        "unknown-field.json",
        "unknown-type.json",
        "bad-version.json",
        "pipe-from-in-port.json",
    ] {
        assert!(have.contains(want), "missing invalid fixture {want}");
    }
}

#[test]
fn every_invalid_fixture_fails_the_request_schema() {
    let schema = request_schema();
    for (name, _, value) in fixtures("invalid") {
        assert!(
            !schema.is_valid(&value),
            "{name} should fail the request schema"
        );
    }
}

/// Structural fixtures: the document as a whole is rejected by `parse_system`.
const STRUCTURAL: [(&str, &str); 3] = [
    // (fixture, text that the JSON path in the message must contain)
    ("missing-parameters.json", "components[1]"),
    ("unknown-field.json", "components[0]"),
    ("unknown-type.json", "components[0]"),
];

#[test]
fn structural_invalid_fixtures_give_schema_violation_with_a_json_path() {
    let all = fixtures("invalid");
    for (fixture, path_part) in STRUCTURAL {
        let (_, text, _) = all.iter().find(|f| f.0 == fixture).expect(fixture);
        let issue = parse_v1(text).expect_err(fixture);
        assert_eq!(issue.code, IssueCode::SchemaViolation, "{fixture}");
        assert!(
            issue.message.contains(path_part),
            "{fixture}: message should include path {path_part:?}, got: {}",
            issue.message
        );
        assert_eq!(issue.object_id, None, "{fixture}");
        assert_eq!(issue.field, None, "{fixture}");
        assert!(issue.related_ids.is_empty(), "{fixture}");
    }
}

#[test]
fn value_invalid_fixtures_still_parse() {
    let structural: BTreeSet<_> = STRUCTURAL.iter().map(|s| s.0).collect();
    let mut count = 0;
    for (name, text, _) in fixtures("invalid") {
        if structural.contains(name.as_str()) {
            continue;
        }
        parse_v1(&text)
            .unwrap_or_else(|i| panic!("{name} should parse (value error), got: {}", i.message));
        count += 1;
    }
    assert!(count >= 4, "expected several value-invalid fixtures");
}

#[test]
fn structural_error_messages_name_the_offending_field() {
    let all = fixtures("invalid");
    let msg = |fixture: &str| {
        let (_, text, _) = all.iter().find(|f| f.0 == fixture).unwrap();
        parse_v1(text).unwrap_err().message
    };
    assert!(msg("missing-parameters.json").contains("parameters"));
    assert!(msg("unknown-field.json").contains("flow_gpm"));
    assert!(msg("unknown-type.json").contains("valve"));
}

#[test]
fn engine_never_returns_ok_for_an_invalid_fixture() {
    for (name, text, _) in fixtures("invalid") {
        let result = calculate_json(&text);
        assert_eq!(result.status, Status::Invalid, "{name}");
        assert!(result.results.is_empty(), "{name}");
        assert!(!result.errors.is_empty(), "{name}");
    }
}

#[test]
fn parse_system_rejects_non_json_with_a_system_level_issue() {
    for body in ["", "not json", "{", "[1,2,3]", "null"] {
        let issue = parse_v1(body).expect_err(body);
        assert_eq!(issue.code, IssueCode::SchemaViolation, "{body:?}");
        assert!(issue.object_id.is_none());
        assert!(!issue.message.is_empty());
    }
    let issue = parse_v1("not json").unwrap_err();
    assert!(
        issue.message.contains("not valid JSON"),
        "{}",
        issue.message
    );
}

#[test]
fn malformed_json_reports_known_path_never_unknown_marker() {
    let root = parse_system("{oops").unwrap_err();
    assert!(root.message.contains("at `.`"), "{}", root.message);
    let nested = parse_system("{\"components\":[{oops").unwrap_err();
    assert!(
        nested.message.contains("at `components[0]`"),
        "{}",
        nested.message
    );
    for body in [
        "",
        "not json",
        "{",
        "{oops",
        "[1,2,3]",
        "null",
        "{\"components\":[{oops",
    ] {
        let issue = parse_system(body).unwrap_err();
        assert!(!issue.message.contains('?'), "{body:?}: {}", issue.message);
    }
}

#[test]
fn parse_system_rejects_mistyped_and_unknown_fields_everywhere() {
    let base = fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "single-loop.json")
        .unwrap()
        .2;
    let cases: Vec<(&str, Edit)> = vec![
        ("top-level extra", Box::new(|v| v["extra"] = json!(1))),
        (
            "missing nodes",
            Box::new(|v| {
                v.as_object_mut().unwrap().remove("nodes");
            }),
        ),
        ("version as string", Box::new(|v| v["version"] = json!("1"))),
        (
            "string load",
            Box::new(|v| v["components"][1]["parameters"]["load_btu_hr"] = json!("60000")),
        ),
        (
            "bad mode",
            Box::new(|v| v["components"][1]["parameters"]["mode"] = json!("warming")),
        ),
        (
            "position extra",
            Box::new(|v| v["components"][0]["position"]["z"] = json!(1)),
        ),
        (
            "pipe extra",
            Box::new(|v| v["pipes"][0]["color"] = json!("red")),
        ),
        (
            "endpoint extra",
            Box::new(|v| v["pipes"][0]["from"]["x"] = json!(1)),
        ),
        (
            "bad port name",
            Box::new(|v| v["pipes"][0]["from"]["port"] = json!("left")),
        ),
        (
            "missing type",
            Box::new(|v| {
                v["components"][0].as_object_mut().unwrap().remove("type");
            }),
        ),
    ];
    for (label, edit) in cases {
        let mut doc = base.clone();
        edit(&mut doc);
        let issue = parse_v1(&doc.to_string()).expect_err(label);
        assert_eq!(issue.code, IssueCode::SchemaViolation, "{label}");
    }
}

#[test]
fn request_schema_rejects_what_the_engine_reports_per_object() {
    // The schema encodes the value constraints too (for docs and the UI).
    let schema = request_schema();
    let base = fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "single-loop.json")
        .unwrap()
        .2;
    let cases: Vec<(&str, Edit)> = vec![
        (
            "supply 31.9",
            Box::new(|v| v["components"][0]["parameters"]["supply_temp_f"] = json!(31.9)),
        ),
        (
            "supply 250.1",
            Box::new(|v| v["components"][0]["parameters"]["supply_temp_f"] = json!(250.1)),
        ),
        (
            "load 0",
            Box::new(|v| v["components"][1]["parameters"]["load_btu_hr"] = json!(0)),
        ),
        (
            "bad id",
            Box::new(|v| v["components"][0]["id"] = json!("1B")),
        ),
        (
            "name too long",
            Box::new(|v| v["components"][0]["name"] = json!("x".repeat(65))),
        ),
        ("version 2", Box::new(|v| v["version"] = json!(2))),
    ];
    for (label, edit) in cases {
        let mut doc = base.clone();
        edit(&mut doc);
        assert!(!schema.is_valid(&doc), "{label} should fail the schema");
    }
    // Boundaries are accepted.
    for t in [32.0, 250.0] {
        let mut doc = base.clone();
        doc["components"][0]["parameters"]["supply_temp_f"] = json!(t);
        assert!(schema.is_valid(&doc), "supply {t} should pass");
    }
}

// ----------------------------------------------------------------- result

#[test]
fn required_result_fixtures_exist() {
    let have = names(&fixtures("v2/results"));
    assert!(have.contains("ac5.result.json"));
    assert!(
        fixtures("v2/results")
            .iter()
            .any(|f| f.2["status"] == "invalid"),
        "need at least one invalid result fixture"
    );
}

#[test]
fn every_result_fixture_passes_the_result_schema_and_the_rust_types() {
    let schema = result_schema();
    for (name, text, value) in fixtures("v2/results") {
        assert_valid(&schema, &value, &name);
        let parsed: CalculationResult =
            serde_json::from_str(&text).unwrap_or_else(|e| panic!("{name}: {e}"));
        let back = serde_json::to_value(&parsed).unwrap();
        assert!(json_eq(&value, &back), "{name}: round trip differs");
    }
}

#[test]
fn ac5_result_fixture_has_the_section_5_numbers() {
    let (_, text, _) = fixtures("v2/results")
        .into_iter()
        .find(|f| f.0 == "ac5.result.json")
        .unwrap();
    let r: CalculationResult = serde_json::from_str(&text).unwrap();
    assert_eq!(r.status, Status::Ok);
    let ObjectResult::Boiler(b) = &r.results["B1"] else {
        panic!("B1 should be a boiler result");
    };
    assert!((b.mass_flow_lb_hr - 8151.102).abs() < 0.001);
    assert!((b.gpm - 16.7734).abs() < 0.0001);
    assert!((b.inlet_temp_f - 164.6938).abs() < 0.0001);
    assert_eq!(b.outlet_temp_f, 180.0);
    assert!((b.load_btu_hr - 125000.0).abs() < 0.01);
    let ObjectResult::Coil(c1) = &r.results["C1"] else {
        panic!("C1 should be a coil result");
    };
    assert!((c1.mass_flow_lb_hr - 2994.925).abs() < 0.001);
    assert!((c1.gpm - 6.1630).abs() < 0.0001);
    // One result per object of the matching request fixture.
    let req = parse_v1(
        &fs::read_to_string(schema_dir().join("examples/valid/ac5-parallel-coils.json")).unwrap(),
    )
    .unwrap();
    let mut ids: BTreeSet<String> = BTreeSet::new();
    ids.extend(req.components.iter().map(|c| c.id().to_owned()));
    ids.extend(req.nodes.iter().map(|n| n.id.clone()));
    ids.extend(req.pipes.iter().map(|p| p.id.clone()));
    let have: BTreeSet<String> = r.results.keys().cloned().collect();
    assert_eq!(have, ids);
}

#[test]
fn a_result_built_in_rust_passes_the_result_schema() {
    let schema = result_schema();
    let mut results = BTreeMap::new();
    results.insert(
        "B1".to_owned(),
        ObjectResult::Boiler(ComponentResult {
            mass_flow_lb_hr: 8151.1,
            gpm: 16.773,
            inlet_temp_f: 164.69,
            outlet_temp_f: 180.0,
            load_btu_hr: 125000.0,
        }),
    );
    results.insert(
        "CH1".to_owned(),
        ObjectResult::Chiller(ComponentResult {
            mass_flow_lb_hr: 100.0,
            gpm: 0.2,
            inlet_temp_f: 55.0,
            outlet_temp_f: 44.0,
            load_btu_hr: 1100.0,
        }),
    );
    results.insert(
        "C1".to_owned(),
        ObjectResult::Coil(ComponentResult {
            mass_flow_lb_hr: 2994.9,
            gpm: 6.163,
            inlet_temp_f: 180.0,
            outlet_temp_f: 160.0,
            load_btu_hr: 60000.0,
        }),
    );
    results.insert(
        "J1".to_owned(),
        ObjectResult::Junction(JunctionResult {
            mass_flow_lb_hr: 8151.1,
            temp_f: 180.0,
        }),
    );
    results.insert(
        "P1".to_owned(),
        ObjectResult::Pipe(PipeResult {
            direction: Direction::AToB,
            mass_flow_lb_hr: 8151.1,
            gpm: 16.773,
            temp_f: 180.0,
        }),
    );
    let warning = Issue::on_object(
        IssueCode::SeriesDtAdjusted,
        "Coil C1: actual dT is 19.5 F instead of 20 F.",
        "C1",
        Some("parameters.dt_f"),
    )
    .with_related(["C2"]);
    let ok = CalculationResult::ok(results, vec![warning]);
    assert_eq!(ok.status, Status::Ok);
    assert_valid(&schema, &serde_json::to_value(&ok).unwrap(), "ok result");

    let invalid = CalculationResult::invalid(
        vec![
            Issue::system(IssueCode::EmptySystem, "Add at least one component."),
            Issue::on_object(IssueCode::NoSource, "Coil C1 has no source.", "C1", None),
        ],
        vec![],
    );
    assert_eq!(invalid.status, Status::Invalid);
    assert_valid(
        &schema,
        &serde_json::to_value(&invalid).unwrap(),
        "invalid result",
    );
}

#[test]
fn issue_serializes_every_key_with_nulls_for_system_level_issues() {
    let v = serde_json::to_value(Issue::system(IssueCode::EmptySystem, "m")).unwrap();
    assert_eq!(
        v,
        json!({"code":"empty_system","message":"m","object_id":null,"field":null,"related_ids":[]})
    );
}

#[test]
fn engine_output_validates_against_the_result_schema() {
    let schema = result_schema();
    for (name, text, _) in fixtures("valid").into_iter().chain(fixtures("invalid")) {
        let out = serde_json::to_value(calculate_json(&text)).unwrap();
        assert_valid(&schema, &out, &format!("calculate_json({name})"));
    }
    for body in ["", "garbage", "{}"] {
        let out = serde_json::to_value(calculate_json(body)).unwrap();
        assert_valid(&schema, &out, &format!("calculate_json({body:?})"));
    }
}

#[test]
fn calculate_solves_a_parsed_valid_system() {
    // T6 replaced the T2 stub: a valid system now gets real results.
    let (_, text, _) = fixtures("valid").into_iter().next().unwrap();
    let r = calculate(&parse_system(&text).unwrap());
    assert_eq!(r.status, Status::Ok);
    assert!(r.errors.is_empty());
    assert!(!r.results.is_empty());
}

#[test]
fn result_schema_enforces_status_rules_and_closed_codes() {
    let schema = result_schema();
    let ok = json!({"version":2,"status":"ok","results":{},"errors":[],"warnings":[]});
    assert!(schema.is_valid(&ok));

    let issue = |code: &str| json!({"code":code,"message":"m","object_id":null,"field":null,"related_ids":[]});
    let mut bad = ok.clone();
    bad["errors"] = json!([issue("no_source")]);
    assert!(!schema.is_valid(&bad), "ok with errors");

    let mut bad = ok.clone();
    bad["status"] = json!("invalid");
    assert!(!schema.is_valid(&bad), "invalid without errors");

    let mut bad = ok.clone();
    bad["status"] = json!("invalid");
    bad["errors"] = json!([issue("no_source")]);
    assert!(schema.is_valid(&bad));
    bad["results"] = json!({"P1":{"kind":"pipe","direction":"a_to_b","mass_flow_lb_hr":1.0,"gpm":1.0,"temp_f":1.0}});
    assert!(!schema.is_valid(&bad), "invalid with results");

    let mut bad = ok.clone();
    bad["warnings"] = json!([issue("no_source")]);
    assert!(!schema.is_valid(&bad), "error code used as warning");
    bad["warnings"] = json!([issue("mode_conflict")]);
    assert!(schema.is_valid(&bad));

    let mut bad = ok.clone();
    bad["status"] = json!("invalid");
    bad["errors"] = json!([issue("made_up_code")]);
    assert!(!schema.is_valid(&bad), "unknown code");

    let mut bad = ok.clone();
    bad["results"] = json!({"X1":{"kind":"valve"}});
    assert!(!schema.is_valid(&bad), "unknown result kind");
    bad["results"] =
        json!({"P1":{"kind":"pipe","direction":"a_to_b","mass_flow_lb_hr":1.0,"gpm":1.0}});
    assert!(!schema.is_valid(&bad), "missing temp_f");

    let mut bad = ok;
    bad["version"] = json!(1);
    assert!(!schema.is_valid(&bad), "wrong version");
}

// ------------------------------------------------------------- issue codes

#[test]
fn issue_code_serializes_to_exactly_the_section_14_4_strings() {
    let expected = [
        "schema_violation",
        "unsupported_version",
        "empty_system",
        "duplicate_id",
        "invalid_parameter",
        "unknown_reference",
        "invalid_port",
        "invalid_pipe",
        "pipe_open_end",
        "port_unconnected",
        "port_multiple_pipes",
        "junction_dead_end",
        "direction_conflict",
        "node_no_inlet",
        "node_no_outlet",
        "no_source",
        "flow_undetermined",
        "flow_conflict",
        "reverse_flow",
        "zero_flow",
        "temperature_out_of_range",
        "not_converged",
        "internal_error",
        "mode_conflict",
        "source_load_reversed",
        "series_dt_adjusted",
        "setpoint_wrong_side",
        "room_dt_too_small",
        "coil_capacity_exceeded",
        "coil_water_temp_unusable",
        "coil_no_air_flow",
        "airside_coils_in_series",
        "room_setpoint_missed",
    ];
    let got: Vec<String> = IssueCode::ALL
        .iter()
        .map(|c| {
            serde_json::to_value(c)
                .unwrap()
                .as_str()
                .unwrap()
                .to_owned()
        })
        .collect();
    assert_eq!(got, expected);
    for c in IssueCode::ALL {
        assert_eq!(serde_json::to_value(c).unwrap(), json!(c.as_str()));
        let back: IssueCode = serde_json::from_value(json!(c.as_str())).unwrap();
        assert_eq!(back, c);
    }
    assert!(serde_json::from_value::<IssueCode>(json!("made_up_code")).is_err());
    assert!(serde_json::from_value::<IssueCode>(json!("SchemaViolation")).is_err());
}

#[test]
fn issue_codes_match_the_result_schema_enums_and_severity() {
    // The version 3 result schema lists every code; the version 2 schema lists
    // every code except the seven that only a v3 request can raise (59.3, 67.4.3).
    let enums = |file: &str| -> (BTreeSet<String>, BTreeSet<String>) {
        let schema = read_json(&schema_dir().join(file));
        let enum_of = |def: &str| -> BTreeSet<String> {
            schema["$defs"][def]["allOf"][1]["properties"]["code"]["enum"]
                .as_array()
                .unwrap_or_else(|| panic!("{file} {def} enum missing"))
                .iter()
                .map(|v| v.as_str().unwrap().to_owned())
                .collect()
        };
        (enum_of("errorIssue"), enum_of("warningIssue"))
    };
    let (v3_errors, v3_warnings) = enums("calculation-result.v3.schema.json");
    let (v2_errors, v2_warnings) = enums("calculation-result.v2.schema.json");
    let rust_errors: BTreeSet<String> = IssueCode::ALL
        .iter()
        .filter(|c| c.severity() == Severity::Error)
        .map(|c| c.as_str().to_owned())
        .collect();
    let rust_warnings: BTreeSet<String> = IssueCode::ALL
        .iter()
        .filter(|c| c.severity() == Severity::Warning)
        .map(|c| c.as_str().to_owned())
        .collect();
    assert_eq!(v3_errors, rust_errors);
    assert_eq!(v3_warnings, rust_warnings);
    assert_eq!(rust_errors.len(), 29);
    assert_eq!(rust_warnings.len(), 4);
    assert_eq!(IssueCode::ALL.len(), 33);
    let distinct: BTreeSet<_> = IssueCode::ALL.iter().map(|c| c.as_str()).collect();
    assert_eq!(distinct.len(), 33);
    let v3_only: BTreeSet<String> = IssueCode::V3_ONLY
        .iter()
        .map(|c| c.as_str().to_owned())
        .collect();
    assert_eq!(v3_only.len(), 7);
    assert_eq!(
        v2_errors,
        rust_errors.difference(&v3_only).cloned().collect()
    );
    assert_eq!(
        v2_warnings,
        rust_warnings.difference(&v3_only).cloned().collect()
    );
    assert_eq!(v2_errors.len(), 23);
    assert_eq!(v2_warnings.len(), 3);
}

// ---------------------------------------------------------------------------
// Parser strictness (T2 round 1): end of input, object shapes, explicit null,
// version semantics.
// ---------------------------------------------------------------------------

fn single_loop() -> Value {
    fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "single-loop.json")
        .unwrap()
        .2
}

/// Asserts that `calculate_json` reports exactly one system-level
/// `schema_violation` (HTTP 422 material) and nothing else.
fn assert_single_schema_violation(body: &str, label: &str) {
    let issue = parse_v1(body).expect_err(label);
    assert_eq!(issue.code, IssueCode::SchemaViolation, "{label}");
    assert!(issue.object_id.is_none(), "{label}");
    let result = calculate_json(body);
    assert_eq!(result.status, Status::Invalid, "{label}");
    assert_eq!(result.errors.len(), 1, "{label}: {:?}", result.errors);
    assert_eq!(result.errors[0].code, IssueCode::SchemaViolation, "{label}");
    assert!(
        result
            .errors
            .iter()
            .all(|e| e.code != IssueCode::InternalError),
        "{label}"
    );
    assert!(result.results.is_empty(), "{label}");
    assert!(result.warnings.is_empty(), "{label}");
}

#[test]
fn end_of_input_accepts_a_complete_document_and_trailing_whitespace() {
    let doc = single_loop().to_string();
    assert!(parse_v1(&doc).is_ok());
    assert!(parse_v1(&format!("{doc}\n")).is_ok());
    assert!(parse_v1(&format!("  \t\r\n{doc} \r\n\t ")).is_ok());
    // calculate_json parses it and solves it: no schema_violation.
    let result = calculate_json(&format!("{doc}\n\n"));
    assert_eq!(result.status, Status::Ok);
    assert!(result.errors.is_empty());
}

#[test]
fn end_of_input_rejects_trailing_text_and_a_second_value() {
    let v1_doc = single_loop().to_string();
    let v2_doc =
        fs::read_to_string(schema_dir().join("examples/v2/valid/ac5-parallel-coils.json")).unwrap();
    for (version, doc) in [("v1", v1_doc), ("v2", v2_doc)] {
        let second_doc = doc.clone();
        for (label, suffix) in [
            ("trailing text", " garbage"),
            ("trailing letter", "x"),
            ("second object", "{}"),
            ("second valid document", second_doc.as_str()),
            ("second value after whitespace", "\n[1]"),
            ("trailing comma", ","),
        ] {
            let label = format!("{version} {label}");
            let body = format!("{doc}{suffix}");
            assert_single_schema_violation(&body, &label);
            // Through the public dispatch: the root path, and no field complaint.
            let issue = parse_system(&body).unwrap_err();
            assert!(
                issue.message.contains("at `.`"),
                "{label}: trailing input is reported at the document root: {}",
                issue.message
            );
            for field in ["`from`", "`to`", "unknown field", "pipes["] {
                assert!(
                    !issue.message.contains(field),
                    "{label}: must not blame a field ({field}): {}",
                    issue.message
                );
            }
            if version == "v1" {
                let v1 = parse_v1(&body).unwrap_err();
                assert!(v1.message.contains("at `.`"), "{label}: {}", v1.message);
            }
        }
    }
}

#[test]
fn syntax_errors_carry_a_path() {
    // Nested: the syntax error is inside components[0].position.
    let doc = single_loop().to_string();
    let broken = doc.replacen("\"x\":100", "\"x\":,", 1);
    assert_ne!(broken, doc, "the edit must hit the document");
    assert_single_schema_violation(&broken, "nested syntax error");
    let nested = parse_system(&broken).unwrap_err();
    assert!(
        nested.message.contains("not valid JSON at `components[0]"),
        "{}",
        nested.message
    );

    // Not tracked: the root path.
    for body in ["", "not json", "{", "{\"version\":"] {
        assert_single_schema_violation(body, body);
        let issue = parse_system(body).unwrap_err();
        assert!(issue.message.contains("not valid JSON at `"), "{body:?}");
        assert!(issue.message.contains('`'), "{}", issue.message);
    }
    let root = parse_system("not json").unwrap_err();
    assert!(root.message.contains("at `.`"), "{}", root.message);
}

/// A negative document must fail the Rust JSON Schema validator and make
/// `parse_system` (and `calculate_json`) return one `schema_violation`.
fn assert_schema_and_parser_both_reject(doc: &Value, label: &str) {
    assert!(
        !request_schema().is_valid(doc),
        "{label}: the request schema should reject it"
    );
    assert_single_schema_violation(&doc.to_string(), label);
}

#[test]
fn arrays_are_not_accepted_for_object_shaped_types() {
    // Whole document as a positional array.
    assert_schema_and_parser_both_reject(&json!([1, [], [], []]), "document as array");

    let cases: Vec<(&str, Edit)> = vec![
        (
            "positional position",
            Box::new(|v| v["components"][0]["position"] = json!([100, 200])),
        ),
        (
            "positional parameters (source)",
            Box::new(|v| v["components"][0]["parameters"] = json!([180])),
        ),
        (
            "positional parameters (coil)",
            Box::new(|v| v["components"][1]["parameters"] = json!([60000, 20, "heating"])),
        ),
        (
            "positional junction",
            Box::new(|v| v["nodes"] = json!([["J1", {"x": 1, "y": 2}]])),
        ),
        (
            "positional pipe",
            Box::new(|v| v["pipes"][0] = json!(["P1", {"id": "B1"}, {"id": "C1"}])),
        ),
        (
            "positional endpoint (from)",
            Box::new(|v| v["pipes"][0]["from"] = json!(["B1", "out"])),
        ),
        (
            "positional endpoint (to)",
            Box::new(|v| v["pipes"][0]["to"] = json!(["C1", "in"])),
        ),
        (
            "positional component",
            Box::new(|v| v["components"][0] = json!(["B1", "boiler"])),
        ),
    ];
    for (label, edit) in cases {
        let mut doc = single_loop();
        edit(&mut doc);
        assert_schema_and_parser_both_reject(&doc, label);
    }
}

#[test]
fn enum_fields_accept_only_strings() {
    let cases: Vec<(&str, Edit)> = vec![
        (
            "from.port as externally tagged object",
            Box::new(|v| v["pipes"][0]["from"]["port"] = json!({"out": null})),
        ),
        (
            "to.port as externally tagged object",
            Box::new(|v| v["pipes"][0]["to"]["port"] = json!({"in": null})),
        ),
        (
            "coil mode as externally tagged object",
            Box::new(|v| v["components"][1]["parameters"]["mode"] = json!({"heating": null})),
        ),
        (
            "port as number",
            Box::new(|v| v["pipes"][0]["from"]["port"] = json!(0)),
        ),
        (
            "unknown port string",
            Box::new(|v| v["pipes"][0]["from"]["port"] = json!("left")),
        ),
        (
            "unknown mode string",
            Box::new(|v| v["components"][1]["parameters"]["mode"] = json!("warming")),
        ),
    ];
    for (label, edit) in cases {
        let mut doc = single_loop();
        edit(&mut doc);
        assert_schema_and_parser_both_reject(&doc, label);
    }
    // The error for an unknown string still names the allowed values.
    let mut doc = single_loop();
    doc["pipes"][0]["from"]["port"] = json!("left");
    let msg = parse_v1(&doc.to_string()).unwrap_err().message;
    assert!(msg.contains("`in`") && msg.contains("`out`"), "{msg}");

    // Strings still work, and an omitted port still parses.
    assert!(parse_v1(&single_loop().to_string()).is_ok());
    let mut omitted = single_loop();
    omitted["pipes"][0]["from"]
        .as_object_mut()
        .unwrap()
        .remove("port");
    assert!(parse_v1(&omitted.to_string()).is_ok());
}

#[test]
fn explicit_null_is_not_the_same_as_omission() {
    // Omitted is fine (the single-loop pipes carry no name; endpoints on
    // junctions carry no port).
    let mut omitted = single_loop();
    omitted["components"][0]
        .as_object_mut()
        .unwrap()
        .remove("name");
    assert!(request_schema().is_valid(&omitted));
    assert!(parse_v1(&omitted.to_string()).is_ok());

    let cases: Vec<(&str, Edit)> = vec![
        (
            "source name null",
            Box::new(|v| v["components"][0]["name"] = Value::Null),
        ),
        (
            "coil name null",
            Box::new(|v| v["components"][1]["name"] = Value::Null),
        ),
        (
            "pipe name null",
            Box::new(|v| v["pipes"][0]["name"] = Value::Null),
        ),
        (
            "junction name null",
            Box::new(|v| {
                v["nodes"] = json!([{"id": "J1", "name": null, "position": {"x": 1, "y": 2}}]);
            }),
        ),
        (
            "port null",
            Box::new(|v| v["pipes"][0]["from"]["port"] = Value::Null),
        ),
        (
            "port null (to)",
            Box::new(|v| v["pipes"][0]["to"]["port"] = Value::Null),
        ),
    ];
    for (label, edit) in cases {
        let mut doc = single_loop();
        edit(&mut doc);
        assert_schema_and_parser_both_reject(&doc, label);
    }
}

#[test]
fn value_invalid_fixtures_parse_with_the_strict_parser() {
    for name in [
        "dt-zero",
        "negative-load",
        "pipe-from-in-port",
        "pipe-to-out-port",
        "supply-temp-too-high",
        "bad-version",
    ] {
        let fx = fixtures("invalid");
        let (_, text, _) = fx
            .iter()
            .find(|f| f.0 == format!("{name}.json"))
            .unwrap_or_else(|| panic!("{name}"));
        assert!(parse_v1(text).is_ok(), "{name} must still parse");
    }
}

#[test]
fn version_accepts_integral_numbers_that_fit_i64() {
    use fluid_engine::model::v1::SCHEMA_VERSION;
    assert_eq!(SCHEMA_VERSION, 1_i64);
    for (literal, expected) in [
        ("1", 1_i64),
        ("1.0", 1),
        ("1e0", 1),
        ("-1", -1),
        ("2", 2),
        ("0", 0),
        ("-0.0", 0),
        ("9223372036854775807", i64::MAX),
        ("-9223372036854775808", i64::MIN),
    ] {
        let doc = single_loop().to_string().replacen(
            "\"version\":1",
            &format!("\"version\":{literal}"),
            1,
        );
        assert!(doc.contains(&format!("\"version\":{literal}")), "{literal}");
        let desc = parse_v1(&doc).unwrap_or_else(|e| panic!("{literal}: {}", e.message));
        assert_eq!(desc.version, expected, "{literal}");
    }
}

#[test]
fn version_rejects_fractions_strings_and_values_outside_i64() {
    for literal in [
        "1.5",
        "\"1\"",
        "null",
        "true",
        "[1]",
        "9223372036854775808",
        "-9223372036854777856",
        "1e30",
        "18446744073709551616",
    ] {
        let doc = single_loop().to_string().replacen(
            "\"version\":1",
            &format!("\"version\":{literal}"),
            1,
        );
        assert!(doc.contains(&format!("\"version\":{literal}")), "{literal}");
        assert_single_schema_violation(&doc, literal);
    }
}

// ------------------------------------------------------------ version 2 (P2-T2)

fn request_schema_v2() -> Validator {
    validator("system-description.v2.schema.json")
}

/// The v2 fixtures whose only defect is UI-only data the engine ignores
/// (docs/PLAN.md section 14), so the engine may calculate them.
const ENGINE_MAY_CALCULATE: [&str; 2] = ["route-one-point.json", "bad-color.json"];

#[test]
fn every_v2_valid_fixture_passes_the_v2_schema_and_parses() {
    let schema = request_schema_v2();
    let fx = fixtures("v2/valid");
    assert_eq!(fx.len(), 8, "v2/valid fixture set changed");
    for (name, text, value) in fx {
        assert_valid(&schema, &value, &name);
        let desc = parse_system(&text).unwrap_or_else(|i| panic!("{name}: {}", i.message));
        assert_eq!(desc.version, 2, "{name}");
        // Lossless round trip through the v2 model.
        let back = serde_json::to_value(&desc).unwrap();
        assert!(json_eq(&value, &back), "{name}: serialized form differs");
    }
}

#[test]
fn every_v2_invalid_fixture_fails_the_v2_schema_and_is_never_ok() {
    let schema = request_schema_v2();
    let fx = fixtures("v2/invalid");
    assert_eq!(fx.len(), 8, "v2/invalid fixture set changed");
    for (name, text, value) in fx {
        assert!(!schema.is_valid(&value), "{name} should fail the v2 schema");
        let r = calculate_json(&text);
        if !ENGINE_MAY_CALCULATE.contains(&name.as_str()) {
            assert_eq!(r.status, Status::Invalid, "{name}: engine must not say ok");
        }
    }
}

#[test]
fn structural_v2_fixtures_give_one_schema_violation_with_a_json_path() {
    for (name, path_part) in [
        ("fractional-position.json", "components[0]"),
        ("null-end.json", "pipes"),
        ("v1-from-field.json", "pipes"),
        ("unknown-field.json", "components"),
        ("color-on-junction.json", "nodes"),
        ("bad-version-string.json", "version"),
    ] {
        let (_, text, _) = fixtures("v2/invalid")
            .into_iter()
            .find(|f| f.0 == name)
            .unwrap();
        let issue = parse_system(&text).expect_err(name);
        assert_eq!(issue.code, IssueCode::SchemaViolation, "{name}");
        assert_eq!(issue.object_id, None, "{name}");
        assert!(
            issue.message.contains(path_part),
            "{name}: {}",
            issue.message
        );
        let r = calculate_json(&text);
        assert_eq!(r.errors.len(), 1, "{name}");
        assert_eq!(r.errors[0].code, IssueCode::SchemaViolation, "{name}");
    }
}

#[test]
fn ui_only_v2_defects_are_ignored_by_the_engine() {
    for name in ENGINE_MAY_CALCULATE {
        let (_, text, _) = fixtures("v2/invalid")
            .into_iter()
            .find(|f| f.0 == name)
            .unwrap();
        assert!(parse_system(&text).is_ok(), "{name} must parse");
    }
}

#[test]
fn version_dispatch_converts_v1_and_keeps_v2() {
    let v1_text = fixtures("valid")
        .into_iter()
        .find(|f| f.0 == "single-loop.json")
        .unwrap()
        .1;
    let converted = parse_system(&v1_text).unwrap();
    assert_eq!(converted.version, 1);
    let v1_doc = parse_v1(&v1_text).unwrap();
    assert_eq!(converted.pipes.len(), v1_doc.pipes.len());
    for (p2, p1) in converted.pipes.iter().zip(&v1_doc.pipes) {
        assert_eq!(p2.id, p1.id);
        assert_eq!(p2.a.as_ref(), Some(&p1.from), "from becomes a");
        assert_eq!(p2.b.as_ref(), Some(&p1.to), "to becomes b");
        assert!(p2.route.is_empty(), "geometry is dropped");
    }
    // A v1 document must obey the v1 rules: a v2-shaped pipe is rejected.
    let mut doc: Value = serde_json::from_str(&v1_text).unwrap();
    doc["pipes"][0] = json!({"id":"P1","a":{"id":"B1","port":"out"},"b":{"id":"C1","port":"in"}});
    assert_eq!(
        parse_system(&doc.to_string()).unwrap_err().code,
        IssueCode::SchemaViolation
    );
    // A v1-shaped pipe in a version 2 document is rejected too.
    let mut doc: Value = serde_json::from_str(&v1_text).unwrap();
    doc["version"] = json!(2);
    assert_eq!(
        parse_system(&doc.to_string()).unwrap_err().code,
        IssueCode::SchemaViolation
    );
    // Version 3 is a different document (rooms and ducts); version 5 is not
    // understood at all.
    let mut doc: Value = fixtures("v2/valid")[0].2.clone();
    doc["version"] = json!(5);
    let r = calculate_json(&doc.to_string());
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion);
    assert!(r.errors[0].message.contains("versions 1, 2, 3 and 4"));
    // Version 1.0 is the integer 1.
    let mut doc: Value = serde_json::from_str(&v1_text).unwrap();
    doc["version"] = json!(1.0);
    assert_eq!(calculate_json(&doc.to_string()).status, Status::Ok);
}

#[test]
fn coordinates_use_the_integral_rule() {
    let base = || -> Value {
        fixtures("v2/valid")
            .into_iter()
            .find(|f| f.0 == "single-loop.json")
            .unwrap()
            .2
    };
    let mut doc = base();
    doc["components"][0]["position"]["x"] = json!(3.0);
    assert!(parse_system(&doc.to_string()).is_ok(), "3.0 is 3");
    let mut doc = base();
    doc["components"][0]["position"]["x"] = json!(3.5);
    let e = parse_system(&doc.to_string()).unwrap_err();
    assert_eq!(e.code, IssueCode::SchemaViolation);
    assert!(e.message.contains("components[0]"), "{}", e.message);
    let mut doc = base();
    doc["pipes"][0]["route"][0]["y"] = json!(0.25);
    let e = parse_system(&doc.to_string()).unwrap_err();
    assert!(e.message.contains("pipes[0].route[0].y"), "{}", e.message);
}

#[test]
fn explicit_null_ends_and_unknown_fields_are_structural() {
    let mut doc: Value = fixtures("v2/valid")
        .into_iter()
        .find(|f| f.0 == "single-loop.json")
        .unwrap()
        .2;
    doc["pipes"][0]["a"] = Value::Null;
    assert_eq!(
        parse_system(&doc.to_string()).unwrap_err().code,
        IssueCode::SchemaViolation
    );
}

#[test]
fn open_end_gives_pipe_open_end_with_field_b() {
    let (_, text, _) = fixtures("v2/engine-invalid")
        .into_iter()
        .find(|f| f.0 == "open-end.json")
        .unwrap();
    let r = calculate_json(&text);
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty());
    assert_eq!(r.errors.len(), 1, "{:?}", r.errors);
    let e = &r.errors[0];
    assert_eq!(e.code, IssueCode::PipeOpenEnd);
    assert_eq!(e.object_id.as_deref(), Some("P2"));
    assert_eq!(e.field.as_deref(), Some("b"));
    assert!(
        e.message.contains("Pipe P2 has an open end"),
        "{}",
        e.message
    );
    // An omitted `a` is reported with field `a`; both open gives two issues.
    // (The object the pipe was attached at `a` now has an unpiped port. That
    // is in no connected part with an open end, so it is reported as well:
    // section 15.1 scopes the suppression to connected parts.)
    let mut doc: Value = serde_json::from_str(&text).unwrap();
    doc["pipes"][1].as_object_mut().unwrap().remove("a");
    let r = calculate_json(&doc.to_string());
    let fields: Vec<_> = r
        .errors
        .iter()
        .filter(|e| e.code == IssueCode::PipeOpenEnd)
        .map(|e| e.field.clone().unwrap())
        .collect();
    assert_eq!(fields, ["a", "b"]);
    assert!(
        r.errors
            .iter()
            .all(|e| matches!(e.code, IssueCode::PipeOpenEnd | IssueCode::PortUnconnected)),
        "{:?}",
        r.errors
    );
}

#[test]
fn every_engine_invalid_fixture_is_invalid_and_matches_the_result_schema() {
    // The exact code of each fixture is asserted in `tests/direction.rs`; here: invalid.
    let schema = result_schema();
    let fx = fixtures("v2/engine-invalid");
    assert_eq!(fx.len(), 6, "v2/engine-invalid fixture set changed");
    assert!(request_schema_v2().is_valid(&fx[0].2));
    for (name, text, value) in fx {
        assert_valid(&request_schema_v2(), &value, &name);
        let r = calculate_json(&text);
        assert_eq!(r.status, Status::Invalid, "{name}");
        assert!(r.results.is_empty(), "{name}");
        assert_valid(&schema, &serde_json::to_value(&r).unwrap(), &name);
    }
}

#[test]
fn v1_fixtures_calculate_to_the_same_numbers_as_the_v1_pipeline() {
    for (name, text, _) in fixtures("valid") {
        let via_engine = calculate_json(&text);
        let direct = fluid_engine::solve::calculate_with_max_iter(
            &parse_v1(&text).unwrap(),
            fluid_engine::solve::MAX_ITERATIONS,
        );
        assert_eq!(via_engine.status, Status::Ok, "{name}");
        assert_eq!(via_engine, direct, "{name}");
        assert_eq!(via_engine.version, 2, "{name}");
    }
}

#[test]
fn v1_and_v2_ac5_match_the_section_5_numbers_within_half_a_percent() {
    let close = |got: f64, want: f64| ((got - want) / want).abs() < 0.005;
    for (dir, file) in [
        ("valid", "ac5-parallel-coils.json"),
        ("v2/valid", "ac5-parallel-coils.json"),
        ("v2/valid", "ac5-bent.json"),
    ] {
        let (_, text, _) = fixtures(dir).into_iter().find(|f| f.0 == file).unwrap();
        let r = calculate_json(&text);
        assert_eq!(r.status, Status::Ok, "{dir}/{file}: {:?}", r.errors);
        let ObjectResult::Boiler(b) = &r.results["B1"] else {
            panic!("B1");
        };
        assert!(close(b.mass_flow_lb_hr, 8151.102), "{dir}/{file}");
        assert!(close(b.gpm, 16.7734), "{dir}/{file}");
        assert!(close(b.inlet_temp_f, 164.6938), "{dir}/{file}");
        assert!(close(b.load_btu_hr, 125000.0), "{dir}/{file}");
        let ObjectResult::Coil(c1) = &r.results["C1"] else {
            panic!("C1");
        };
        assert!(close(c1.mass_flow_lb_hr, 2994.925), "{dir}/{file}");
        let ObjectResult::Pipe(p) = &r.results["P1"] else {
            panic!("P1");
        };
        assert_eq!(p.direction, Direction::AToB);
    }
}

#[test]
fn every_v2_valid_fixture_calculates_ok() {
    // Since P2-T3 the direction solve finds every pipe's direction, so the
    // drawn-backwards fixture solves too (it was invalid in the P2-T2 bridge).
    for (name, text, _) in fixtures("v2/valid") {
        let r = calculate_json(&text);
        assert_eq!(r.status, Status::Ok, "{name}: {:?}", r.errors);
    }
}

#[test]
fn a_pipe_drawn_from_in_port_to_junction_is_no_longer_invalid_port() {
    // P2-T2 (interim bridge) rejected `C1.in` on end `a`. Either end may be
    // either port now, so the swapped pipe solves, and runs `b_to_a`.
    let mut doc: Value = fixtures("v2/valid")
        .into_iter()
        .find(|f| f.0 == "single-loop.json")
        .unwrap()
        .2;
    let pipe = doc["pipes"][1].clone();
    doc["pipes"][1] =
        json!({"id": pipe["id"], "a": pipe["b"], "b": pipe["a"], "route": pipe["route"]});
    let r = calculate_json(&doc.to_string());
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    let id = pipe["id"].as_str().unwrap();
    let ObjectResult::Pipe(p) = &r.results[id] else {
        panic!("{id}");
    };
    assert_eq!(p.direction, Direction::BToA);
}

#[test]
fn an_open_end_wins_over_other_document_errors_that_it_causes() {
    // An open end leaves a port unconnected; only the open end is reported.
    let doc: Value = fixtures("v2/engine-invalid")
        .into_iter()
        .find(|f| f.0 == "open-end.json")
        .unwrap()
        .2;
    let r = calculate_json(&doc.to_string());
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors.len(), 1, "{:?}", r.errors);
    assert_eq!(r.errors[0].code, IssueCode::PipeOpenEnd);
}

#[test]
fn every_engine_output_validates_against_the_v2_result_schema() {
    let schema = result_schema();
    for dir in [
        "valid",
        "invalid",
        "v2/valid",
        "v2/engine-invalid",
        "v2/invalid",
    ] {
        for (name, text, _) in fixtures(dir) {
            let out = serde_json::to_value(calculate_json(&text)).unwrap();
            assert_valid(&schema, &out, &format!("{dir}/{name}"));
        }
    }
}

#[test]
fn v2_result_fixtures_pass_the_v2_result_schema_and_the_rust_types() {
    let schema = result_schema();
    for (name, text, value) in fixtures("v2/results") {
        assert_valid(&schema, &value, &name);
        let parsed: CalculationResult = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed.version, 2, "{name}");
        assert!(json_eq(&value, &serde_json::to_value(&parsed).unwrap()));
    }
    // The v1 result fixtures are still valid against the frozen v1 schema.
    let v1 = validator("calculation-result.v1.schema.json");
    for (name, _, value) in fixtures("results") {
        assert_valid(&v1, &value, &name);
    }
}
