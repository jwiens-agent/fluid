//! Tester matrix for V2.1-T14: bad ids in every position of v1, v2, v3 and
//! version-4 bodies, over HTTP. Mirrors the live POST run in TEST_REPORT.md.

use std::fs;
use std::path::Path;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

const PATTERN: &str = "^[A-Za-z][A-Za-z0-9_-]{0,63}$";

/// (position name, JSON path, path shown in the message)
type Position<'a> = (&'a str, Vec<&'a str>, String);

fn load(path: &str) -> Value {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema")
        .join(path);
    serde_json::from_str(&fs::read_to_string(&p).unwrap_or_else(|e| panic!("{path}: {e}"))).unwrap()
}

async fn post(doc: &Value) -> (StatusCode, Value) {
    let req = Request::builder()
        .method("POST")
        .uri("/api/v1/calculate")
        .body(Body::from(doc.to_string()))
        .unwrap();
    let resp = fluid_api::app().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap())
}

fn set(doc: &mut Value, path: &[&str], v: &str) {
    let mut o = doc;
    for k in path {
        o = match k.parse::<usize>() {
            Ok(i) => &mut o[i],
            Err(_) => &mut o[*k],
        };
    }
    *o = v.into();
}

/// (label, bad id, expected shown text in the message)
fn bad_ids() -> Vec<(&'static str, String, String)> {
    vec![
        ("leading digit", "1X".into(), "invalid id \"1X\":".into()),
        (
            "65 characters",
            "A".repeat(65),
            format!("invalid id \"{}\"... (65 characters):", "A".repeat(64)),
        ),
        (
            "trailing newline",
            "B1\n".into(),
            "invalid id \"B1\\\\n\":".into(),
        ),
        ("non-ascii", "É1".into(), "invalid id \"É1\":".into()),
    ]
}

async fn expect_refused(label: &str, doc: &Value, envelope: u64, path: &str, shown: &str) {
    let (status, body) = post(doc).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{label}");
    assert_eq!(body["version"], envelope, "{label}");
    assert_eq!(body["status"], "invalid", "{label}");
    let errors = body["errors"].as_array().unwrap();
    assert_eq!(errors.len(), 1, "{label}: {errors:?}");
    assert_eq!(errors[0]["code"], "schema_violation", "{label}");
    let m = errors[0]["message"].as_str().unwrap();
    let want_start = format!(
        "The system description is not valid at `{path}`: {}",
        shown.replace("\\\\", "\\")
    );
    assert!(m.starts_with(&want_start), "{label}: {m}");
    assert!(
        m.contains(": an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens at line "),
        "{label}: {m}"
    );
    assert!(
        m.ends_with(". Fix that field and try again."),
        "{label}: {m}"
    );
}

#[tokio::test]
async fn bad_ids_in_every_position_and_version() {
    // (base fixture, envelope, [(position, json path, message path)])
    let v12: &[(&str, &[&str], &str)] = &[
        ("component", &["components", "0", "id"], "components[0]"),
        ("node", &["nodes", "0", "id"], "nodes[0].id"),
    ];
    let cases: Vec<(&str, u64, Vec<Position>)> = vec![
        (
            "examples/valid/ac5-parallel-coils.json",
            2,
            v12.iter()
                .map(|(n, p, m)| (*n, p.to_vec(), m.to_string()))
                .chain([(
                    "pipe-end",
                    vec!["pipes", "0", "from", "id"],
                    "pipes[0].from.id".to_string(),
                )])
                .collect(),
        ),
        (
            "examples/v2/valid/ac5-parallel-coils.json",
            2,
            v12.iter()
                .map(|(n, p, m)| (*n, p.to_vec(), m.to_string()))
                .chain([(
                    "pipe-end",
                    vec!["pipes", "0", "a", "id"],
                    "pipes[0].a.id".to_string(),
                )])
                .collect(),
        ),
        (
            "examples/v3/valid/rc-s.json",
            3,
            v12.iter()
                .map(|(n, p, m)| (*n, p.to_vec(), m.to_string()))
                .chain([
                    (
                        "pipe-end",
                        vec!["pipes", "0", "a", "id"],
                        "pipes[0].a.id".to_string(),
                    ),
                    ("room", vec!["rooms", "0", "id"], "rooms[0].id".to_string()),
                    (
                        "duct-node",
                        vec!["duct_nodes", "0", "id"],
                        "duct_nodes[0].id".to_string(),
                    ),
                    ("duct", vec!["ducts", "0", "id"], "ducts[0].id".to_string()),
                    (
                        "duct-end",
                        vec!["ducts", "0", "b", "id"],
                        "ducts[0].b.id".to_string(),
                    ),
                ])
                .collect(),
        ),
    ];
    for (file, envelope, positions) in &cases {
        let base = load(file);
        for (pos, jpath, mpath) in positions {
            for (lab, bad, shown) in bad_ids() {
                let mut d = base.clone();
                set(&mut d, jpath, &bad);
                expect_refused(&format!("{file} {pos} {lab}"), &d, *envelope, mpath, &shown).await;
            }
        }
    }
}

#[tokio::test]
async fn version_four_bodies_with_a_bad_id_get_the_v2_envelope() {
    let mut base = load("examples/v2/valid/ac5-parallel-coils.json");
    base["version"] = 4.into();
    // control: valid ids keep the unsupported_version answer
    let (s, b) = post(&base).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(b["errors"][0]["code"], "unsupported_version");
    for (pos, jpath, mpath) in [
        ("component", vec!["components", "0", "id"], "components[0]"),
        ("node", vec!["nodes", "0", "id"], "nodes[0].id"),
        ("pipe-end", vec!["pipes", "0", "a", "id"], "pipes[0].a.id"),
    ] {
        for (lab, bad, shown) in bad_ids() {
            let mut d = base.clone();
            set(&mut d, &jpath, &bad);
            expect_refused(&format!("v4 {pos} {lab}"), &d, 2, mpath, &shown).await;
        }
    }
}

#[tokio::test]
async fn a_64_character_id_is_accepted() {
    for file in [
        "examples/v2/valid/ac5-parallel-coils.json",
        "examples/v3/valid/water-only.json",
    ] {
        let mut d = load(file);
        let old = d["components"][0]["id"].as_str().unwrap().to_string();
        let new = "A".repeat(64);
        // rename every occurrence of the id (object and pipe ends)
        let text = d
            .to_string()
            .replace(&format!("\"{old}\""), &format!("\"{new}\""));
        d = serde_json::from_str(&text).unwrap();
        let (s, b) = post(&d).await;
        assert_eq!(s, StatusCode::OK, "{file}");
        assert_eq!(b["status"], "ok", "{file}: {b}");
        assert!(
            b["results"].as_object().unwrap().contains_key(&new),
            "{file}"
        );
    }
}

#[test]
fn six_schemas_carry_the_same_id_pattern() {
    for f in [
        "system-description.v1.schema.json",
        "system-description.v2.schema.json",
        "system-description.v3.schema.json",
        "calculation-result.v1.schema.json",
        "calculation-result.v2.schema.json",
        "calculation-result.v3.schema.json",
    ] {
        let s = load(f);
        assert_eq!(s["$defs"]["id"]["pattern"], PATTERN, "{f}");
    }
    assert_eq!(fluid_engine::model::ID_PATTERN, PATTERN);
}
