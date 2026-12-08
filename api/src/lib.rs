//! `fluid-api` library: the axum router, shared between the binary and
//! integration tests so tests never bind a real port.
//!
//! This crate is a thin HTTP wrapper: it moves bytes in and out of
//! `fluid_engine::calculate_json` and maps the outcome to a status code
//! (`docs/PLAN.md` section 2.5). It contains no calculation logic.

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, rejection::BytesRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use fluid_engine::result::{CalculationResult, Issue, IssueCode};

/// Largest accepted request body: 1 MB.
pub const MAX_BODY_BYTES: usize = 1024 * 1024;

/// Newest request schema version accepted, reported by the health route.
pub const SCHEMA_VERSION: u32 = 3;

/// Builds the application router.
pub fn app() -> Router {
    Router::new().route("/api/v1/health", get(health)).route(
        "/api/v1/calculate",
        post(calculate).layer(DefaultBodyLimit::max(MAX_BODY_BYTES)),
    )
}

/// `GET /api/v1/health`: `{"status":"ok","engine_version":"..","schema_version":3}`.
async fn health() -> Response {
    // Built by hand so the api crate needs no serde dependency. The version
    // string comes from Cargo and only contains digits, dots and `-+` tags.
    let body = format!(
        "{{\"status\":\"ok\",\"engine_version\":\"{}\",\"schema_version\":{}}}",
        env!("CARGO_PKG_VERSION"),
        SCHEMA_VERSION
    );
    (
        [(axum::http::header::CONTENT_TYPE, "application/json")],
        body,
    )
        .into_response()
}

/// `POST /api/v1/calculate`. The body is read as raw bytes (not the `Json`
/// extractor) so every failure keeps the `CalculationResult` shape. No
/// `Content-Type` is required.
async fn calculate(body: Result<axum::body::Bytes, BytesRejection>) -> Response {
    let bytes = match body {
        Ok(bytes) => bytes,
        Err(rejection) if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return schema_violation(
                StatusCode::PAYLOAD_TOO_LARGE,
                "The request is larger than 1 MB. Send a smaller system description.",
            );
        }
        Err(_) => {
            return schema_violation(
                StatusCode::BAD_REQUEST,
                "The request body could not be read. Send the system description as the request body.",
            );
        }
    };

    let Ok(text) = std::str::from_utf8(&bytes) else {
        return schema_violation(
            StatusCode::UNPROCESSABLE_ENTITY,
            "The request body is not valid JSON at `.` (not valid UTF-8). \
             Send exactly one JSON system description.",
        );
    };

    let result = fluid_engine::calculate_json(text);
    let status = if is_schema_violation(&result) {
        StatusCode::UNPROCESSABLE_ENTITY
    } else {
        StatusCode::OK
    };
    (status, Json(result)).into_response()
}

/// True when the engine rejected the body as structurally not a valid v1 or v2 description
/// (the two accepted request schema versions).
fn is_schema_violation(result: &CalculationResult) -> bool {
    matches!(result.errors.as_slice(), [e] if e.code == IssueCode::SchemaViolation)
}

fn schema_violation(status: StatusCode, message: &str) -> Response {
    let result = CalculationResult::invalid(
        vec![Issue::system(IssueCode::SchemaViolation, message)],
        Vec::new(),
    );
    (status, Json(result)).into_response()
}
