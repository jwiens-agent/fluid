//! HTTP tests for `fluid-api` using `tower::ServiceExt::oneshot`, so no real
//! port is bound (T1 health test and T7 acceptance criteria 1-3).

use axum::Router;
use axum::body::Body;
use axum::http::{Request, Response, StatusCode, header};
use fluid_engine::result::{CalculationResult, IssueCode, Status};
use http_body_util::BodyExt;
use tower::ServiceExt;

fn post(body: impl Into<Body>) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri("/api/v1/calculate")
        .body(body.into())
        .unwrap()
}

async fn send(req: Request<Body>) -> Response<Body> {
    let app: Router = fluid_api::app();
    app.oneshot(req).await.unwrap()
}

async fn body_bytes(resp: Response<Body>) -> Vec<u8> {
    resp.into_body()
        .collect()
        .await
        .unwrap()
        .to_bytes()
        .to_vec()
}

fn assert_json_content_type(resp: &Response<Body>) {
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .expect("content-type header")
        .to_str()
        .unwrap();
    assert!(ct.starts_with("application/json"), "content-type was {ct}");
}

fn assert_single_schema_violation(result: &CalculationResult) {
    assert_eq!(result.status, Status::Invalid);
    assert!(result.results.is_empty());
    assert_eq!(result.errors.len(), 1);
    assert_eq!(result.errors[0].code, IssueCode::SchemaViolation);
    assert_eq!(result.errors[0].object_id, None);
}

const VALID: &[&str] = &[
    "ac5-parallel-coils",
    "boiler-chiller-series",
    "chiller-parallel",
    "series-coils",
    "single-loop",
    "two-loops",
];

#[tokio::test]
async fn health_returns_json_with_versions() {
    let resp = send(
        Request::builder()
            .uri("/api/v1/health")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::OK);
    assert_json_content_type(&resp);

    let v: serde_json::Value = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(v["status"], "ok");
    assert_eq!(v["schema_version"], 3);
    assert_eq!(v["engine_version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(v.as_object().unwrap().len(), 3);
}

#[tokio::test]
async fn valid_fixtures_match_calculate_json() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/valid");
    let mut seen = Vec::new();
    for entry in std::fs::read_dir(&dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let name = path.file_stem().unwrap().to_str().unwrap().to_owned();
        let text = std::fs::read_to_string(&path).unwrap();

        let resp = send(post(text.clone())).await;
        assert_eq!(resp.status(), StatusCode::OK, "{name}");
        assert_json_content_type(&resp);
        // Compare raw bytes: re-parsing floats without `float_roundtrip` can
        // differ by 1 ULP.
        let got = body_bytes(resp).await;
        let want = serde_json::to_vec(&fluid_engine::calculate_json(&text)).unwrap();
        assert_eq!(got, want, "{name}");
        seen.push(name);
    }
    seen.sort();
    assert_eq!(seen, VALID, "fixture set changed; update VALID");
}

#[tokio::test]
async fn malformed_json_is_422_with_path() {
    let resp = send(post("{not json")).await;
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_json_content_type(&resp);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_single_schema_violation(&result);
    assert!(
        result.errors[0].message.contains("at `.`"),
        "{:?}",
        result.errors[0]
    );
}

#[tokio::test]
async fn unknown_field_is_422_with_json_path() {
    let text = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/invalid/unknown-field.json"),
    )
    .unwrap();
    let resp = send(post(text)).await;
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_single_schema_violation(&result);
    assert!(
        result.errors[0].message.contains("components[0]")
            && result.errors[0].message.contains("flow_gpm"),
        "{}",
        result.errors[0].message
    );
}

#[tokio::test]
async fn empty_and_non_utf8_bodies_are_422() {
    for body in [Vec::new(), vec![0xff, 0xfe, 0x00]] {
        let resp = send(post(body)).await;
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
        assert_single_schema_violation(&result);
    }
}

#[tokio::test]
async fn domain_errors_are_200_invalid() {
    // Version 4 parses (a value error), so it is a 200 `invalid`, not a 422.
    let text = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/v2/valid/single-loop.json"),
    )
    .unwrap()
    .replacen("\"version\": 2", "\"version\": 4", 1);
    assert!(text.contains("\"version\": 4"));
    let resp = send(post(text)).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(result.status, Status::Invalid);
    assert_eq!(result.errors[0].code, IssueCode::UnsupportedVersion);
}

fn v2_fixture(dir: &str, name: &str) -> String {
    std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/v2")
            .join(dir)
            .join(name),
    )
    .unwrap()
}

