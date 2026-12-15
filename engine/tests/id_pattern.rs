//! Engine id pattern check (V2.1-T14, `docs/PLAN.md` section 66).
//!
//! The engine accepts exactly the ids the schemas' `$defs/id` accepts, for
//! object ids and for the ids in pipe and duct ends, in versions 1, 2 and 3.
//! A pattern-breaking id is one system-level `schema_violation`.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::drawing::parse_drawing;
use fluid_engine::model::{ID_PATTERN, is_valid_id};
use fluid_engine::result::{CalculationResult, IssueCode, Status};
use fluid_engine::{calculate_json, parse_system};
use jsonschema::Validator;
use serde_json::{Value, json};

const RULE: &str = "an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens";

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn read_json(path: &Path) -> Value {
    let text = fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn schema_json(file: &str) -> Value {
    read_json(&schema_dir().join(file))
}

fn validator(file: &str) -> Validator {
    jsonschema::draft202012::new(&schema_json(file)).unwrap_or_else(|e| panic!("{file}: {e}"))
}

fn fixture(path: &str) -> Value {
    read_json(&schema_dir().join("examples").join(path))
}

const V1: &str = "valid/ac5-parallel-coils.json";
const V2: &str = "v2/valid/ac5-parallel-coils.json";
const V3: &str = "v3/valid/rc-s.json";

/// Renames the object `old` to `new`: its own `id` and every end (`from`, `to`,
/// `a`, `b`) that names it. Ids are unique across all arrays, so replacing
/// every string under an `id` key that equals `old` is exact.
fn rename(v: &mut Value, old: &str, new: &str) {
    match v {
        Value::Object(m) => {
            for (k, x) in m.iter_mut() {
                if k == "id" && x.as_str() == Some(old) {
                    *x = Value::String(new.to_owned());
                } else {
                    rename(x, old, new);
                }
            }
        }
        Value::Array(a) => a.iter_mut().for_each(|x| rename(x, old, new)),
        _ => {}
    }
}

fn set(doc: &mut Value, pointer: &str, id: &str) {
    *doc.pointer_mut(pointer)
        .unwrap_or_else(|| panic!("no {pointer}")) = Value::String(id.to_owned());
}

/// True when the engine's parser for this document version accepts `text`.
fn parses(version: u64, text: &str) -> bool {
    if version == 3 {
        parse_drawing(text).is_ok()
    } else {
        parse_system(text).is_ok()
    }
}

// ---------------------------------------------------------------- criterion 1

#[test]
fn id_pattern_equals_every_schema() {
    for file in [
        "system-description.v1.schema.json",
        "system-description.v2.schema.json",
        "system-description.v3.schema.json",
        "system-description.v4.schema.json",
        "calculation-result.v1.schema.json",
        "calculation-result.v2.schema.json",
        "calculation-result.v3.schema.json",
        "calculation-result.v4.schema.json",
    ] {
        let schema = schema_json(file);
        assert_eq!(
            schema["$defs"]["id"]["pattern"].as_str(),
            Some(ID_PATTERN),
            "{file}"
        );
    }
}

// ---------------------------------------------------------------- criterion 2

fn accepted() -> Vec<String> {
    let mut v: Vec<String> = ["B", "b", "B1", "CH12", "DJ3", "R1", "B_1-x", "B1_2"]
        .iter()
        .map(|s| (*s).to_owned())
        .collect();
    v.push(format!("B{}", "x".repeat(63)));
    v
}

fn refused() -> Vec<String> {
    let mut v: Vec<String> = [
        "", "1B1", "_B", "-B", "B 1", " B1", "B1 ", "B1\n", "\nB1", "B1\t", "B.1", "B/1", "B\"1",
        "B\u{0}", "É1", "Bé", "Ｂ1",
    ]
    .iter()
    .map(|s| (*s).to_owned())
    .collect();
    v.push(format!("B{}", "x".repeat(64)));
    v.push("x".repeat(10_000));
    v
}

#[test]
fn fixed_table_agrees_for_helper_parser_and_schema() {
    let v2_schema = validator("system-description.v2.schema.json");
    let v3_schema = validator("system-description.v3.schema.json");
    for (s, want) in accepted()
        .into_iter()
        .map(|s| (s, true))
        .chain(refused().into_iter().map(|s| (s, false)))
    {
        let label = format!("{:?}", s.chars().take(20).collect::<String>());
        assert_eq!(is_valid_id(&s), want, "is_valid_id {label}");

        let mut d2 = fixture(V2);
        rename(&mut d2, "J1", &s);
        assert_eq!(v2_schema.is_valid(&d2), want, "v2 schema {label}");
        assert_eq!(parses(2, &d2.to_string()), want, "v2 parse {label}");

        let mut d3 = fixture(V3);
        rename(&mut d3, "R1", &s);
        assert_eq!(v3_schema.is_valid(&d3), want, "v3 schema {label}");
        assert_eq!(parses(3, &d3.to_string()), want, "v3 parse {label}");
    }
}

// ---------------------------------------------------------------- criterion 3, 4

/// Fixed-seed generator (xorshift64*), no `rand` dependency.
struct Gen(u64);

impl Gen {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
}

fn corpus() -> Vec<String> {
    let alphabet: Vec<char> = ('A'..='Z')
        .chain('a'..='z')
        .chain('0'..='9')
        .chain(['_', '-', '.', ' ', 'é', '\n'])
        .collect();
    let mut g = Gen(0x9E37_79B9_7F4A_7C15);
    (0..500)
        .map(|_| {
            let len = (g.next() % 71) as usize;
            (0..len)
                .map(|_| alphabet[(g.next() % alphabet.len() as u64) as usize])
                .collect()
        })
        .collect()
}

/// Base documents: (version, fixture, ids of one object of each kind).
fn bases() -> Vec<(u64, &'static str, Vec<&'static str>)> {
    vec![
        (1, V1, vec!["B1", "J1", "P1"]),
        (2, V2, vec!["B1", "J1", "P1"]),
        // The rc-s fixture names its objects as listed here; checked below.
        (3, V3, vec!["C1", "R1", "DJ1", "D1"]),
    ]
}

fn request_validator(version: u64) -> Validator {
    validator(&format!("system-description.v{version}.schema.json"))
}

fn result_validator(version: u64) -> Validator {
    // v1 and v2 requests both get a version 2 result.
    validator(&format!(
        "calculation-result.v{}.schema.json",
        version.max(2)
    ))
}

#[test]
fn corpus_base_ids_exist() {
    for (_, path, ids) in bases() {
        let text = fixture(path).to_string();
        for id in ids {
            assert!(text.contains(&format!("\"id\":\"{id}\"")), "{path}: {id}");
        }
    }
}

#[test]
fn parser_agrees_with_schema_on_seeded_corpus_and_results_are_schema_valid() {
    let corpus = corpus();
    assert_eq!(corpus.len(), 500);
    let (mut valid, mut invalid) = (0, 0);
    for (version, path, ids) in bases() {
        let req = request_validator(version);
        let res = result_validator(version);
        for s in &corpus {
            for id in &ids {
                let mut doc = fixture(path);
                rename(&mut doc, id, s);
                let text = doc.to_string();
                let by_schema = req.is_valid(&doc);
                let by_parser = parses(version, &text);
                assert_eq!(
                    by_schema, by_parser,
                    "{path}: {id} -> {s:?} (schema {by_schema}, parser {by_parser})"
                );
                if by_parser {
                    valid += 1;
                    let out = serde_json::to_value(calculate_json(&text)).unwrap();
                    assert!(
                        res.is_valid(&out),
                        "{path}: {id} -> {s:?}: result is not schema-valid: {out}"
                    );
                } else {
                    invalid += 1;
                }
            }
        }
    }
    assert!(
        valid > 100 && invalid > 1000,
        "{valid} valid, {invalid} invalid"
    );
}

// ---------------------------------------------------------------- criterion 5, 6, 7, 8

fn result(doc: &Value) -> CalculationResult {
    calculate_json(&doc.to_string())
}

/// The message of one refused document, with the AC5 shape asserted.
fn refusal(doc: &Value, version: u64) -> String {
    let r = result(doc);
    assert_eq!(r.version, version, "envelope version");
    assert_eq!(r.status, Status::Invalid);
    assert!(r.results.is_empty() && r.warnings.is_empty());
    assert_eq!(r.errors.len(), 1, "{:?}", r.errors);
    let e = &r.errors[0];
    assert_eq!(e.code, IssueCode::SchemaViolation);
    assert_eq!(e.object_id, None);
    assert_eq!(e.field, None);
    assert!(e.related_ids.is_empty());
    e.message.clone()
}

fn assert_message(msg: &str, path: &str) {
    let start =
        format!("The system description is not valid at `{path}`: invalid id \"1X\": {RULE}");
    assert!(msg.starts_with(&start), "{msg}");
    assert!(msg.ends_with(". Fix that field and try again."), "{msg}");
    assert!(msg.contains(" at line "), "{msg}");
}

/// JSON pointer, then the path the message shows.
type Place<'a> = (&'a str, &'a str);

fn check_places(path: &str, version: u64, envelope: u64, places: &[Place<'_>]) {
    for (pointer, shown) in places {
        let mut doc = fixture(path);
        assert_eq!(doc["version"], json!(version));
        set(&mut doc, pointer, "1X");
        assert_message(&refusal(&doc, envelope), shown);
    }
}

fn index_of(doc: &Value, id: &str) -> usize {
    doc["components"]
        .as_array()
        .unwrap()
        .iter()
        .position(|c| c["id"] == id)
        .unwrap()
}

#[test]
fn v1_bad_id_in_every_place() {
    let c1 = index_of(&fixture(V1), "C1");
    let component_ptr = format!("/components/{c1}/id");
    let component_shown = format!("components[{c1}]");
    check_places(
        V1,
        1,
        2,
        &[
            ("/nodes/0/id", "nodes[0].id"),
            ("/pipes/2/id", "pipes[2].id"),
            ("/pipes/2/from/id", "pipes[2].from.id"),
            ("/pipes/2/to/id", "pipes[2].to.id"),
        ],
    );
    check_places(V1, 1, 2, &[(&component_ptr, &component_shown)]);
}

#[test]
fn v2_bad_id_in_every_place() {
    let c1 = index_of(&fixture(V2), "C1");
    let component_ptr = format!("/components/{c1}/id");
    let component_shown = format!("components[{c1}]");
    check_places(
        V2,
        2,
        2,
        &[
            ("/nodes/0/id", "nodes[0].id"),
            ("/pipes/2/id", "pipes[2].id"),
            ("/pipes/2/a/id", "pipes[2].a.id"),
            ("/pipes/2/b/id", "pipes[2].b.id"),
        ],
    );
    check_places(V2, 2, 2, &[(&component_ptr, &component_shown)]);
}

#[test]
fn v3_bad_id_in_every_place() {
    let doc = fixture(V3);
    let coil = index_of(&doc, "C1");
    assert!(!doc["rooms"].as_array().unwrap().is_empty());
    assert!(!doc["duct_nodes"].as_array().unwrap().is_empty());
    assert!(doc["ducts"].as_array().unwrap().len() > 3);
    let coil_ptr = format!("/components/{coil}/id");
    let coil_shown = format!("components[{coil}]");
    check_places(
        V3,
        3,
        3,
        &[
            ("/rooms/0/id", "rooms[0].id"),
            ("/duct_nodes/0/id", "duct_nodes[0].id"),
            ("/ducts/1/id", "ducts[1].id"),
            ("/ducts/3/a/id", "ducts[3].a.id"),
            ("/ducts/3/b/id", "ducts[3].b.id"),
            ("/nodes/0/id", "nodes[0].id"),
            ("/pipes/1/id", "pipes[1].id"),
            ("/pipes/1/a/id", "pipes[1].a.id"),
        ],
    );
    check_places(V3, 3, 3, &[(&coil_ptr, &coil_shown)]);
}

#[test]
fn only_the_first_bad_id_is_named() {
    let mut doc = fixture(V2);
    set(&mut doc, "/nodes/0/id", "1X");
    set(&mut doc, "/pipes/3/id", "2Y");
    let msg = refusal(&doc, 2);
    assert_message(&msg, "nodes[0].id");
    assert!(!msg.contains("2Y"), "{msg}");
}

#[test]
fn long_ids_are_cut_to_64_characters() {
    let mut doc = fixture(V2);
    let long = format!("B{}", "x".repeat(64));
    set(&mut doc, "/nodes/0/id", &long);
    let msg = refusal(&doc, 2);
    let first64: String = long.chars().take(64).collect();
    assert!(
        msg.contains(&format!(
            "invalid id \"{first64}\"... (65 characters): {RULE}"
        )),
        "{msg}"
    );
    assert!(!msg.contains(&long));

    let huge = "x".repeat(10_000);
    set(&mut doc, "/nodes/0/id", &huge);
    let msg = refusal(&doc, 2);
    assert!(msg.len() < 400, "{} bytes", msg.len());
    assert!(msg.contains("\"... (10000 characters): "), "{msg}");

    // Characters, not bytes: 65 two-byte characters.
    let wide = "é".repeat(65);
    set(&mut doc, "/nodes/0/id", &wide);
    let msg = refusal(&doc, 2);
    assert!(msg.contains("... (65 characters)"), "{msg}");
}

#[test]
fn a_64_character_id_calculates_and_its_result_key_validates() {
    let id = format!("B{}", "x".repeat(63));
    let mut doc = fixture(V2);
    rename(&mut doc, "J1", &id);
    let r = result(&doc);
    assert_eq!(r.status, Status::Ok, "{:?}", r.errors);
    assert!(r.results.contains_key(&id));
    let out = serde_json::to_value(&r).unwrap();
    assert!(result_validator(2).is_valid(&out));
}

#[test]
fn control_ids_keep_todays_answers() {
    // Same document, valid ids: calculates.
    assert_eq!(result(&fixture(V2)).status, Status::Ok);
    // Version 5, valid ids: unchanged `unsupported_version` (v3-shaped).
    let mut v4 = fixture("v3/valid/water-only.json");
    v4["version"] = json!(5);
    let r = result(&v4);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion);
}

#[test]
fn version_four_with_a_bad_id_is_a_v2_envelope_schema_violation() {
    let mut doc = fixture(V2);
    doc["version"] = json!(5);
    // Control: a v2-shaped version 5 document with valid ids is unsupported_version.
    let r = result(&doc);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::UnsupportedVersion);
    set(&mut doc, "/nodes/0/id", "1X");
    assert_message(&refusal(&doc, 2), "nodes[0].id");
}

#[test]
fn a_non_string_id_keeps_the_invalid_type_message() {
    let mut doc = fixture(V2);
    doc["nodes"][0]["id"] = json!(5);
    let r = result(&doc);
    assert_eq!(r.errors.len(), 1);
    assert_eq!(r.errors[0].code, IssueCode::SchemaViolation);
    assert!(
        r.errors[0]
            .message
            .contains("invalid type: integer `5`, expected a string"),
        "{}",
        r.errors[0].message
    );
    assert!(!r.errors[0].message.contains("invalid id"));
}
