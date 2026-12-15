//! Contract v3 tests (V2.1-T4, `docs/PLAN.md` section 59): the version 3
//! request and result schemas, the Rust model, the six new issue codes, the
//! compatibility of v1/v2 drawings and the interim calculation.
//!
//! Every `schema/examples/v3/**` fixture is checked against the JSON Schema and
//! against the serde model, so drift between the two shows up as a failing
//! test. The golden files and `golden.rs` are not touched.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::drawing::{
    AirflowMode, CoilParams, Component, Configuration, Drawing, parse_drawing,
};
use fluid_engine::result::{
    AirSideCoilResult, AirSideResult, CalculationResult, ComponentResult, Direction,
    DuctJunctionResult, DuctResult, IssueCode, ObjectResult, RoomResult, Severity, Status,
};
use fluid_engine::{calculate, calculate_json, parse_system};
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
    validator("system-description.v3.schema.json")
}

fn result_schema() -> Validator {
    validator("calculation-result.v3.schema.json")
}

/// `(file name, raw text, parsed JSON)` for every `*.json` in
/// `schema/examples/<dir>`, sorted by name.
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

fn fixture(path: &str) -> (String, Value) {
    let text = fs::read_to_string(schema_dir().join("examples").join(path))
        .unwrap_or_else(|e| panic!("{path}: {e}"));
    let value = serde_json::from_str(&text).unwrap();
    (text, value)
}

fn names(fx: &[(String, String, Value)]) -> BTreeSet<String> {
    fx.iter().map(|f| f.0.clone()).collect()
}

/// Relative tolerance for numbers on Windows only, the same rule and value as
/// `golden.rs` (the Windows C runtime rounds the last bits differently).
const WINDOWS_TOLERANCE_REL: f64 = 1e-12;

/// Number equality: exact, except on Windows where `WINDOWS_TOLERANCE_REL` applies.
fn numbers_eq(x: f64, y: f64) -> bool {
    if cfg!(windows) {
        (y - x).abs() <= WINDOWS_TOLERANCE_REL * x.abs().max(y.abs()).max(1.0)
    } else {
        x == y
    }
}

/// JSON equality that treats `100` and `100.0` as the same number.
fn json_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(p), Some(q)) => numbers_eq(p, q),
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

/// Invalid fixtures that the schema refuses on a value rule but the Rust model
/// still parses (the engine then reports them per object, like `dt-zero` in
/// v1 and v2). Every other invalid fixture is structural.
const VALUE_INVALID: &[&str] = &[
    "air-side-nominal-capacity-zero.json",
    "air-side-r-nominal-above-one.json",
    "air-side-setpoint-too-hot.json",
    "bad-version-2.json",
    "direct-load-dt-zero.json",
    "duct-route-one-point.json",
    "max-water-gpm-negative.json",
    "max-water-gpm-zero.json",
    "room-load-zero.json",
    "room-airflow-cfm-zero.json",
];

fn coil_params<'a>(d: &'a mut Value, id: &str) -> &'a mut Value {
    d["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == id)
        .unwrap()
        .get_mut("parameters")
        .unwrap()
}

fn error_on<'a>(
    r: &'a CalculationResult,
    code: IssueCode,
    id: &str,
) -> Vec<&'a fluid_engine::result::Issue> {
    r.errors
        .iter()
        .filter(|e| e.code == code && e.object_id.as_deref() == Some(id))
        .collect()
}

// ------------------------------------------------------------ AC1: schemas

#[test]
fn required_v3_fixtures_exist() {
    let valid = names(&fixtures("v3/valid"));
    for want in [
        "rc-s.json",
        "rc-s-max-water.json",
        "water-only.json",
        "ac5-parallel-coils.json",
    ] {
        assert!(valid.contains(want), "missing v3 valid fixture {want}");
    }
    let invalid = names(&fixtures("v3/invalid"));
    for want in [
        "max-water-gpm-zero.json",
        "max-water-gpm-negative.json",
        "max-water-gpm-null.json",
        "missing-rooms.json",
        "coil-without-airside.json",
        "unknown-coil-type.json",
    ] {
        assert!(invalid.contains(want), "missing v3 invalid fixture {want}");
    }
    assert!(!fixtures("v3/engine-invalid").is_empty());
    assert!(!fixtures("v3/results").is_empty());
}

#[test]
fn the_request_schema_is_itself_valid_and_closed() {
    let schema = read_json(&schema_dir().join("system-description.v3.schema.json"));
    assert_eq!(schema["properties"]["version"]["const"], 3);
    assert_eq!(schema["additionalProperties"], false);
    for k in ["rooms", "duct_nodes", "ducts"] {
        assert!(
            schema["required"].as_array().unwrap().contains(&json!(k)),
            "{k} must be required"
        );
    }
    // Every object definition is closed.
    for (name, def) in schema["$defs"].as_object().unwrap() {
        if def["type"] == "object" && def.get("properties").is_some() {
            assert_eq!(def["additionalProperties"], false, "{name} must be closed");
        }
    }
}

