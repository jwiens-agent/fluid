//! `fluid-api` library: the axum router, shared between the binary and
//! integration tests so tests never bind a real port.

use axum::{Router, routing::get};

/// Builds the application router. T1 provides only the health route;
/// `POST /api/v1/calculate` is wired in T7.
pub fn app() -> Router {
    Router::new().route("/api/v1/health", get(health))
}

async fn health() -> &'static str {
    // Minimal T1 stub. T7 replaces this with the full CalculationResult-shaped
    // JSON body (status, engine_version, schema_version) from section 2.5.
    "{\"status\":\"ok\"}"
}
