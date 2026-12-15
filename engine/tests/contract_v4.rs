//! Contract v4 tests (V2.1.1-T4, `docs/PLAN.md` 70.1 and 71.4): the version 4
//! request and result schemas, the engine's version 4 parse, and the promise
//! of L83: a version 3 drawing converted to version 4 (70.1.2) calculates to
//! the same bytes, apart from `"version": 3` becoming `4`.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use fluid_engine::drawing::{CoilParamsV4, ComponentV4, parse_drawing_v4};
use fluid_engine::result::{CalculationResult, IssueCode, Status};
use jsonschema::Validator;
use serde_json::{Value, json};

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
    validator("system-description.v4.schema.json")
}

fn result_schema() -> Validator {
    validator("calculation-result.v4.schema.json")
}

/// `(file name, raw text, parsed JSON)` for every `*.json` in `schema/examples/<dir>`.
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

fn fixture(path: &str) -> Value {
    read_json(&schema_dir().join("examples").join(path))
}

fn names(fx: &[(String, String, Value)]) -> BTreeSet<String> {
    fx.iter().map(|f| f.0.clone()).collect()
}

/// JSON equality that treats `100` and `100.0` as the same number.
fn json_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(p), Some(q)) => p == q,
            _ => x == y,
        },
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

/// The migration of `docs/PLAN.md` 70.1.2, version 3 to version 4, on JSON:
/// signed loads (heating is negative), no `mode`, and no `airside` on a Direct
/// load coil.
fn to_v4(v3: &Value) -> Value {
    fn signed(p: &mut Value) {
        let mode = p.as_object_mut().unwrap().remove("mode").unwrap();
        let q = p["load_btu_hr"].as_f64().unwrap();
        let q = if mode == "heating" { -q } else { q };
        p["load_btu_hr"] = if q.fract() == 0.0 && q.abs() < 1e15 {
            json!(q as i64)
        } else {
            json!(q)
        };
    }
    let mut d = v3.clone();
    d["version"] = json!(4);
    for c in d["components"].as_array_mut().unwrap() {
        if c["type"] != "coil" {
            continue;
        }
        if c["parameters"]["coil_type"] == "direct_load" {
            signed(&mut c["parameters"]);
            c.as_object_mut().unwrap().remove("airside");
        } else {
            c["parameters"].as_object_mut().unwrap().remove("mode");
        }
    }
    for r in d["rooms"].as_array_mut().unwrap() {
        signed(&mut r["parameters"]);
    }
    d
}

/// Equal JSON, numbers within a relative 1e-9.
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

/// The pretty text of a calculation, as the result fixtures store it.
fn pretty(text: &str) -> String {
    serde_json::to_string_pretty(&calculate_json(text)).unwrap()
}

fn run(doc: &Value) -> CalculationResult {
    calculate_json(&doc.to_string())
}

fn coil_mut<'a>(d: &'a mut Value, kind: &str) -> &'a mut Value {
    d["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["type"] == "coil" && c["parameters"]["coil_type"] == kind)
        .unwrap()
}

// ---------------------------------------------------------- criterion 1

#[test]
fn required_v4_fixtures_exist() {
    let valid = names(&fixtures("v4/valid"));
    for want in [
        "ac5-two-rooms.json",
        "rc-s.json",
        "water-only.json",
        "coil-without-airside.json",
        "coil-without-position.json",
    ] {
        assert!(valid.contains(want), "missing v4 valid fixture {want}");
    }
    let engine_invalid = names(&fixtures("v4/engine-invalid"));
    for want in [
        "self-connected-pipe.json",
        "room-load-zero.json",
        "air-coil-unplaced-airside.json",
        "coil-unplaced-water.json",
    ] {
        assert!(engine_invalid.contains(want), "missing {want}");
    }
    assert!(!fixtures("v4/invalid").is_empty());
    assert!(!fixtures("v4/results").is_empty());
}

