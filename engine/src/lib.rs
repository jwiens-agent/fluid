//! `fluid-engine`: the pure calculation library for the fluid hydronic design
//! tool. No HTTP, no I/O, no UI knowledge — see `docs/PLAN.md` section 1.
//!
//! Public API is fixed by T2 (section 2.3 of the plan) and implemented across
//! T2–T6. Everything below is a scaffold stub.

pub mod flow;
pub mod graph;
pub mod linalg;
pub mod model;
pub mod result;
pub mod solve;
pub mod thermal;
pub mod units;
pub mod validate;
pub mod water;

use model::SystemDescription;
use result::{CalculationResult, Issue};

/// Parses a system description JSON document into a [`SystemDescription`].
///
/// Structural errors (bad JSON, missing/unknown fields, unknown `type`) are
/// reported as a single `schema_violation` [`Issue`]. Stub; implemented in T2.
pub fn parse_system(_json: &str) -> Result<SystemDescription, Issue> {
    unimplemented!("parse_system is implemented in T2")
}

/// Runs the full calculation on an already-parsed system description.
///
/// Never panics on any parsed input. Stub; implemented in T6.
pub fn calculate(_desc: &SystemDescription) -> CalculationResult {
    unimplemented!("calculate is implemented in T6")
}

/// Convenience wrapper: parse then calculate in one call.
///
/// Stub; implemented once [`parse_system`] and [`calculate`] are real.
pub fn calculate_json(_json: &str) -> CalculationResult {
    unimplemented!("calculate_json is implemented in T2/T6")
}
