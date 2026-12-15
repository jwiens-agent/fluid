//! HTTP side of contract v4 (V2.1.1-T4, `docs/PLAN.md` 70.1): one version 4
//! drawing posted to `/api/v1/calculate` gets a 200 envelope with version 4,
//! and the same bytes as the engine gives.

use std::fs;
use std::path::Path;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

fn fixture_text(path: &str) -> String {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples")
        .join(path);
    fs::read_to_string(&p).unwrap_or_else(|e| panic!("{path}: {e}"))
}

async fn post(text: String) -> (StatusCode, Value) {
    let req = Request::builder()
        .method("POST")
        .uri("/api/v1/calculate")
        .body(Body::from(text))
        .unwrap();
    let resp = fluid_api::app().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap())
}

#[tokio::test]
async fn a_v4_drawing_gets_200_ok_with_a_version_4_envelope() {
    let text = fixture_text("v4/valid/ac5-two-rooms.json");
    let (status, body) = post(text.clone()).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["version"], 4);
    assert_eq!(body["status"], "ok");
    // Same document as the engine's own answer.
    let want: Value =
        serde_json::from_str(&serde_json::to_string(&fluid_engine::calculate_json(&text)).unwrap())
            .unwrap();
    assert_eq!(body, want);
}

#[tokio::test]
async fn a_v4_domain_error_is_200_invalid_in_a_version_4_envelope() {
    let (status, body) = post(fixture_text("v4/engine-invalid/room-load-zero.json")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["version"], 4);
    assert_eq!(body["status"], "invalid");
    assert_eq!(body["errors"][0]["code"], "invalid_parameter");
}

#[tokio::test]
async fn a_v4_structural_error_is_422_with_a_version_4_envelope() {
    let (status, body) = post(fixture_text("v4/invalid/room-with-mode.json")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["version"], 4);
    assert_eq!(body["errors"][0]["code"], "schema_violation");
}

#[tokio::test]
async fn health_reports_schema_version_4() {
    let req = Request::builder()
        .uri("/api/v1/health")
        .body(Body::empty())
        .unwrap();
    let resp = fluid_api::app().oneshot(req).await.unwrap();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let v: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(v["schema_version"], 4);
}