#[test]
fn the_v4_schemas_are_valid_closed_and_say_version_4() {
    let schema = read_json(&schema_dir().join("system-description.v4.schema.json"));
    assert_eq!(schema["properties"]["version"]["const"], 4);
    assert_eq!(schema["additionalProperties"], false);
    assert!(schema["$defs"].get("mode").is_none(), "no mode definition");
    for (name, def) in schema["$defs"].as_object().unwrap() {
        if def["type"] == "object" && def.get("properties").is_some() {
            assert_eq!(def["additionalProperties"], false, "{name} must be closed");
            assert!(def["properties"].get("mode").is_none(), "{name} has mode");
        }
    }
    let coil = &schema["$defs"]["coil"];
    let req: Vec<&str> = coil["required"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(req, ["id", "type", "parameters"]);
    let result = read_json(&schema_dir().join("calculation-result.v4.schema.json"));
    assert_eq!(result["properties"]["version"]["const"], 4);
    let text = serde_json::to_string(&schema).unwrap();
    assert!(text.contains("positive = heat added to the fluid flowing through"));
}

#[test]
fn every_valid_and_engine_invalid_v4_fixture_passes_the_schema_and_parses() {
    let schema = request_schema();
    for dir in ["v4/valid", "v4/engine-invalid"] {
        for (name, text, value) in fixtures(dir) {
            if let Err(e) = schema.validate(&value) {
                panic!("{dir}/{name} should pass the v4 schema: {e}");
            }
            let d =
                parse_drawing_v4(&text).unwrap_or_else(|i| panic!("{dir}/{name}: {}", i.message));
            assert_eq!(d.version, 4, "{name}");
        }
    }
}

#[test]
fn every_invalid_v4_fixture_fails_the_schema_and_is_never_calculated() {
    let schema = request_schema();
    for (name, text, value) in fixtures("v4/invalid") {
        assert!(!schema.is_valid(&value), "{name} must fail the v4 schema");
        let r = calculate_json(&text);
        // As in v3, the engine does not read a route, so that drawing calculates.
        if name == "duct-route-one-point.json" {
            assert_eq!(r.status, Status::Ok, "{name}");
            continue;
        }
        assert_eq!(r.status, Status::Invalid, "{name}");
        assert!(r.results.is_empty(), "{name}");
        assert!(!r.errors.is_empty(), "{name}");
    }
}

#[test]
fn every_v4_result_fixture_passes_the_v4_result_schema_and_the_rust_types() {
    let schema = result_schema();
    for (name, _text, value) in fixtures("v4/results") {
        if let Err(e) = schema.validate(&value) {
            panic!("{name} should pass the v4 result schema: {e}");
        }
        let r: CalculationResult =
            serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(r.version, 4, "{name}");
        assert!(
            json_eq(&value, &serde_json::to_value(&r).unwrap()),
            "{name}"
        );
    }
}

#[test]
fn v4_results_are_what_the_engine_returns_for_the_v4_valid_fixtures() {
    for (name, text, value) in fixtures("v4/results") {
        let stem = name.strip_suffix(".result.json").unwrap();
        let path = schema_dir().join(format!("examples/v4/valid/{stem}.json"));
        if !path.exists() {
            continue; // a shape example with no request (air-kinds-shape)
        }
        let req = fs::read_to_string(path).unwrap();
        // Parsed compare with a tolerance: floats differ in the last digits
        // across platforms, and Windows checks files out with CRLF.
        let got = serde_json::to_value(calculate_json(&req)).unwrap();
        let want: Value = serde_json::from_str(&text).unwrap();
        assert_close(&got, &want, &name);
        assert_eq!(value["version"], 4);
    }
}

// ---------------------------------------------------------- criterion 2

#[test]
fn v4_fixtures_are_the_conversion_of_every_v3_fixture() {
    // valid and engine-invalid convert one to one; invalid ones that stop being
    // invalid in v4 moved (room-load-zero, coil-without-airside) or are new.
    for dir in ["valid", "engine-invalid"] {
        for (name, _t, v3) in fixtures(&format!("v3/{dir}")) {
            let want = to_v4(&v3);
            let got = fixture(&format!("v4/{dir}/{name}"));
            assert!(
                json_eq(&want, &got),
                "v4/{dir}/{name} is not the conversion"
            );
        }
    }
    assert!(json_eq(
        &to_v4(&fixture("v3/invalid/room-load-zero.json")),
        &fixture("v4/engine-invalid/room-load-zero.json")
    ));
    assert!(json_eq(
        &to_v4(&fixture("v3/invalid/coil-without-airside.json")),
        &fixture("v4/valid/coil-without-airside.json")
    ));
}

#[test]
fn every_v3_fixture_converted_to_v4_gives_the_v3_bytes_but_the_version() {
    let mut count = 0;
    for dir in ["valid", "engine-invalid"] {
        for (name, text, v3) in fixtures(&format!("v3/{dir}")) {
            let v4 = to_v4(&v3);
            let want = pretty(&text).replacen("\"version\": 3", "\"version\": 4", 1);
            let got = pretty(&v4.to_string());
            assert_eq!(want, got, "{dir}/{name}");
            count += 1;
        }
    }
    // The v3 result fixtures convert too.
    for (name, text, _v) in fixtures("v3/results") {
        let want = text.replacen("\"version\": 3", "\"version\": 4", 1);
        let got = fs::read_to_string(schema_dir().join("examples/v4/results").join(&name)).unwrap();
        assert_eq!(
            want.replace("\r\n", "\n"),
            got.replace("\r\n", "\n"),
            "results/{name}"
        );
        count += 1;
    }
    assert!(count >= 40, "only {count} fixtures compared");
}

/// Masks the serde location ` at line N column M` in a message: converting a
/// v3 document to v4 deletes the `mode` lines, so the location moves.
fn mask_location(msg: &str) -> String {
    let key = " at line ";
    let Some(i) = msg.find(key) else {
        return msg.to_owned();
    };
    let rest = &msg[i + key.len()..];
    let digits = |s: &str| s.chars().take_while(char::is_ascii_digit).count();
    let n = digits(rest);
    let after = &rest[n..];
    let col = " column ";
    if n == 0 || !after.starts_with(col) {
        return msg.to_owned();
    }
    let m = digits(&after[col.len()..]);
    if m == 0 {
        return msg.to_owned();
    }
    format!(
        "{} at line N column M{}",
        &msg[..i],
        &after[col.len() + m..]
    )
}

/// The result of a calculation serialized to a JSON string (in memory, so no
/// line-ending dependence), with `version` and the serde locations masked.
/// A v3 and a v4 answer compare as bytes, not as `Value`s: `Value` equality
/// treats `0.0` and `-0.0` as equal, the serialized text does not.
fn normalised(text: &str, want: u64, what: &str) -> String {
    let mut v = serde_json::to_value(calculate_json(text)).unwrap();
    assert_eq!(v["version"], want, "{what}: raw result version");
    v["version"] = json!(0);
    if let Some(errors) = v["errors"].as_array_mut() {
        for e in errors {
            // Only a serde location can move; every other message is exact.
            if e["code"] == "schema_violation"
                && let Some(m) = e["message"].as_str()
            {
                e["message"] = json!(mask_location(m));
            }
        }
    }
    serde_json::to_string(&v).unwrap()
}

#[test]
fn byte_comparison_tells_negative_zero_from_zero() {
    let (a, b) = (json!({"x": 0.0}), json!({"x": -0.0}));
    assert_eq!(a, b, "Value equality cannot tell them apart");
    assert_ne!(
        serde_json::to_string(&a).unwrap(),
        serde_json::to_string(&b).unwrap()
    );
}

/// `(status, code, field, message)`; an empty code means no error and an
/// empty field means the issue names none.
type Outcome = (&'static str, &'static str, &'static str, &'static str);

/// Checks one calculation: raw result version, status and, when `code` is not
/// empty, exactly one error with that code, field and masked message.
fn check_outcome(text: &str, version: u64, want: &Outcome, what: &str) {
    let got = serde_json::to_value(calculate_json(text)).unwrap();
    let (status, code, field, message) = *want;
    assert_eq!(got["version"], version, "{what}: raw result version");
    assert_eq!(got["status"], status, "{what}");
    let errors = got["errors"].as_array().unwrap();
    if code.is_empty() {
        assert!(errors.is_empty(), "{what}: {errors:?}");
        return;
    }
    assert_eq!(errors.len(), 1, "{what}: {errors:?}");
    assert_eq!(errors[0]["code"], code, "{what}");
    if field.is_empty() {
        assert!(errors[0]["field"].is_null(), "{what}");
    } else {
        assert_eq!(errors[0]["field"], field, "{what}");
    }
    let msg = errors[0]["message"].as_str().unwrap();
    let msg = if code == "schema_violation" {
        mask_location(msg)
    } else {
        msg.to_owned()
    };
    assert_eq!(msg, message, "{what}");
}

/// `(v3 file, v4 file, expected v3 outcome, expected v4 outcome)`.
type Exception = (&'static str, &'static str, Outcome, Outcome);

/// The four v3 fixtures whose v4 outcome changes on purpose (70.1.1): each
/// has the v4 file that shows it, the legacy v3 outcome and the pinned v4
/// outcome.
const EXCEPTIONS: [Exception; 4] = [
    EXC_AIR_SIDE_UNKNOWN_FIELD,
    EXC_DIRECT_LOAD_WITH_AIR_FIELD,
    EXC_COIL_WITHOUT_AIRSIDE,
    EXC_ROOM_LOAD_ZERO,
];
const EXC_AIR_SIDE_UNKNOWN_FIELD: Exception = (
    "v3/invalid/air-side-unknown-field.json",
    "v4/invalid/air-side-unknown-field.json",
    (
        "invalid",
        "schema_violation",
        "",
        "The system description is not valid at `components[1]`: `parameters.face_area`: unknown field `face_area`, expected one of `mode`, `leaving_air_temp_f`, `nominal`, `configuration`, `r_nominal`, `n_w`, `n_a`, `max_water_gpm` at line N column M. Fix that field and try again.",
    ),
    (
        "invalid",
        "schema_violation",
        "",
        "The system description is not valid at `components[1]`: `parameters.face_area`: unknown field `face_area`, expected one of `leaving_air_temp_f`, `nominal`, `configuration`, `r_nominal`, `n_w`, `n_a`, `max_water_gpm` at line N column M. Fix that field and try again.",
    ),
);
const EXC_DIRECT_LOAD_WITH_AIR_FIELD: Exception = (
    "v3/invalid/direct-load-with-air-field.json",
    "v4/invalid/direct-load-with-air-field.json",
    (
        "invalid",
        "schema_violation",
        "",
        "The system description is not valid at `components[1]`: `parameters.max_water_gpm`: unknown field `max_water_gpm`, expected one of `load_btu_hr`, `dt_f`, `mode` at line N column M. Fix that field and try again.",
    ),
    (
        "invalid",
        "schema_violation",
        "",
        "The system description is not valid at `components[1]`: `parameters.max_water_gpm`: unknown field `max_water_gpm`, expected `load_btu_hr` or `dt_f` at line N column M. Fix that field and try again.",
    ),
);
const EXC_COIL_WITHOUT_AIRSIDE: Exception = (
    "v3/invalid/coil-without-airside.json",
    "v4/valid/coil-without-airside.json",
    (
        "invalid",
        "schema_violation",
        "",
        "The system description is not valid at `components[1]`: missing field `airside` at line N column M. Fix that field and try again.",
    ),
    ("ok", "", "", ""),
);
const EXC_ROOM_LOAD_ZERO: Exception = (
    "v3/invalid/room-load-zero.json",
    "v4/engine-invalid/room-load-zero.json",
    (
        "invalid",
        "invalid_parameter",
        "parameters.load_btu_hr",
        "Room R1: load must be a number greater than 0 BTU/hr (got 0). Enter a positive load.",
    ),
    (
        "invalid",
        "invalid_parameter",
        "parameters.load_btu_hr",
        "Room R1: load must not be zero. Enter a positive load to add heat or a negative load to remove it.",
    ),
);

#[test]
fn every_v3_fixture_has_a_v4_counterpart_with_the_same_answer_or_a_listed_exception() {
    let mut paired = 0;
    let mut excepted = 0;
    for dir in ["valid", "engine-invalid", "invalid"] {
        for (name, text3, _v3) in fixtures(&format!("v3/{dir}")) {
            let v3_rel = format!("v3/{dir}/{name}");
            if let Some(x) = EXCEPTIONS.iter().find(|x| x.0 == v3_rel) {
                // The v3 side is calculated too: its legacy outcome sits next
                // to the pinned v4 outcome.
                check_outcome(&text3, 3, &x.2, &format!("{v3_rel} (v3 side)"));
                let text4 = fs::read_to_string(schema_dir().join("examples").join(x.1))
                    .unwrap_or_else(|e| panic!("{}: {e}", x.1));
                check_outcome(&text4, 4, &x.3, &format!("{} (v4 side)", x.1));
                excepted += 1;
                continue;
            }
            let v4_path = schema_dir().join("examples/v4").join(dir).join(&name);
            assert!(
                v4_path.exists(),
                "{v3_rel} has no v4 counterpart and is not a listed exception"
            );
            let text4 = fs::read_to_string(&v4_path).unwrap();
            // The bad-version-2 control is refused as version 2 on both sides.
            let (w3, w4) = if name == "bad-version-2.json" {
                (2, 2)
            } else {
                (3, 4)
            };
            assert_eq!(
                normalised(&text3, w3, &v3_rel),
                normalised(&text4, w4, &format!("v4/{dir}/{name}")),
                "{v3_rel} and its v4 counterpart differ"
            );
            paired += 1;
        }
    }
    assert_eq!(excepted, EXCEPTIONS.len());
    assert!(paired >= 60, "only {paired} v3 fixtures paired");
}

#[test]
fn schema_valid_v3_invalid_fixtures_that_stay_invalid_keep_their_errors() {
    // Value errors the schema refuses in both versions give the same errors.
    for name in [
        "direct-load-dt-zero.json",
        "air-side-nominal-capacity-zero.json",
        "air-side-r-nominal-above-one.json",
        "air-side-setpoint-too-hot.json",
        "max-water-gpm-zero.json",
    ] {
        let v3 = fixture(&format!("v3/invalid/{name}"));
        let want = pretty(&v3.to_string()).replacen("\"version\": 3", "\"version\": 4", 1);
        let got = pretty(&to_v4(&v3).to_string());
        assert_eq!(want, got, "{name}");
    }
}

// ---------------------------------------------------------- criterion 3

#[test]
fn a_coil_without_position_or_airside_parses_and_calculates() {
    let d = parse_drawing_v4(&fixture("v4/valid/coil-without-position.json").to_string()).unwrap();
    let coil = d
        .components
        .iter()
        .find_map(|c| match c {
            ComponentV4::Coil(k) => Some(k),
            _ => None,
        })
        .unwrap();
    assert!(coil.position.is_none());
    assert_eq!(
        run(&fixture("v4/valid/coil-without-position.json")).status,
        Status::Ok
    );
    // Air side coil without airside parses (the fixture is the migrated v3
    // "coil-without-airside" document).
    let doc = fixture("v4/valid/rc-s.json");
    let mut doc = doc;
    coil_mut(&mut doc, "air_side")
        .as_object_mut()
        .unwrap()
        .remove("airside");
    assert!(request_schema().is_valid(&doc));
    assert!(parse_drawing_v4(&doc.to_string()).is_ok());
}

#[test]
fn unplaced_in_airside_gives_coil_no_air_flow() {
    let r = run(&fixture("v4/engine-invalid/air-coil-unplaced-airside.json"));
    assert_eq!(r.status, Status::Invalid);
    assert!(!r.errors.is_empty());
    assert!(r.errors.iter().all(|e| e.code == IssueCode::CoilNoAirFlow));
    assert_eq!(r.version, 4);
}

#[test]
fn unplaced_in_water_gives_the_water_side_errors_of_a_coil_without_pipes() {
    let r = run(&fixture("v4/engine-invalid/coil-unplaced-water.json"));
    assert_eq!(r.status, Status::Invalid);
    let on_c1: Vec<_> = r
        .errors
        .iter()
        .filter(|e| e.object_id.as_deref() == Some("C1"))
        .collect();
    assert_eq!(on_c1.len(), 2);
    assert!(on_c1.iter().all(|e| e.code == IssueCode::PortUnconnected));
    // The same errors as the v3 document without the coil's pipes.
    let v3 = fixture("v3/valid/water-only.json");
    let mut v3 = v3;
    let id = coil_mut(&mut v3, "direct_load")["id"].clone();
    v3["pipes"]
        .as_array_mut()
        .unwrap()
        .retain(|p| p["a"]["id"] != id && p["b"]["id"] != id);
    let want = pretty(&v3.to_string()).replacen("\"version\": 3", "\"version\": 4", 1);
    assert_eq!(
        want,
        pretty(&fixture("v4/engine-invalid/coil-unplaced-water.json").to_string())
    );
}

#[test]
fn a_direct_load_coil_with_airside_is_a_schema_violation_in_schema_and_engine() {
    let doc = fixture("v4/invalid/direct-load-with-airside.json");
    assert!(!request_schema().is_valid(&doc));
    let r = run(&doc);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
    assert!(
        r.errors[0].message.contains("airside"),
        "{}",
        r.errors[0].message
    );
    // An Air side coil may have it.
    let mut ok = fixture("v4/valid/rc-s.json");
    assert!(coil_mut(&mut ok, "air_side").get("airside").is_some());
    assert!(request_schema().is_valid(&ok));
    assert_eq!(run(&ok).status, Status::Ok);
}

// ---------------------------------------------------------- criterion 4

#[test]
fn any_mode_field_is_a_schema_violation_naming_it() {
    for name in [
        "direct-load-with-mode",
        "air-side-with-mode",
        "room-with-mode",
    ] {
        let doc = fixture(&format!("v4/invalid/{name}.json"));
        assert!(!request_schema().is_valid(&doc), "{name}");
        let r = run(&doc);
        assert_eq!(r.status, Status::Invalid, "{name}");
        assert_eq!(r.errors.len(), 1, "{name}");
        assert_eq!(r.errors[0].code, IssueCode::SchemaViolation, "{name}");
        assert!(
            r.errors[0].message.contains("`mode`"),
            "{name}: {}",
            r.errors[0].message
        );
        assert_eq!(r.version, 4);
    }
}

// ---------------------------------------------------------- criterion 5

#[test]
fn direct_load_zero_is_refused_by_the_schema_and_by_the_engine() {
    let doc = fixture("v4/invalid/direct-load-load-zero.json");
    assert!(!request_schema().is_valid(&doc));
    let r = run(&doc);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::InvalidParameter);
    assert_eq!(r.errors[0].object_id.as_deref(), Some("C1"));
    assert_eq!(r.errors[0].field.as_deref(), Some("parameters.load_btu_hr"));
    // Negative and positive are fine.
    for q in [-60000, 60000] {
        let mut ok = fixture("v4/valid/water-only.json");
        coil_mut(&mut ok, "direct_load")["parameters"]["load_btu_hr"] = json!(q);
        assert!(request_schema().is_valid(&ok), "{q}");
    }
}

