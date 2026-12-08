//! HTTP side of the engine id pattern check (V2.1-T14, `docs/PLAN.md` 66.2):
//! a pattern-breaking id gets 422 with one `schema_violation`, a valid one
//! still gets 200. Both fixtures are water-only, so this does not depend on
//! the interim Airside answer.

use std::fs;
use std::path::Path;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

fn fixture(path: &str) -> Value {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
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

const CASES: &[(&str, u64)] = &[
    ("v2/valid/ac5-parallel-coils.json", 2),
    ("v3/valid/water-only.json", 3),
];

#[tokio::test]
async fn a_bad_component_id_is_422_with_the_schema_violation_body() {
    for (path, version) in CASES {
        let mut doc = fixture(path);
        doc["components"][0]["id"] = "1B1".into();
        let (status, body) = post(&doc).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{path}");
        assert_eq!(body["version"], *version, "{path}");
        assert_eq!(body["status"], "invalid");
        assert_eq!(body["results"], serde_json::json!({}));
        assert_eq!(body["warnings"], serde_json::json!([]));
        let errors = body["errors"].as_array().unwrap();
        assert_eq!(errors.len(), 1, "{path}");
        let e = &errors[0];
        assert_eq!(e["code"], "schema_violation");
        assert_eq!(e["object_id"], Value::Null);
        assert_eq!(e["field"], Value::Null);
        assert_eq!(e["related_ids"], serde_json::json!([]));
        let m = e["message"].as_str().unwrap();
        assert!(
            m.starts_with("The system description is not valid at `components[0]`: invalid id \"1B1\": an id must start with a letter"),
            "{m}"
        );
        assert!(m.ends_with(". Fix that field and try again."), "{m}");
    }
}

#[tokio::test]
async fn the_same_documents_with_valid_ids_are_200_ok() {
    for (path, version) in CASES {
        let (status, body) = post(&fixture(path)).await;
        assert_eq!(status, StatusCode::OK, "{path}");
        assert_eq!(body["status"], "ok", "{path}");
        assert_eq!(body["version"], *version, "{path}");
    }
}