#[test]
fn every_valid_and_engine_invalid_fixture_passes_the_request_schema_and_parses() {
    let schema = request_schema();
    for dir in ["v3/valid", "v3/engine-invalid"] {
        for (name, text, value) in fixtures(dir) {
            if let Err(e) = schema.validate(&value) {
                panic!("{dir}/{name} should pass the v3 schema: {e}");
            }
            let d = parse_drawing(&text).unwrap_or_else(|i| panic!("{dir}/{name}: {}", i.message));
            assert_eq!(d.version, 3, "{name}");
        }
    }
}

#[test]
fn every_invalid_fixture_fails_the_schema_and_the_model_accepts_exactly_the_schema_valid_set() {
    let schema = request_schema();
    let invalid = fixtures("v3/invalid");
    for v in VALUE_INVALID {
        assert!(
            names(&invalid).contains(*v),
            "VALUE_INVALID lists missing {v}"
        );
    }
    for (name, text, value) in invalid {
        assert!(!schema.is_valid(&value), "{name} must fail the v3 schema");
        let parsed = parse_drawing(&text);
        if VALUE_INVALID.contains(&name.as_str()) {
            assert!(parsed.is_ok(), "{name} is a value error: it must parse");
        } else {
            let issue = parsed.expect_err(&name);
            assert_eq!(issue.code, IssueCode::SchemaViolation, "{name}");
            assert_eq!(issue.object_id, None, "{name}");
            assert!(
                issue.message.contains("not valid"),
                "{name}: {}",
                issue.message
            );
        }
        // Whatever the shape, the engine never calculates it, with one
        // exception: the engine does not read a route (the drawing's geometry
        // is the UI's, as in v2), so a drawing whose only fault is a route
        // calculates. Until V2.1-T7 the interim error hid this.
        let r = calculate_json(&text);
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
fn serde_round_trip_of_every_valid_fixture_is_lossless() {
    for dir in ["v3/valid", "v3/engine-invalid"] {
        for (name, text, value) in fixtures(dir) {
            let d = parse_drawing(&text).unwrap();
            let back = serde_json::to_value(&d).unwrap();
            assert!(
                json_eq(&value, &back),
                "{dir}/{name}: serialized form differs"
            );
            let again = parse_drawing(&serde_json::to_string(&d).unwrap()).unwrap();
            assert_eq!(d, again, "{name}");
        }
    }
}

#[test]
fn the_rc_s_fixture_holds_the_reference_inputs() {
    let (text, _) = fixture("v3/valid/rc-s.json");
    let d = parse_drawing(&text).unwrap();
    assert_eq!(d.rooms.len(), 3);
    assert_eq!(d.duct_nodes.len(), 2);
    assert_eq!(d.ducts.len(), 8);
    let mut coils = Vec::new();
    for c in &d.components {
        if let Component::Coil(k) = c {
            let CoilParams::AirSide(a) = &k.parameters else {
                panic!("{} is not an Air side coil", k.id)
            };
            assert_eq!(a.max_water_gpm, None, "RC-S sets no maximum water flow");
            coils.push((
                k.id.clone(),
                a.nominal.capacity_btu_hr,
                a.nominal.water_gpm,
                a.nominal.air_cfm,
                a.leaving_air_temp_f,
                a.configuration,
            ));
        }
    }
    assert_eq!(
        coils,
        [
            (
                "C1".to_owned(),
                60000.0,
                12.0,
                2500.0,
                55.0,
                Configuration::CounterFlow
            ),
            (
                "C2".to_owned(),
                40000.0,
                8.0,
                1800.0,
                56.0,
                Configuration::CrossFlowUnmixed
            ),
        ]
    );
    let loads: Vec<_> = d
        .rooms
        .iter()
        .map(|r| (r.parameters.load_btu_hr, r.parameters.setpoint_f))
        .collect();
    assert_eq!(loads, [(24000.0, 75.0), (12000.0, 72.0), (20000.0, 74.0)]);
}

#[test]
fn every_result_fixture_passes_the_v3_result_schema_and_the_rust_types() {
    let schema = result_schema();
    for (name, _text, value) in fixtures("v3/results") {
        if let Err(e) = schema.validate(&value) {
            panic!("{name} should pass the v3 result schema: {e}");
        }
        let r: CalculationResult =
            serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(r.version, 3, "{name}");
        let back = serde_json::to_value(&r).unwrap();
        assert!(json_eq(&value, &back), "{name}: serialized form differs");
    }
}

#[test]
fn the_air_kinds_example_reads_back_as_the_new_result_variants() {
    let (text, _) = fixture("v3/results/air-kinds-shape.result.json");
    let r: CalculationResult = serde_json::from_str(&text).unwrap();
    assert!(matches!(r.results["C1"], ObjectResult::AirSideCoil(_)));
    assert!(matches!(r.results["R1"], ObjectResult::Room(_)));
    assert!(matches!(r.results["DJ1"], ObjectResult::DuctJunction(_)));
    assert!(matches!(r.results["D1"], ObjectResult::Duct(_)));
    assert!(matches!(r.results["CH1"], ObjectResult::Chiller(_)));
}

#[test]
fn result_schema_accepts_a_built_result_of_every_new_kind_and_v2_rejects_them() {
    let water = ComponentResult {
        mass_flow_lb_hr: 3334.0,
        gpm: 6.66,
        inlet_temp_f: 44.0,
        outlet_temp_f: 54.8,
        load_btu_hr: 36000.0,
    };
    let mut results = std::collections::BTreeMap::new();
    results.insert("C1".to_owned(), ObjectResult::Coil(water.clone()));
    results.insert(
        "C2".to_owned(),
        ObjectResult::AirSideCoil(AirSideCoilResult {
            water,
            air_side: AirSideResult {
                air_mass_flow_lb_hr: 7931.9,
                air_cfm: 1778.3,
                entering_air_temp_f: 73.9,
                leaving_air_temp_f: 55.0,
                water_dt_f: 10.8,
                effectiveness: 0.63,
                ua_btu_hr_f: 2450.6,
            },
        }),
    );
    results.insert(
        "R1".to_owned(),
        ObjectResult::Room(RoomResult {
            mass_flow_lb_hr: 4994.2,
            cfm: 1080.0,
            supply_temp_f: 55.0,
            return_temp_f: 75.0,
            load_btu_hr: 24000.0,
            airflow_mode: AirflowMode::Calculated,
        }),
    );
    results.insert(
        "DJ1".to_owned(),
        ObjectResult::DuctJunction(DuctJunctionResult {
            mass_flow_lb_hr: 1.0,
            temp_f: 55.0,
        }),
    );
    results.insert(
        "D1".to_owned(),
        ObjectResult::Duct(DuctResult {
            direction: Direction::BToA,
            mass_flow_lb_hr: 1.0,
            cfm: 2.0,
            temp_f: 55.0,
        }),
    );
    let ok = CalculationResult::ok(results, Vec::new()).with_version(3);
    let value = serde_json::to_value(&ok).unwrap();
    assert_eq!(value["version"], 3);
    assert_eq!(value["results"]["C1"]["kind"], "coil");
    assert!(value["results"]["C1"].get("air_side").is_none());
    assert_eq!(value["results"]["C2"]["kind"], "coil");
    assert!(value["results"]["C2"]["air_side"].is_object());
    let v3 = result_schema();
    if let Err(e) = v3.validate(&value) {
        panic!("built v3 result should pass: {e}");
    }
    // A coil with an air_side block, and the room kind, are not v2 results.
    let v2 = validator("calculation-result.v2.schema.json");
    let mut as_v2 = value.clone();
    as_v2["version"] = json!(2);
    assert!(!v2.is_valid(&as_v2));
    // An air_side block on a boiler, or a room without return_temp_f, is refused.
    let mut bad = value.clone();
    bad["results"]["R1"]
        .as_object_mut()
        .unwrap()
        .remove("return_temp_f");
    assert!(!v3.is_valid(&bad), "room needs return_temp_f");
    let mut bad = value.clone();
    bad["results"]["C1"]["kind"] = json!("boiler");
    bad["results"]["C1"]["air_side"] = bad["results"]["C2"]["air_side"].clone();
    assert!(!v3.is_valid(&bad), "air_side only on a coil");
    let mut bad = value;
    bad["version"] = json!(2);
    assert!(!v3.is_valid(&bad), "version must be 3");
}

// ----------------------------------------------------- max_water_gpm (L14)

#[test]
fn an_air_side_coil_with_and_without_max_water_gpm_both_pass() {
    let schema = request_schema();
    let (with_text, with_v) = fixture("v3/valid/rc-s-max-water.json");
    let (without_text, without_v) = fixture("v3/valid/rc-s.json");
    assert!(schema.is_valid(&with_v));
    assert!(schema.is_valid(&without_v));
    let get = |text: &str| {
        let d = parse_drawing(text).unwrap();
        d.components
            .iter()
            .find_map(|c| match c {
                Component::Coil(k) => match &k.parameters {
                    CoilParams::AirSide(a) if k.id == "C1" => Some(a.max_water_gpm),
                    _ => None,
                },
                _ => None,
            })
            .unwrap()
    };
    assert_eq!(get(&with_text), Some(20.0));
    assert_eq!(get(&without_text), None);
    // Absent stays absent when serialized: the default is never written out.
    let d = parse_drawing(&without_text).unwrap();
    let v = serde_json::to_value(&d).unwrap();
    assert!(
        v["components"][1]["parameters"]
            .get("max_water_gpm")
            .is_none()
    );
}

#[test]
fn max_water_gpm_zero_negative_and_null_are_refused_by_schema_and_engine() {
    let schema = request_schema();
    for (file, value) in [
        ("max-water-gpm-zero.json", json!(0)),
        ("max-water-gpm-negative.json", json!(-1)),
        ("max-water-gpm-null.json", Value::Null),
    ] {
        let (text, v) = fixture(&format!("v3/invalid/{file}"));
        assert!(!schema.is_valid(&v), "{file}");
        assert_eq!(
            v["components"][1]["parameters"]["max_water_gpm"], value,
            "{file}"
        );
        let r = calculate_json(&text);
        assert_eq!(r.status, Status::Invalid, "{file}");
        if value.is_null() {
            // null is structural, like null on any other optional field.
            assert_eq!(r.errors.len(), 1, "{file}");
            assert_eq!(r.errors[0].code, IssueCode::SchemaViolation, "{file}");
            assert!(
                r.errors[0].message.contains("max_water_gpm"),
                "{file}: {}",
                r.errors[0].message
            );
        } else {
            // 0 and -1 parse and are an invalid_parameter on the field, like
            // dt_f = 0 on a v2 coil.
            let hits = error_on(&r, IssueCode::InvalidParameter, "C1");
            assert!(
                hits.iter()
                    .any(|e| e.field.as_deref() == Some("parameters.max_water_gpm")),
                "{file}: {:?}",
                r.errors
            );
        }
    }
}

#[test]
fn max_water_gpm_below_nominal_is_an_input_error_and_equal_is_allowed() {
    let (text, _) = fixture("v3/engine-invalid/max-water-below-nominal.json");
    let r = calculate_json(&text);
    let hit = error_on(&r, IssueCode::InvalidParameter, "C1")
        .into_iter()
        .find(|e| e.field.as_deref() == Some("parameters.max_water_gpm"))
        .expect("the 57.2 cross-field error");
    assert_eq!(
        hit.message,
        "Coil C1: its maximum water flow of 11.00 GPM is below its nominal water flow of 12.00 GPM. \
         Enter at least the nominal flow, or clear the field to use 2 × nominal."
    );
    // Equal to the nominal flow: no max_water_gpm error.
    let (_, mut v) = fixture("v3/valid/rc-s.json");
    coil_params(&mut v, "C1")["max_water_gpm"] = json!(12);
    let r = calculate_json(&v.to_string());
    assert!(
        r.errors
            .iter()
            .all(|e| e.field.as_deref() != Some("parameters.max_water_gpm"))
    );
    // A value above nominal: none either.
    coil_params(&mut v, "C1")["max_water_gpm"] = json!(1000);
    let r = calculate_json(&v.to_string());
    assert!(
        r.errors
            .iter()
            .all(|e| e.field.as_deref() != Some("parameters.max_water_gpm"))
    );
}

// -------------------------------------------------------------- AC2: codes

#[test]
fn the_seven_new_codes_are_v3_only_at_the_end_of_all() {
    assert_eq!(IssueCode::ALL.len(), 33);
    let new = [
        "setpoint_wrong_side",
        "room_dt_too_small",
        "coil_capacity_exceeded",
        "coil_water_temp_unusable",
        "coil_no_air_flow",
        "airside_coils_in_series",
        "room_setpoint_missed",
    ];
    let tail: Vec<&str> = IssueCode::ALL[26..].iter().map(|c| c.as_str()).collect();
    assert_eq!(tail, new);
    assert_eq!(
        IssueCode::V3_ONLY
            .iter()
            .map(|c| c.as_str())
            .collect::<Vec<_>>(),
        new
    );
    // Six errors, then the one warning (67.4.3).
    for c in IssueCode::V3_ONLY {
        let want = if c == IssueCode::RoomSetpointMissed {
            Severity::Warning
        } else {
            Severity::Error
        };
        assert_eq!(c.severity(), want, "{}", c.as_str());
        assert!(IssueCode::ALL.contains(&c));
        let back: IssueCode = serde_json::from_value(json!(c.as_str())).unwrap();
        assert_eq!(back, c);
    }
    let errors = IssueCode::ALL
        .iter()
        .filter(|c| c.severity() == Severity::Error)
        .count();
    let warnings = IssueCode::ALL
        .iter()
        .filter(|c| c.severity() == Severity::Warning)
        .count();
    assert_eq!((errors, warnings), (29, 4));
}

#[test]
fn the_v3_result_schema_accepts_each_new_code_and_the_v2_schema_refuses_it() {
    let v3 = result_schema();
    let v2 = validator("calculation-result.v2.schema.json");
    for code in IssueCode::V3_ONLY {
        let issue = json!({"code": code.as_str(), "message": "m", "object_id": "C1",
            "field": null, "related_ids": []});
        let other = json!({"code": "invalid_parameter", "message": "m",
            "object_id": null, "field": null, "related_ids": []});
        // An error goes in `errors` of an invalid result; the warning goes in
        // `warnings` of an ok result (67.4.3).
        let is_warning = code.severity() == Severity::Warning;
        let doc = |version: u64| {
            if is_warning {
                json!({"version": version, "status": "ok", "results": {},
                    "errors": [], "warnings": [issue.clone()]})
            } else {
                json!({"version": version, "status": "invalid", "results": {},
                    "errors": [issue.clone()], "warnings": []})
            }
        };
        assert!(v3.is_valid(&doc(3)), "{}", code.as_str());
        assert!(
            !v2.is_valid(&doc(2)),
            "{} must not be a v2 code",
            code.as_str()
        );
        // The new code has one severity only: it cannot sit in the other list.
        let mut swapped = doc(3);
        if is_warning {
            swapped["status"] = json!("invalid");
            swapped["errors"] = swapped["warnings"].clone();
            swapped["warnings"] = json!([]);
        } else {
            swapped["warnings"] = swapped["errors"].clone();
            swapped["errors"] = json!([other]);
        }
        assert!(
            !v3.is_valid(&swapped),
            "{} is only a {}",
            code.as_str(),
            if is_warning { "warning" } else { "error" }
        );
    }
}

// ----------------------------------------- AC3: v1 and v2 compatibility

/// Request fixture directories of versions 1 and 2 (everything except results).
const OLD_DIRS: &[&str] = &[
    "valid",
    "invalid",
    "v2/valid",
    "v2/invalid",
    "v2/engine-invalid",
    "v2/connectors/valid",
    "v2/connectors/invalid",
    "v2/connectors/geometry-invalid",
];

#[test]
fn from_v2_changes_nothing_but_the_additions_of_59_5() {
    let mut seen = 0;
    for dir in OLD_DIRS {
        for (name, text, _) in fixtures(dir) {
            let Ok(desc) = parse_system(&text) else {
                continue;
            };
            let d = Drawing::from_v2(&desc);
            assert_eq!(d.version, 3);
            assert!(d.rooms.is_empty() && d.duct_nodes.is_empty() && d.ducts.is_empty());
            assert_eq!(d.nodes, desc.nodes, "{dir}/{name}");
            assert_eq!(d.pipes, desc.pipes, "{dir}/{name}");
            assert_eq!(d.components.len(), desc.components.len());
            for (c3, c2) in d.components.iter().zip(&desc.components) {
                assert_eq!(c3.id(), c2.id(), "{dir}/{name}: same ids, same order");
                if let Component::Coil(k) = c3 {
                    assert!(matches!(k.parameters, CoilParams::DirectLoad(_)));
                    assert_eq!(k.airside.position, k.position, "{dir}/{name}");
                    assert!(k.airside.connectors.is_none());
                }
            }
            // The migrated document is itself a valid v3 document.
            if matches!(
                dir,
                &"v2/valid" | &"v2/connectors/valid" | &"v2/engine-invalid"
            ) {
                assert_eq!(
                    d.to_v2().map(|v| v.components.len()),
                    Some(desc.components.len())
                );
            }
            seen += 1;
        }
    }
    assert!(seen >= 30, "only {seen} fixtures parsed");
}

#[test]
fn the_water_only_v3_path_gives_the_v2_result_bit_for_bit_in_a_version_3_envelope() {
    let mut compared = 0;
    for dir in OLD_DIRS {
        for (name, text, _) in fixtures(dir) {
            let Ok(desc) = parse_system(&text) else {
                continue;
            };
            if !matches!(desc.version, 1 | 2) {
                continue;
            }
            let old = calculate(&desc);
            assert_eq!(
                old.version, 2,
                "{dir}/{name}: v1 and v2 requests keep version 2"
            );
            // In memory.
            let new = fluid_engine::drawing::calculate_drawing(&Drawing::from_v2(&desc));
            assert_eq!(new.version, 3, "{dir}/{name}");
            assert_eq!(new.clone().with_version(2), old, "{dir}/{name}");
            // Through JSON text, the way the API sees it.
            let json = serde_json::to_string(&Drawing::from_v2(&desc)).unwrap();
            let via_json = calculate_json(&json);
            assert_eq!(via_json, new, "{dir}/{name}");
            // Same status, same issues (code, object, field, related ids, message).
            assert_eq!(via_json.status, old.status);
            assert_eq!(via_json.errors, old.errors);
            assert_eq!(via_json.warnings, old.warnings);
            // And the serialized text is the old text with the version changed.
            let old_text = serde_json::to_string_pretty(&old).unwrap();
            let new_text = serde_json::to_string_pretty(&via_json).unwrap();
            assert_eq!(
                new_text.replacen("\"version\": 3", "\"version\": 2", 1),
                old_text,
                "{dir}/{name}"
            );
            compared += 1;
        }
    }
    assert!(compared >= 30, "only {compared} fixtures compared");
}

#[test]
fn the_water_only_v3_path_matches_the_golden_files_apart_from_the_version() {
    // `golden.rs` pins the v1 and v2 results byte for byte; the same files, with
    // the envelope version changed, are what the v3 path must produce.
    let golden_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden");
    for dir in [
        "valid",
        "v2/valid",
        "v2/engine-invalid",
        "v2/connectors/valid",
    ] {
        for (name, text, _) in fixtures(dir) {
            let desc = parse_system(&text).unwrap();
            let json = serde_json::to_string(&Drawing::from_v2(&desc)).unwrap();
            let got = serde_json::to_string_pretty(&calculate_json(&json)).unwrap();
            let key = format!("{}__{}", dir.replace('/', "__"), name);
            let golden = fs::read_to_string(golden_dir.join(&key))
                .unwrap_or_else(|e| panic!("golden {key}: {e}"));
            let got = got.replacen("\"version\": 3", "\"version\": 2", 1);
            if cfg!(windows) {
                // Byte equality is pinned by golden.rs; here the numbers may
                // differ in the last bits on Windows.
                let g: Value = serde_json::from_str(&golden).unwrap();
                let a: Value = serde_json::from_str(&got).unwrap();
                assert!(json_eq(&g, &a), "{key}");
            } else {
                assert_eq!(got, golden, "{key}");
            }
        }
    }
}

#[test]
fn the_water_only_example_calculates_ok_and_matches_its_result_fixture() {
    let (text, _) = fixture("v3/valid/water-only.json");
    let r = calculate_json(&text);
    assert_eq!((r.status, r.version), (Status::Ok, 3));
    let (_, expected) = fixture("v3/results/water-only.result.json");
    assert!(json_eq(&serde_json::to_value(&r).unwrap(), &expected));
    let value = serde_json::to_value(&r).unwrap();
    assert!(result_schema().is_valid(&value));
    for (name, text, _) in fixtures("v3/valid") {
        let r = calculate_json(&text);
        assert_eq!(r.version, 3, "{name}");
        let value = serde_json::to_value(&r).unwrap();
        assert!(result_schema().is_valid(&value), "{name}: {value}");
    }
}

#[test]
fn a_v3_document_that_is_a_valid_v2_document_in_disguise_is_not_one() {
    // Version 3 is never read with the v2 types: parse_system refuses it.
    let (text, _) = fixture("v3/valid/water-only.json");
    let issue = parse_system(&text).unwrap_err();
    assert_eq!(issue.code, IssueCode::SchemaViolation);
    // And a v2 document labelled version 3 is a structural v3 error (the three
    // air arrays are required), not a silent migration.
    let (_, mut v) = fixture("v2/valid/single-loop.json");
    v["version"] = json!(3);
    let r = calculate_json(&v.to_string());
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(r.version, 3);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
}

// -------------------------------------------------------- AC4: the interim
//
// V2.1-T6 shrinks the interim of V2.1-T4 to the Air side coils (PLAN 58.2 and
// 59.4): rooms, ducts and duct junctions now get the real air network. The
// three tests below were the T4 scaffolding of the old interim; their
// expectations moved to the T6 outcomes with the owner's approval (card
// t_d0553729). Their names say what they check now.

#[test]
fn a_v3_drawing_with_an_unconnected_room_gets_the_air_port_errors_and_no_numbers() {
    let (_, mut v) = fixture("v3/valid/water-only.json");
    v["rooms"] = json!([{"id": "R1", "position": {"x": 1, "y": 1},
        "parameters": {"mode": "cooling", "load_btu_hr": 24000, "setpoint_f": 75}}]);
    let r = calculate_json(&v.to_string());
    assert_eq!(r.version, 3);
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty());
    // The room has no ducts: its two ports are unconnected (T6 air network).
    assert_eq!(r.errors.len(), 2);
    for (e, port, what) in [
        (&r.errors[0], "in", "supply air"),
        (&r.errors[1], "out", "return air"),
    ] {
        assert_eq!(e.code, IssueCode::PortUnconnected);
        assert_eq!(e.object_id.as_deref(), Some("R1"));
        assert_eq!(e.field.as_deref(), Some(format!("ports.{port}").as_str()));
        assert_eq!(
            e.message,
            format!(
                "Room R1: the `{port}` port ({what}) has no duct. Connect a duct to it, \
                 or delete the room."
            )
        );
    }
    assert!(r.warnings.is_empty());
}

#[test]
fn rc_s_calculates_ok_and_matches_its_result_fixture() {
    // V2.1-T7 removed the interim: the two Air side coils are solved with
    // their water (59.4, 58.3). `coupled.rs` checks the numbers.
    let (text, _) = fixture("v3/valid/rc-s.json");
    let r = calculate_json(&text);
    assert_eq!((r.status, r.version), (Status::Ok, 3));
    assert!(r.errors.is_empty());
    let ids: BTreeSet<&str> = r.results.keys().map(String::as_str).collect();
    assert!(ids.contains("C1") && ids.contains("C2") && ids.contains("R1"));
    // The result matches its fixture and the schema. Both sides are read as
    // text, so the same number parser sees both.
    let (_, expected) = fixture("v3/results/rc-s.result.json");
    let got: Value = serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
    assert!(json_eq(&got, &expected));
    assert!(result_schema().is_valid(&expected));
}

#[test]
fn an_air_side_coil_with_no_air_objects_has_no_air_flow() {
    let (_, mut v) = fixture("v3/valid/rc-s.json");
    v["rooms"] = json!([]);
    v["duct_nodes"] = json!([]);
    v["ducts"] = json!([]);
    let r = calculate_json(&v.to_string());
    assert_eq!(r.status, Status::Invalid);
    assert_eq!(error_on(&r, IssueCode::CoilNoAirFlow, "C1").len(), 1);
    assert_eq!(error_on(&r, IssueCode::CoilNoAirFlow, "C2").len(), 1);
    assert_eq!(r.errors.len(), 2);
}

#[test]
fn the_engine_invalid_fixtures_report_the_documented_issues() {
    for (name, text, _) in fixtures("v3/engine-invalid") {
        let r = calculate_json(&text);
        assert_eq!(r.status, Status::Invalid, "{name}");
        assert_eq!(r.version, 3, "{name}");
        assert!(r.results.is_empty(), "{name}");
        let value = serde_json::to_value(&r).unwrap();
        assert!(result_schema().is_valid(&value), "{name}: {value}");
        let has = |code: IssueCode, id: &str, field: Option<&str>| {
            r.errors.iter().any(|e| {
                e.code == code && e.object_id.as_deref() == Some(id) && e.field.as_deref() == field
            })
        };
        let ok = match name.as_str() {
            "max-water-below-nominal.json" => has(
                IssueCode::InvalidParameter,
                "C1",
                Some("parameters.max_water_gpm"),
            ),
            // V2.1.1-T3 (L81): the nominal check has no direction, so this
            // 90 F water, 78 F air rating is accepted as a rating, and the
            // coil is refused for the capacity it cannot give instead.
            "air-coil-water-warmer-than-air-cooling.json" => has(
                IssueCode::InvalidParameter,
                "C1",
                Some("parameters.nominal.capacity_btu_hr"),
            ),
            // The six fixtures of V2.1-T15 (67.4.4).
            "room-user-airflow-missing.json" => has(
                IssueCode::InvalidParameter,
                "R2",
                Some("parameters.airflow_cfm"),
            ),
            "rc-v2-series-calculated-mismatch.json" | "rc-v3-series-user-mismatch.json" => {
                has(
                    IssueCode::FlowConflict,
                    "R1",
                    Some("parameters.airflow_mode"),
                ) && r.errors.iter().any(|e| {
                    e.code == IssueCode::FlowConflict && e.object_id.as_deref() == Some("R2")
                })
            }
            "rc-v11-transfer-lead-in-wrong-side.json" => has(
                IssueCode::SetpointWrongSide,
                "R2",
                Some("parameters.setpoint_f"),
            ),
            "rc-v12-all-transfer-ring.json" => {
                has(
                    IssueCode::FlowUndetermined,
                    "R1",
                    Some("parameters.airflow_mode"),
                ) && has(
                    IssueCode::FlowUndetermined,
                    "R2",
                    Some("parameters.airflow_mode"),
                )
            }
            "rc-v14-transfer-branch.json" => has(
                IssueCode::FlowUndetermined,
                "R2",
                Some("parameters.airflow_mode"),
            ),
            "rc-v17-room-pulls-air-backwards.json" => {
                has(IssueCode::ReverseFlow, "D6", None) && has(IssueCode::ReverseFlow, "D7", None)
            }
            // The six fixtures of V2.1-T7 (RC-K, RC-K-max, the series rule and
            // the unusable water).
            "rc-k-capacity-exceeded.json" | "rc-k-max-14-5.json" => has(
                IssueCode::CoilCapacityExceeded,
                "C1",
                Some("parameters.leaving_air_temp_f"),
            ),
            "rc-k-max-9-99.json" => has(
                IssueCode::InvalidParameter,
                "C1",
                Some("parameters.max_water_gpm"),
            ),
            "coil-water-temp-unusable.json" => has(IssueCode::CoilWaterTempUnusable, "C1", None),
            "airside-coils-in-series.json" => {
                has(IssueCode::AirsideCoilsInSeries, "C1", None)
                    && has(IssueCode::AirsideCoilsInSeries, "C2", None)
            }
            "duplicate-id-across-networks.json" => has(IssueCode::DuplicateId, "P1", Some("id")),
            "duct-end-at-chiller.json" => has(IssueCode::InvalidPort, "D1", Some("a")),
            "pipe-end-at-room.json" => has(IssueCode::InvalidPort, "P1", Some("b")),
            "water-only-no-source.json" => r.errors.iter().any(|e| e.code == IssueCode::NoSource),
            other => panic!("no expectation written for engine-invalid fixture {other}"),
        };
        assert!(ok, "{name}: {:?}", r.errors);
    }
}

// ------------------------------------------------------- AC5: the versions

#[test]
fn version_4_is_unsupported_with_the_new_text() {
    for v in [5, 0, -1, 99] {
        let (_, mut doc) = fixture("v3/valid/water-only.json");
        doc["version"] = json!(v);
        let r = calculate_json(&doc.to_string());
        assert_eq!(r.status, Status::Invalid, "{v}");
        assert_eq!(r.errors.len(), 1, "{v}: {:?}", r.errors);
        assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion, "{v}");
        assert_eq!(r.errors[0].object_id, None, "{v}");
        assert_eq!(
            r.errors[0].message,
            format!(
                "This engine understands system description versions 1, 2, 3 and 4, but the \
                 document says version {v}. Set `version` to 4."
            ),
            "{v}"
        );
        assert_eq!(r.version, 3, "{v}");
    }
    // (a) the v2 shape labelled 5 stays in a version 2 envelope.
    let (_, mut doc) = fixture("v2/valid/single-loop.json");
    doc["version"] = json!(5);
    let r = calculate_json(&doc.to_string());
    assert_eq!(r.version, 2);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion);
    assert_eq!(r.errors[0].object_id, None);
    assert_eq!(
        r.errors[0].message,
        "This engine understands system description versions 1, 2, 3 and 4, but the document says \
         version 5. Set `version` to 4."
    );
    // (b) a v1-shaped document labelled 5 is neither readable: one schema_violation.
    let (_, mut doc) = fixture("valid/single-loop.json");
    doc["version"] = json!(5);
    let r = calculate_json(&doc.to_string());
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
    assert!(
        r.errors[0].message.contains("pipes[0].from"),
        "{:?}",
        r.errors
    );
    // (c) trailing text after a v3-shaped version-5 document stays one schema_violation, not unsupported_version.
    let (_, mut doc) = fixture("v3/valid/water-only.json");
    doc["version"] = json!(5);
    let r = calculate_json(&format!("{doc} x"));
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
    // The v2 error is kept unchanged (item 1): the trailing text is never reached.
    assert!(
        r.errors[0].message.contains("unknown field `airside`"),
        "{:?}",
        r.errors
    );
    // (d) an unknown field in a v3-shaped version-5 document stays a schema_violation.
    let (_, mut doc) = fixture("v3/valid/rc-s.json");
    doc["version"] = json!(5);
    doc["rooms"][0]["parameters"]["setpint_f"] = json!(70);
    let r = calculate_json(&doc.to_string());
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
}