#[test]
fn a_calculated_room_with_load_zero_is_schema_valid_and_refused_by_the_engine() {
    let doc = fixture("v4/engine-invalid/room-load-zero.json");
    assert!(request_schema().is_valid(&doc));
    let r = run(&doc);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::InvalidParameter);
    assert_eq!(r.errors[0].object_id.as_deref(), Some("R1"));
    assert_eq!(r.errors[0].field.as_deref(), Some("parameters.load_btu_hr"));
}

#[test]
fn signed_room_loads_give_the_v3_cooling_and_heating_answers() {
    // rc-s has cooling rooms; flipping a room to a negative load in v4 equals
    // flipping its v3 mode to heating (same bytes but the version).
    let v3 = fixture("v3/valid/rc-s.json");
    let mut v3h = v3.clone();
    v3h["rooms"][0]["parameters"]["mode"] = json!("heating");
    let mut v4 = to_v4(&v3);
    let q = v4["rooms"][0]["parameters"]["load_btu_hr"]
        .as_f64()
        .unwrap();
    v4["rooms"][0]["parameters"]["load_btu_hr"] = json!(-q);
    assert_eq!(
        pretty(&v3h.to_string()).replacen("\"version\": 3", "\"version\": 4", 1),
        pretty(&v4.to_string())
    );
}