#[tokio::test]
async fn v2_request_is_accepted_and_the_result_is_version_2_with_directions() {
    let text = v2_fixture("valid", "ac5-parallel-coils.json");
    let resp = send(post(text.clone())).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let got = body_bytes(resp).await;
    assert_eq!(
        got,
        serde_json::to_vec(&fluid_engine::calculate_json(&text)).unwrap()
    );
    let v: serde_json::Value = serde_json::from_slice(&got).unwrap();
    assert_eq!(v["version"], 2);
    assert_eq!(v["status"], "ok");
    assert_eq!(v["results"]["P1"]["direction"], "a_to_b");
}

#[tokio::test]
async fn v1_request_still_works_and_the_result_is_version_2() {
    let text = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/valid/ac5-parallel-coils.json"),
    )
    .unwrap();
    let resp = send(post(text)).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let v: serde_json::Value = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(v["version"], 2);
    assert_eq!(v["status"], "ok");
}

#[tokio::test]
async fn v2_open_end_is_200_invalid_with_field_b() {
    let resp = send(post(v2_fixture("engine-invalid", "open-end.json"))).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(result.status, Status::Invalid);
    assert_eq!(result.errors[0].code, IssueCode::PipeOpenEnd);
    assert_eq!(result.errors[0].field.as_deref(), Some("b"));
}

#[tokio::test]
async fn v2_open_end_with_an_invalid_port_end_gives_exactly_the_two_issues() {
    // open-end.json with only `pipes[1].a.port` removed: P2.a still names C1.
    let mut v: serde_json::Value =
        serde_json::from_str(&v2_fixture("engine-invalid", "open-end.json")).unwrap();
    v["pipes"][1]["a"].as_object_mut().unwrap().remove("port");
    let resp = send(post(v.to_string())).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(result.status, Status::Invalid);
    assert!(result.results.is_empty());
    let got: Vec<_> = result
        .errors
        .iter()
        .map(|e| (e.code, e.object_id.as_deref(), e.field.as_deref()))
        .collect();
    assert_eq!(
        got,
        [
            (IssueCode::InvalidPort, Some("P2"), Some("a")),
            (IssueCode::PipeOpenEnd, Some("P2"), Some("b")),
        ]
    );

    // Control: an unknown id on that end joins nothing, so both ports it
    // leaves free are reported as well.
    let mut v: serde_json::Value =
        serde_json::from_str(&v2_fixture("engine-invalid", "open-end.json")).unwrap();
    v["pipes"][1]["a"]["id"] = "ZZ".into();
    let resp = send(post(v.to_string())).await;
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    let got: Vec<_> = result
        .errors
        .iter()
        .map(|e| (e.code, e.object_id.as_deref(), e.field.as_deref()))
        .collect();
    assert_eq!(
        got,
        [
            (IssueCode::UnknownReference, Some("P2"), Some("a")),
            (IssueCode::PipeOpenEnd, Some("P2"), Some("b")),
            (IssueCode::PortUnconnected, Some("B1"), Some("ports.in")),
            (IssueCode::PortUnconnected, Some("C1"), Some("ports.out")),
        ]
    );
}