#[test]
fn version_3_dispatches_to_the_v3_types_even_when_written_3_0() {
    let (text, _) = fixture("v3/valid/water-only.json");
    let r = calculate_json(&text.replacen("\"version\": 3", "\"version\": 3.0", 1));
    assert_eq!((r.status, r.version), (Status::Ok, 3));
}

#[test]
fn v3_structural_errors_are_one_schema_violation_with_a_path_in_a_version_3_envelope() {
    let (text, mut v) = fixture("v3/valid/rc-s.json");
    let _ = text;
    v["rooms"][0]["parameters"]["setpint_f"] = json!(70);
    let r = calculate_json(&v.to_string());
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
    assert!(
        r.errors[0].message.contains("setpint_f") || r.errors[0].message.contains("rooms"),
        "{}",
        r.errors[0].message
    );
    assert!(result_schema().is_valid(&serde_json::to_value(&r).unwrap()));
}

#[test]
fn health_schema_version_is_the_newest_request_version() {
    // The api crate reports this constant; the engine side is version 3.
    assert_eq!(fluid_engine::drawing::SCHEMA_VERSION, 3);
}

#[test]
fn a_direct_load_coil_keeps_its_v2_value_rules_in_a_v3_document() {
    // dt_f = 0 fails the schema (like v2) and the water path reports it.
    let (text, value) = fixture("v3/invalid/direct-load-dt-zero.json");
    assert!(!request_schema().is_valid(&value));
    let r = calculate_json(&text);
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert_eq!(error_on(&r, IssueCode::InvalidParameter, "C1").len(), 1);
}