// ---------------------------------------------------------- criterion 6

#[test]
fn version_5_is_unsupported_with_the_new_text() {
    let mut doc = fixture("v4/valid/rc-s.json");
    doc["version"] = json!(5);
    let r = run(&doc);
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion);
    assert_eq!(
        r.errors[0].message,
        "This engine understands system description versions 1, 2, 3 and 4, but the document says version 5. Set `version` to 4."
    );
    // Versions 1, 2 and 3 with a wrong number get the same text.
    for v in [0, 6, 99] {
        let mut doc = fixture("v4/valid/rc-s.json");
        doc["version"] = json!(v);
        let r = run(&doc);
        assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion, "{v}");
        assert!(r.errors[0].message.contains("versions 1, 2, 3 and 4"));
    }
}

#[test]
fn a_v3_document_without_a_mode_is_a_v3_schema_violation() {
    let r = run(&fixture("v4/invalid/version-3-with-v4-shape.json"));
    assert_eq!(r.version, 3);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
    assert!(r.errors[0].message.contains("mode"));
}

// ---------------------------------------------------------- self-connected pipe

#[test]
fn a_pipe_from_a_component_to_itself_is_pinned_as_invalid_pipe() {
    // Owner request: pin today's answer so a later change shows up. No
    // NOTICE_SELF exists; the engine refuses the pipe with `invalid_pipe`.
    let r = run(&fixture("v4/engine-invalid/self-connected-pipe.json"));
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.version, 4);
    assert!(r.results.is_empty());
    assert!(r.warnings.is_empty());
    assert_eq!(r.errors.len(), 1);
    let e = &r.errors[0];
    assert_eq!(e.code, IssueCode::InvalidPipe);
    assert_eq!(e.object_id.as_deref(), Some("PSELF"));
    assert_eq!(
        e.message,
        "Pipe PSELF: both of its ends are on `B1`. Connect the pipe to two different objects."
    );
}

// ---------------------------------------------------------- AC5 with two rooms

#[test]
fn ac5_two_rooms_calculates_with_an_air_side_coil_serving_both_rooms() {
    let r = run(&fixture("v4/valid/ac5-two-rooms.json"));
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    assert_eq!(r.version, 4);
    for id in ["R1", "R2", "C1", "C2", "C3", "CH1"] {
        assert!(r.results.contains_key(id), "{id}");
    }
}

// ---------------------------------------------------------- model shape

#[test]
fn the_v4_model_keeps_signed_loads_as_entered() {
    let d = parse_drawing_v4(&fixture("v4/valid/ac5-parallel-coils.json").to_string()).unwrap();
    let loads: Vec<f64> = d
        .components
        .iter()
        .filter_map(|c| match c {
            ComponentV4::Coil(k) => match &k.parameters {
                CoilParamsV4::DirectLoad(p) => Some(p.load_btu_hr),
                CoilParamsV4::AirSide(_) => None,
            },
            _ => None,
        })
        .collect();
    assert_eq!(loads, [-60000.0, -40000.0, -25000.0]);
    let back = serde_json::to_value(&d).unwrap();
    assert!(json_eq(&back, &fixture("v4/valid/ac5-parallel-coils.json")));
}