#[tokio::test]
async fn v2_junction_end_with_a_port_and_an_open_end_gives_exactly_the_two_issues() {
    let doc = serde_json::json!({
        "version": 2,
        "components": [
            {"id": "B1", "type": "boiler", "position": {"x": 0, "y": 0},
             "parameters": {"supply_temp_f": 180}},
            {"id": "C1", "type": "coil", "position": {"x": 0, "y": 0},
             "parameters": {"load_btu_hr": 60000, "dt_f": 20, "mode": "heating"}}
        ],
        "nodes": [{"id": "J1", "position": {"x": 0, "y": 0}}],
        "pipes": [
            {"id": "P1", "a": {"id": "B1", "port": "out"}, "b": {"id": "C1", "port": "in"},
             "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]},
            {"id": "P2", "a": {"id": "C1", "port": "out"}, "b": {"id": "J1"},
             "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]},
            {"id": "P3", "a": {"id": "J1", "port": "in"},
             "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]}
        ]
    });
    let resp = send(post(doc.to_string())).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    let got: Vec<_> = result
        .errors
        .iter()
        .map(|e| (e.code, e.object_id.as_deref(), e.field.as_deref()))
        .collect();
    assert_eq!(
        got,
        [
            (IssueCode::InvalidPort, Some("P3"), Some("a")),
            (IssueCode::PipeOpenEnd, Some("P3"), Some("b")),
        ]
    );
}

#[tokio::test]
async fn v2_structural_error_is_422() {
    let resp = send(post(v2_fixture("invalid", "null-end.json"))).await;
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_single_schema_violation(&result);
}

#[tokio::test]
async fn body_over_1mb_is_413_and_exactly_1mb_is_not() {
    let big = vec![b' '; fluid_api::MAX_BODY_BYTES + 1];
    let resp = send(post(big)).await;
    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_json_content_type(&resp);
    let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_single_schema_violation(&result);
    assert!(result.errors[0].message.contains("1 MB"));

    // Over the limit with an honest Content-Length header too.
    let big = vec![b'x'; 2 * fluid_api::MAX_BODY_BYTES];
    let req = Request::builder()
        .method("POST")
        .uri("/api/v1/calculate")
        .header(header::CONTENT_LENGTH, big.len())
        .body(Body::from(big))
        .unwrap();
    assert_eq!(send(req).await.status(), StatusCode::PAYLOAD_TOO_LARGE);

    // Exactly at the limit is accepted by the transport (then fails as JSON).
    let ok = vec![b' '; fluid_api::MAX_BODY_BYTES];
    assert_eq!(
        send(post(ok)).await.status(),
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[tokio::test]
async fn content_type_is_not_required_or_checked() {
    let text = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/valid/single-loop.json"),
    )
    .unwrap();
    let req = Request::builder()
        .method("POST")
        .uri("/api/v1/calculate")
        .header(header::CONTENT_TYPE, "text/plain")
        .body(Body::from(text))
        .unwrap();
    assert_eq!(send(req).await.status(), StatusCode::OK);
}

#[tokio::test]
async fn trailing_input_after_a_valid_document_is_a_root_path_422_for_both_versions() {
    let v1 = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/valid/ac5-parallel-coils.json"),
    )
    .unwrap();
    let v2 = v2_fixture("valid", "ac5-parallel-coils.json");
    for (label, doc) in [("v1", v1), ("v2", v2)] {
        let resp = send(post(format!("{doc} {{}}"))).await;
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY, "{label}");
        let result: CalculationResult = serde_json::from_slice(&body_bytes(resp).await).unwrap();
        assert_single_schema_violation(&result);
        let msg = &result.errors[0].message;
        assert!(msg.contains("at `.`"), "{label}: {msg}");
        assert!(!msg.contains("unknown field"), "{label}: {msg}");
        assert!(!msg.contains("`from`"), "{label}: {msg}");
    }
}

fn v3_fixture(dir: &str, name: &str) -> String {
    std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples/v3")
            .join(dir)
            .join(name),
    )
    .unwrap()
}

#[tokio::test]
async fn v3_water_only_request_is_200_ok_with_a_version_3_result() {
    let text = v3_fixture("valid", "water-only.json");
    let resp = send(post(text.clone())).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let got = body_bytes(resp).await;
    assert_eq!(
        got,
        serde_json::to_vec(&fluid_engine::calculate_json(&text)).unwrap()
    );
    let v: serde_json::Value = serde_json::from_slice(&got).unwrap();
    assert_eq!(v["version"], 3);
    assert_eq!(v["status"], "ok");
}

#[tokio::test]
async fn v3_with_rooms_is_200_ok_with_the_coupled_result() {
    // V2.1-T7 removed the interim error: RC-S solves, air and water.
    let resp = send(post(v3_fixture("valid", "rc-s.json"))).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let v: serde_json::Value = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(v["version"], 3);
    assert_eq!(v["status"], "ok");
    assert_eq!(v["errors"], serde_json::json!([]));
    assert_eq!(v["results"]["C1"]["kind"], "coil");
    assert!(v["results"]["C1"]["air_side"]["effectiveness"].is_number());
    assert_eq!(v["results"]["R1"]["kind"], "room");
}

#[tokio::test]
async fn v3_structural_error_is_422_and_version_4_is_200_unsupported() {
    let resp = send(post(v3_fixture("invalid", "missing-rooms.json"))).await;
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let v: serde_json::Value = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(v["version"], 3);
    assert_eq!(v["errors"][0]["code"], "schema_violation");

    let v2 =
        v2_fixture("valid", "single-loop.json").replacen("\"version\": 2", "\"version\": 4", 1);
    let resp = send(post(v2)).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let v: serde_json::Value = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(v["errors"][0]["code"], "unsupported_version");

    // A v3-shaped document labelled 4 is also 200 unsupported_version, in a v3 envelope.
    let v3 = v3_fixture("valid", "water-only.json").replacen("\"version\": 3", "\"version\": 4", 1);
    let resp = send(post(v3)).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let v: serde_json::Value = serde_json::from_slice(&body_bytes(resp).await).unwrap();
    assert_eq!(v["version"], 3);
    assert_eq!(v["errors"][0]["code"], "unsupported_version");
}
